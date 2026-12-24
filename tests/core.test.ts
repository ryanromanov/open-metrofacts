import assert from "node:assert/strict";
import { test } from "node:test";
import { change, derive, ranks, zscores } from "../pipeline/core/derive.ts";
import { checkSignalIds, groupSignals, loadPlugins, validate } from "../pipeline/core/plugin.ts";
import { STATE, type Observation, type SignalDef, type SourceInfo } from "../shared/types.ts";

const near = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
const income: SignalDef = { id: "income", label: "Income", description: "", unit: "usd", change: "percent" };
const obs = (geoId: string, period: string, value: number | null, moe: number | null = null): Observation =>
  ({ geoId, signal: "income", period, value, moe });

test("change is measured against the state", () => {
  const rows = [
    obs(STATE, "2021", 100, 0), obs(STATE, "2024", 110, 0),
    obs("a", "2021", 100, 3), obs("a", "2024", 130, 4),
    obs("b", "2021", 100, 30), obs("b", "2024", 120, 40),
    obs("c", "2021", null), obs("c", "2024", 90),
  ];
  const [a, b, c] = derive(income, rows, ["a", "b", "c"]);
  near(a!.change, 0.3);
  near(a!.changeVsState, 0.2);
  near(a!.changeMoe, Math.hypot(4, 1.3 * 3) / 100);
  assert.equal(a!.uncertain, false);
  assert.equal(b!.uncertain, true);
  assert.equal(c!.changeZ, null);
  assert.equal(c!.latest, 90);
});

test("unknown margins of error stay unknown", () => {
  const rows = [obs(STATE, "1", 10), obs(STATE, "2", 10), obs("a", "1", 10), obs("a", "2", 20)];
  assert.equal(derive(income, rows, ["a"])[0]!.uncertain, null);
});

test("one period gives a level but no change", () => {
  const [a] = derive(income, [obs("a", "2024", 5), obs("b", "2024", 7)], ["a", "b"]);
  assert.equal(a!.latest, 5);
  assert.equal(a!.change, null);
  assert.equal(a!.changeZ, null);
});

test("change from zero is undefined, not infinite", () => {
  assert.equal(change("percent", { value: 0, moe: 0 }, { value: 5, moe: 0 }).value, null);
});

test("ranks average ties and z-scores skip nulls", () => {
  assert.deepEqual(ranks([10, 20, null, 20]), [1, 2.5, null, 2.5]);
  assert.deepEqual(zscores([1, 2, null, 3]), [-1, 0, null, 1]);
  assert.deepEqual(zscores([4, 4]), [0, 0]);
});

const source: SourceInfo = {
  id: "demo", name: "", publisher: "", url: "", license: "", cadence: "yearly", geoLevel: "district", signals: [income],
};

test("plugin output that breaks the contract is rejected", () => {
  validate(source, [obs("a", "2024", 1)]);
  assert.throws(() => validate(source, [{ ...obs("a", "2024", 1), signal: "other" }]), /undeclared/);
  assert.throws(() => validate(source, [obs("a", "2024", NaN)]), /bad value/);
  assert.throws(() => validate(source, [obs("a", "2024", 1, -5)]), /margin of error/);
  assert.throws(() => validate(source, [obs("a", "2024", 1), obs("a", "2024", 2)]), /duplicate/);
  assert.throws(() => validate(source, []), /no observations/);
});

test("signal ids are unique across plugins", () => {
  assert.throws(() => checkSignalIds([source, { ...source, id: "demo2" }]), /both demo and demo2/);
});

test("signals left out of the headings go under Other", () => {
  const groups = [{ label: "Homes", signals: ["b", "a"] }];
  assert.deepEqual(groupSignals(groups, ["a", "b"]), groups);
  assert.deepEqual(groupSignals(groups, ["a", "b", "c"]), [...groups, { label: "Other", signals: ["c"] }]);
  assert.throws(() => groupSignals(groups, ["a"]), /unknown signal "b"/);
  assert.throws(() => groupSignals([...groups, ...groups], ["a", "b"]), /twice/);
});

test("every plugin folder loads", async () => {
  assert.ok((await loadPlugins()).some((p) => p.id === "census-acs"));
});
