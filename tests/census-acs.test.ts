import assert from "node:assert/strict";
import { test } from "node:test";
import { change } from "../pipeline/core/derive.ts";
import { monthlyCost, parseTable, paymentPerDollar, ratio, sum } from "../pipeline/plugins/census-acs/estimates.ts";

test("special codes become missing, except a controlled estimate's margin", () => {
  const t = parseTable([
    ["B1_001E", "B1_001M", "state", "school district (unified)"],
    ["100", "-555555555", "42", "00001"],
    ["-666666666", "-222222222", "42", "00002"],
    [null, null, "42", "00003"],
  ], ["B1_001"]);
  assert.deepEqual(t.get("4200001"), { B1_001: { value: 100, moe: 0 } });
  assert.deepEqual(t.get("4200002"), { B1_001: { value: null, moe: null } });
  assert.deepEqual(t.get("4200003"), { B1_001: { value: null, moe: null } });
});

test("statewide rows are keyed by state, and missing columns fail", () => {
  assert.ok(parseTable([["B1_001E", "B1_001M", "state"], ["1", "1", "42"]], ["B1_001"]).has("42"));
  assert.throws(() => parseTable([["state"]], ["B1_001"]), /no column B1_001E/);
});

test("margins combine by the Census Bureau's formulas", () => {
  assert.deepEqual(sum([{ value: 1, moe: 3 }, { value: 2, moe: 4 }]), { value: 3, moe: 5 });
  assert.deepEqual(ratio({ value: 50, moe: 5 }, { value: 100, moe: 8 }), { value: 0.5, moe: 0.03 });
  // The proportion formula would take a negative square root here.
  assert.deepEqual(ratio({ value: 50, moe: 3 }, { value: 100, moe: 8 }), { value: 0.5, moe: 0.05 });
  assert.equal(ratio({ value: 1, moe: 1 }, { value: 0, moe: 1 }).value, null);
});

test("a median over the Census's limit is kept as a lower bound", () => {
  const t = parseTable([["B25077_001E", "B25077_001M", "state", "school district (unified)"], ["2000001", "-333333333", "34", "1"], ["1999900", "50", "34", "2"]], ["B25077_001"]);
  const over = t.get("341")!.B25077_001!;
  assert.deepEqual(over, { value: 2_000_000, moe: null, atLeast: true });
  assert.equal(t.get("342")!.B25077_001!.atLeast, undefined);
  assert.equal(monthlyCost(over, { value: 1200, moe: 0 }, 0.06, 30).atLeast, true);
  assert.equal(change("percent", { value: 1_000_000, moe: 0 }, over).value, null);
});

test("monthly cost is a mortgage payment plus a month of property tax", () => {
  // A standard figure: $100,000 for 30 years at 6% is $599.55 a month.
  assert.equal((100_000 * paymentPerDollar(0.06, 30)).toFixed(2), "599.55");
  const cost = monthlyCost({ value: 100_000, moe: 0 }, { value: 1200, moe: 120 }, 0.06, 30);
  assert.equal(cost.value!.toFixed(2), "699.55");
  assert.equal(cost.moe, 10);
  assert.equal(monthlyCost({ value: 100_000, moe: 0 }, { value: null, moe: null }, 0.06, 30).value, null);
});
