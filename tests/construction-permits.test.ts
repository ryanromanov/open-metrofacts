import assert from "node:assert/strict";
import { test } from "node:test";
import { shownName } from "../pipeline/plugins/epa-construction-permits/names.ts";
import { housingProjects, isHousing, parseLine, tidyName, type Facility, type Permit } from "../pipeline/plugins/epa-construction-permits/projects.ts";

test("reads quoted lines with commas, quotes and empty fields", () => {
  assert.deepEqual(parseLine('"PAC1","SMITH, ""AL"" LLC",,"3"'), ["PAC1", 'SMITH, "AL" LLC', "", "3"]);
  assert.deepEqual(parseLine(',"b",'), ["", "b", ""]);
});

test("recognizes housing by name", () => {
  for (const name of ["MAPLE POINT PLAN OF LOTS - RESIDENTIAL DEVELOPMENT", "EXAMPLE RIDGE TOWNHOMES", "BIRCH ESTATES", "EXAMPLE FARMS PRD", "THE RESIDENCE AT WILLOW",
    "OAK ELEMENTARY RESIDENTIAL DEVELOPMENT", "CLOVER FIELDS SUBDIVISION", "CEDAR HILL SUDBIVISION", "BIRCH APPARTMENTS"]) assert.equal(isHousing(name), true, name);
  for (const name of ["VILLAGE OF EXAMPLE STORMWATER IMPROVEMENTS PROJECT", "EXAMPLE REAL ESTATE HOLDINGS", "EXAMPLE BUSINESS PARK PHASE 1B", "EXAMPLE FILL SITE",
    "EXAMPLE UNIVERSITY STUDENT HOUSING", "FERN TRAIL", "SHEETZ - STORE 100"]) assert.equal(isHousing(name), false, name);
});

test("never shows one household's house or a builder's customer", () => {
  for (const name of ["SMITH RESIDENCE", "JANE DOE SINGLE FAMILY RESIDENTIAL HOME SITE", "JANE DOE - NEW HOUSE", "SMITH RES", "ACME HOMES, INC. & JANE & JOHN DOE", "DOE RESIDENCE AND BARN",
    "JOHN DOE SUBDIVISION", "JANE Q. DOE RESIDENTIAL DEVELOPMENT", "MINOR SUBDIVISION OF LANDS OF JANE DOE", "OAK ESTATES LOT 14", "JANE DOE APT"]) {
    assert.equal(isHousing(name), false, name);
  }
});

test("tidies names", () => {
  assert.equal(tidyName(" SILVER OAKS PLAN OF LOTS (RENEWAL)"), "Silver Oaks Plan of Lots");
  assert.equal(tidyName("ASPEN ESTATES II"), "Aspen Estates II");
  assert.equal(tidyName("14TH STREET APTS"), "14th Street Apts");
});

test("keeps recent permits that weren't closed, and counts a renewed project once", () => {
  const facility = (id: string, name: string, lat = 40.5): Facility => ({ id, name, lat, lon: -80 });
  const permit = (id: string, issued: string, status = "EFF", version = 0): Permit => ({ id, issued, status, version });
  const found = housingProjects([
    permit("1", "2024-01-01", "EXP"), permit("2", "2025-01-01"), permit("3", "2024-05-01"), permit("3", "2024-05-01", "TRM", 1),
    permit("4", "2015-01-01"), permit("5", "2026-01-01"), permit("6", "2025-02-01"), permit("7", "2016-01-01"), permit("8", "2024-06-01"),
  ], [
    facility("1", "OAK ESTATES"), facility("2", "OAK ESTATES (RENEWAL)"), facility("3", "ELM ESTATES"), facility("4", "ASH ESTATES"), facility("5", "FIR ESTATES"),
    facility("6", "OAK ESTATES", 41.5), facility("7", "YEW ESTATES"), facility("8", "YEW ESTATES"),
  ], 5);
  assert.deepEqual(found.map((p) => [p.name, p.date, p.lat]), [["Oak Estates", "2024-01-01", 40.5], ["Oak Estates", "2025-02-01", 41.5], ["Fir Estates", "2026-01-01", 40.5]]);
});

test("a name that might be a person's becomes a plain label", () => {
  for (const [name, label] of [["Doe Subdivision", "Private subdivision"], ["Doe Farms 7 Lot Subdivision", "Private subdivision"], ["Doe & Roe Apartments", "Private apartments"], ["Doe Manor Townhomes", "Private townhomes"],
    ["Doe Estates", "Private housing project"], ["White Farm Subdivision", "Private subdivision"], ["Doe Elm Street Subdivision", "Private subdivision"], ["Doe-Oak Estates", "Private housing project"]]) {
    assert.equal(shownName(name!), label, name);
  }
  for (const name of ["Cedar Hill Estates", "Green Hills Estates", "Proposed Multi-Family Residential Community", "Mount Vernon Plan of Lots", "Smith Road Subdivision", "Planned Residential Development"]) assert.equal(shownName(name), name);
});

test("house numbers go unless several homes share the address", () => {
  assert.equal(shownName("1515 Elm Road Subdivision"), "Elm Road Subdivision");
  assert.equal(shownName("17 Second St & 37 Oak Rd Subdivision"), "Second St & Oak Rd Subdivision");
  assert.equal(shownName("201 N. 14th Street Residential Development"), "N. 14th Street Residential Development");
  assert.equal(shownName("Residential Development at 6650 Elm Street"), "Residential Development at Elm Street");
  for (const name of ["2509 Mill Road Townhomes", "401 & 433 Washington St Apts", "Oak Lane 5 Lot Residential Project"]) assert.equal(shownName(name), name);
});
