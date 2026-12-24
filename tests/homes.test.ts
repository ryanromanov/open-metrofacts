import assert from "node:assert/strict";
import { test } from "node:test";
import { homeCenters, zipOverlaps } from "../pipeline/core/homes.ts";
import { MAX_MISSING_ZIPS, toDistricts } from "../pipeline/core/transform.ts";

const homes = [
  { group: "a", zip: "15001", value: 30 },
  { group: "a", zip: "15002", value: 10 },
  { group: "b", zip: "15001", value: 90 },
  { group: "a", zip: "15001", value: 30 },
];

test("zip codes split by where people live", () => {
  assert.deepEqual(zipOverlaps(homes), [
    { geoId: "15001", district: "a", ofPlace: 0.4, ofDistrict: 60 / 70 },
    { geoId: "15002", district: "a", ofPlace: 1, ofDistrict: 10 / 70 },
    { geoId: "15001", district: "b", ofPlace: 0.6, ofDistrict: 1 },
  ]);
});

test("a small missing zip is allowed, a large one is not", () => {
  const row = (geoId: string) => [{ geoId, signal: "returns", period: "2023", value: 100, moe: null }];
  const values = (zip: string, limit?: number) => toDistricts(row(zip), zipOverlaps(homes), ["a", "b"], limit).map((o) => o.value);
  assert.deepEqual(values("15001", MAX_MISSING_ZIPS), [40, 60]);
  assert.deepEqual(values("15001"), [null, 60]);
  assert.deepEqual(values("15002", MAX_MISSING_ZIPS), [null, null]);
});

test("a district's location is where its people live, not the middle of its land", () => {
  const at = (group: string, lat: number, lon: number, value: number) => ({ group, lat, lon, value });
  assert.deepEqual([...homeCenters([at("a", 40, -80, 3), at("a", 41, -79, 1), at("b", 42, -78, 5), at("c", 1, 1, 0)])],
    [["a", { lat: 40.25, lon: -79.75 }], ["b", { lat: 42, lon: -78 }]]);
});
