import assert from "node:assert/strict";
import { test } from "node:test";
import { countyTotals, schoolTotals } from "../pipeline/plugins/wv-enrollment/enrollment.ts";
import { graduation } from "../pipeline/plugins/wv-graduation/graduation.ts";
import { averageProficient, averageYears, GRADES_3_TO_8, HIGH_SCHOOL } from "../pipeline/plugins/wv-test-scores/scores.ts";
import { idsFrom, type Row } from "../pipeline/west-virginia/files.ts";
import { STATE } from "../shared/types.ts";

/** The parsers expect all 55 counties, numbered 002, 004 and so on here. */
const numbers = Array.from({ length: 55 }, (_, i) => String(2 * (i + 1)).padStart(3, "0"));
const idOf = idsFrom([["Dist", "Sch", "Schl ID", "NCES ID", null, "District", "School"], ...numbers.map((n, i): Row => [n, "001", `${n}001`, `54${String(30 * (i + 1)).padStart(5, "0")}     `, "", "X", "X County Schools"]), ["101", "001", "101001", "5400210", "", "WV Academy", "WV Academy"]]);
const everywhere = [...numbers, "999"];

test("a West Virginia county number becomes its Census ID, and a charter school's doesn't", () => {
  assert.equal(idOf("002"), "5400030");
  assert.equal(idOf("999"), STATE);
  assert.equal(idOf("101"), null);
  assert.throws(() => idsFrom([]), /0 county offices/);
});

const grades = ["03", "04", "05", "06", "07", "08", "11"];
const named: Row = ["Dist", "District", "Schl", "School", "School Type", "PopulationGroup", "Subgroup", ...["Mathematics", "ELA"].flatMap((s) => [...grades.map((g) => `${s}: Grade ${g}`), `${s}: All Grades`])];
const county = (n: string, cells: Row, schl = "999"): Row => [n, "X", schl, "X County Schools", "All Schools", "Total Population", "Total (All Students)", ...cells];

test("West Virginia's scores average reading and math, and a hidden grade leaves none", () => {
  const cells = [...Array(6).fill("0.4"), "0.2", "0.9", ...Array(6).fill("0.6"), "0.5", "0.9"];
  const rows = [named, ...everywhere.map((n) => county(n, n === "004" ? ["***", ...cells.slice(1)] : cells)), county("002", cells, "201"), county("101", cells)];
  const lower = averageProficient(rows, GRADES_3_TO_8, 2026, idOf);
  assert.equal(lower.get("5400030")!.toFixed(4), "0.5000");
  assert.equal(lower.get("5400060"), null);
  assert.equal(averageProficient(rows, HIGH_SCHOOL, 2026, idOf).get(STATE), 0.35);
  assert.throws(() => averageProficient(rows.slice(0, 9), HIGH_SCHOOL, 2026, idOf), /8 places/);
  assert.throws(() => averageProficient([named.map((h) => (h === "ELA: Grade 11" ? "SAT" : h)), ...rows.slice(1)], HIGH_SCHOOL, 2026, idOf), /expected one column/);
});

test("West Virginia's high school score averages years, and a hidden year leaves none", () => {
  const found = averageYears([new Map([["a", 0.2], ["b", 0.3]]), new Map([["a", 0.3], ["b", null]]), new Map([["a", 0.4], ["b", 0.3]])]);
  assert.equal(found.get("a")!.toFixed(4), "0.3000");
  assert.equal(found.get("b"), null);
});

test("West Virginia's older score files are read by position, in percent", () => {
  const five = (share: string) => ["1", "1", "1", "1", share];
  const header: Row = ["District", "County", "School", "SchoolName", "PopulationGroup", "SubGroup", ...Array(16).fill(["Does Not", "Partially", "Meets", "Exceeds", "Proficiency Rate (%)"]).flat()];
  const row = (n: string): Row => [n, "X", "999", "X County Total", "Total Population", "Total", ...[...Array(6).fill("40"), "20", "99", ...Array(6).fill("60"), "50", "99"].flatMap(five)];
  assert.equal(averageProficient([header, ...everywhere.map(row)], HIGH_SCHOOL, 2019, idOf).get("5400030"), 0.35);
  assert.equal(averageProficient([header, ...everywhere.map(row)], GRADES_3_TO_8, 2019, idOf).get("5400030")!.toFixed(4), "0.5000");
  assert.throws(() => averageProficient([["Dist", ...header], ...everywhere.map(row)], HIGH_SCHOOL, 2019, idOf), /changed layout/);
});

test("West Virginia's graduation rate must match its counts", () => {
  const rows = everywhere.map((n): Row => [n, "999", `${n}999`, "X", "X County Total", "200", "180", "90"]);
  assert.equal(graduation(rows, 5, "test", idOf).get("5400030"), 0.9);
  assert.throws(() => graduation([["002", "999", "", "X", "X", "200", "180", "80"]], 5, "test", idOf), /doesn't match/);
});

test("West Virginia's enrollment leaves out pre-K and charter schools", () => {
  const totals = countyTotals([["District Total Enrollment"], ["Year", "Dist", "District", "Total Head Count", "Pre-K"], ...[...everywhere, "101"].map((n): Row => ["2027", n, "X", "110", "10"])], idOf);
  assert.equal(totals.get("5400030"), 100);
  assert.equal(totals.get(STATE), 5500);
  const schools = schoolTotals([["District Code", "School Code", "School ID", "District", "School", "PK", "Total"], ...numbers.flatMap((n): Row[] => [[n, "201", "", "X", "A", "10", "60"], [n, "501", "", "X", "B", null, "50"], [n, "999", "", "X", "All", "10", "110"]])], idOf);
  assert.equal(schools.get("5400030"), 100);
  assert.equal(schools.get(STATE), 5500);
});
