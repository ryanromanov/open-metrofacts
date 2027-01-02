import assert from "node:assert/strict";
import { test } from "node:test";
import type { Metric } from "../shared/types.ts";
import { feedback, latest, title } from "../site/src/format.ts";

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

test("a feedback link says what it's about", () => {
  assert.equal(feedback("a@b.org", "within 10 miles of Mars & Moon"), "mailto:a@b.org?subject=Feedback%3A%20within%2010%20miles%20of%20Mars%20%26%20Moon");
});
