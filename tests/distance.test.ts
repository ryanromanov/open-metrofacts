import assert from "node:assert/strict";
import { test } from "node:test";
import { circle, milesBetween } from "../shared/distance.ts";

const pittsburgh = { lat: 40.4406, lon: -79.9959 };

test("measures straight-line miles", () => {
  assert.equal(milesBetween(pittsburgh, pittsburgh), 0);
  assert.ok(Math.abs(milesBetween({ lat: 40, lon: -80 }, { lat: 41, lon: -80 }) - 69.1) < 0.1);
  assert.ok(Math.abs(milesBetween(pittsburgh, { lat: 39.9526, lon: -75.1652 }) - 257) < 2, "Philadelphia");
});

test("every point of the circle is the same distance from its center, and it closes", () => {
  const ring = circle(pittsburgh, 40);
  for (const [lon, lat] of ring) assert.ok(Math.abs(milesBetween(pittsburgh, { lat, lon }) - 40) < 1e-6);
  assert.deepEqual(ring[0], ring.at(-1));
});
