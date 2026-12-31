import assert from "node:assert/strict";
import { test } from "node:test";
import { sharedHighSchools, sharers, shortened } from "../shared/high-schools.ts";
import type { District, HighSchool } from "../shared/types.ts";

const district = (id: string, highSchool?: HighSchool) => ({ id, name: id, ...(highSchool && { highSchool }) }) as District;

test("districts are grouped by high school, along with the district that runs it", () => {
  const all = [
    district("a", { kind: "regional", id: "R", name: "Regional" }), district("b", { kind: "regional", id: "R", name: "Regional" }),
    district("host"), district("c", { kind: "sent", id: "host", name: "Host", from: 9 }),
    district("split", { kind: "several", name: "Regional or Host" }), district("unsure", { kind: "unknown" }), district("alone"),
  ];
  const shared = sharedHighSchools(all);
  const ids = (id: string) => sharers(all.find((d) => d.id === id)!, shared).map((d) => d.id);
  assert.deepEqual(ids("a"), ["a", "b"]);
  assert.deepEqual(ids("host"), ["host", "c"]);
  assert.deepEqual(ids("c"), ["host", "c"]);
  for (const id of ["split", "unsure", "alone"]) assert.deepEqual(ids(id), []);
});

test("a long list of districts is cut short", () => {
  assert.deepEqual(shortened(["a", "b", "c", "d"]), ["a", "b", "c", "d"]);
  assert.deepEqual(shortened(["a", "b", "c", "d", "e"]), ["a", "b", "c", "2 others"]);
});
