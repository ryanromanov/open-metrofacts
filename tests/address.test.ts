import assert from "node:assert/strict";
import { test } from "node:test";
import { readAddress, writeAddress, type Place } from "../site/src/address.ts";

const start: Place = { view: "first", center: "first-city", miles: 40, regionOnly: true };
const known = { views: ["first", "second"], centers: new Set(["first-city", "second-city", "4200001"]), distances: [10, 40] };

test("a search survives being written to the address and read back", () => {
  for (const place of [start, { view: "second", center: "4200001", miles: 10, regionOnly: true }, { ...start, center: "second-city" }, { ...start, miles: null }, { ...start, regionOnly: false }]) {
    assert.deepEqual(readAddress(writeAddress(place, start), start, known), place);
  }
  assert.equal(writeAddress(start, start), "", "the starting page has a plain address");
});

test("unknown values in an address are ignored", () => {
  assert.deepEqual(readAddress("?view=gone&center=9900000&miles=17&area=mars&other=1", start, known), start);
  assert.deepEqual(readAddress("?miles=&center=", start, known), start);
});
