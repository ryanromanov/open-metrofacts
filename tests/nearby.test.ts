import assert from "node:assert/strict";
import { test } from "node:test";
import { amountNearby } from "../pipeline/core/geography.ts";

const home = (group: string, lat: number, lon: number, value = 1) => ({ group, lat, lon, value });

test("counts what is within the distance, in both directions", () => {
  const jobs = [
    { lat: 40.005, lon: -80.005, value: 1 }, // home
    { lat: 40.105, lon: -80.005, value: 10 }, // 6.9 miles north
    { lat: 40.205, lon: -80.005, value: 100 }, // 13.8 miles north
    { lat: 40.005, lon: -79.835, value: 1000 }, // 9.0 miles east: a degree is shorter this way
    { lat: 40.005, lon: -80.255, value: 10000 }, // 13.2 miles west
  ];
  assert.equal(amountNearby(jobs, [home("a", 40.005, -80.005)], 10).get("a"), 1011);
  assert.equal(amountNearby(jobs, [home("a", 40.005, -80.005)], 5).get("a"), 1);
  assert.equal(amountNearby(jobs, [home("a", 40.005, -80.005)], 14).get("a"), 11111);
});

test("averages over homes, weighted by how many people live there", () => {
  const jobs = [{ lat: 40.005, lon: -80.005, value: 100 }];
  const near = amountNearby(jobs, [home("a", 40.005, -80.005, 3), home("a", 41.005, -80.005, 1), home("b", 41.005, -80.005)], 10);
  assert.deepEqual([...near], [["a", 75], ["b", 0]]);
});

test("gives the same answer whatever order homes are read in", () => {
  // Homes at the top and bottom of one grid cell, with jobs in every cell around them.
  const jobs = Array.from({ length: 60 * 60 }, (_, i) => ({ lat: 39.705 + Math.floor(i / 60) / 100, lon: -80.295 + (i % 60) / 100, value: 1 }));
  for (let miles = 5; miles < 15; miles += 0.25) {
    for (let r = 0; r < 20; r++) {
      const homes = [home("a", 39.9001 + r / 100, -80.005), home("a", 39.9099 + r / 100, -80.005)];
      assert.deepEqual(amountNearby(jobs, homes, miles), amountNearby(jobs, homes.toReversed(), miles));
    }
  }
});
