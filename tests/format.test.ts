import assert from "node:assert/strict";
import { test } from "node:test";
import type { Metric } from "../shared/types.ts";
import { latest, title } from "../site/src/format.ts";

test("means and medians are marked, other measures aren't", () => {
  const signal = { id: "a", label: "Pay", description: "", unit: "usd" } as const;
  assert.deepEqual([title(signal), title({ ...signal, average: "mean" }), title({ ...signal, average: "median" })], ["Pay", "Pay*", "Pay**"]);
});

test("a value over the source's limit says so", () => {
  const signal = { id: "a", label: "Value", description: "", unit: "usd" } as const;
  const m = { latest: 2_000_000, atLeast: true } as Metric;
  assert.equal(latest({ ...signal, average: "median" }, m), "Over $2,000,000");
  assert.equal(latest(signal, m), "At least $2,000,000");
  assert.equal(latest(signal, undefined), "No data");
});
