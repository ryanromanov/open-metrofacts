import assert from "node:assert/strict";
import { test } from "node:test";
import { title } from "../site/src/format.ts";

test("means and medians are marked, other measures aren't", () => {
  const signal = { id: "a", label: "Pay", description: "", unit: "usd" } as const;
  assert.deepEqual([title(signal), title({ ...signal, average: "mean" }), title({ ...signal, average: "median" })], ["Pay", "Pay*", "Pay**"]);
});
