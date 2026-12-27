import assert from "node:assert/strict";
import { test } from "node:test";
import { readAddress, stateFor, writeAddress, type Place } from "../site/src/address.ts";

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

test("an address opens the state its center is in", () => {
  const city = (id: string) => ({ id, label: id, lat: 0, lon: 0 });
  const states = [{ id: "aa", fips: "42", name: "A", cities: [city("first-city")] }, { id: "bb", fips: "39", name: "B", cities: [city("second-city")] }];
  const opens = (search: string) => stateFor(search, states).id;
  assert.equal(opens(""), "aa");
  assert.equal(opens("?center=second-city&miles=all"), "bb");
  assert.equal(opens("?center=3904679"), "bb");
  assert.equal(opens("?center=4200001"), "aa");
  assert.equal(opens("?center=39"), "aa", "not a district id");
  assert.equal(opens("?center=9900000"), "aa");
});
