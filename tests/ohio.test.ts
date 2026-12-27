import assert from "node:assert/strict";
import { test } from "node:test";
import { averageProficient, HIGH_SCHOOL, irn } from "../pipeline/plugins/oh-test-scores/scores.ts";
import { STATE } from "../shared/types.ts";

const heading = (test: string, place: string) => `${test}  2025-2026 Percent Proficient or above - ${place}`;
const header = ["District IRN", ...["High School Algebra I", "High School English II"].flatMap((t) => ["District", "Similar District", "State"].map((p) => heading(t, p)))];

test("Ohio's scores are averaged, and a district missing a test has none", () => {
  const found = averageProficient([header, ["442", " 40", "90", "NC", "60", "90", "62"], ["000450", "NC", "90", "50", "80", "90", "62"]], HIGH_SCHOOL, 2026);
  assert.deepEqual(found.get("000442"), { value: 0.5, moe: null });
  assert.deepEqual(found.get("000450"), { value: null, moe: null });
  assert.deepEqual(found.get(STATE), { value: 0.56, moe: null });
  assert.equal(irn("OH-000442"), "000442");
});

test("a changed Ohio file stops the build", () => {
  assert.throws(() => averageProficient([header, ["442", "40", "", "", "60", "", ""]], HIGH_SCHOOL, 2025), /expected one column/);
  assert.throws(() => averageProficient([header, ["442", "140", "", "50", "60", "", "50"]], HIGH_SCHOOL, 2026), /out of range/);
});
