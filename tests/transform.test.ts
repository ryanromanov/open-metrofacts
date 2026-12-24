import assert from "node:assert/strict";
import { test } from "node:test";
import { yearlyAverages } from "../pipeline/core/inflation.ts";
import { constantDollars, divide, sumYears, toDistricts } from "../pipeline/core/transform.ts";
import { STATE, type Observation, type SignalDef } from "../shared/types.ts";

const obs = (geoId: string, period: string, value: number | null, moe: number | null = 0, signal = "homes"): Observation =>
  ({ geoId, signal, period, value, moe });
const def = (id: string, more: Partial<SignalDef> = {}): SignalDef => ({ id, label: id, description: "", unit: "count", ...more });

test("only dollar signals are adjusted for inflation", () => {
  const cpi = new Map([[2014, 100], [2024, 150]]);
  const signals = [def("pay", { unit: "usd" }), def("homes")];
  const rows = [obs("a", "2014", 10, 2, "pay"), obs("a", "2024", 10, 2, "pay"), obs("a", "2014", 10, 2)];
  assert.deepEqual(constantDollars(rows, signals, cpi, 2024).map((r) => [r.value, r.moe]), [[15, 3], [10, 2], [10, 2]]);
  assert.throws(() => constantDollars([obs("a", "2013", 1, 0, "pay")], signals, cpi, 2024), /no price index/);
});

test("unfinished years are left out of the price index", () => {
  const months = (year: string, n: number) => Array.from({ length: n }, (_, i) => ({ year, period: `M${i + 1}`, value: "200" }));
  const res = { status: "REQUEST_SUCCEEDED", message: [], Results: { series: [{ data: [...months("2024", 12), ...months("2025", 6)] }] } };
  assert.deepEqual([...yearlyAverages(res)], [[2024, 200]]);
  assert.throws(() => yearlyAverages({ status: "REQUEST_NOT_PROCESSED", message: ["limit"] }), /limit/);
});

test("town amounts are split between districts by area", () => {
  const overlaps = [
    { geoId: "t1", district: "a", ofPlace: 1, ofDistrict: 0.6 },
    { geoId: "t2", district: "a", ofPlace: 0.25, ofDistrict: 0.4 },
    { geoId: "t2", district: "b", ofPlace: 0.75, ofDistrict: 0.5 },
    { geoId: "t3", district: "b", ofPlace: 1, ofDistrict: 0.5 },
  ];
  const out = toDistricts([obs(STATE, "2024", 99), obs("t1", "2024", 10), obs("t2", "2024", 40)], overlaps, ["a", "b"]);
  const value = (id: string) => out.find((o) => o.geoId === id)?.value;
  assert.equal(value(STATE), 99);
  assert.equal(value("a"), 20);
  // t3 covers half of b and didn't report, so b is unknown rather than too low.
  assert.equal(value("b"), null);
});

test("multi-year totals need every year", () => {
  const signals = [def("homes", { sumYears: 2 })];
  const rows = [obs("a", "2021", 1), obs("a", "2022", 2), obs("a", "2023", null), obs("a", "2024", 4)];
  assert.deepEqual(sumYears(rows, signals).map((r) => [r.period, r.value]), [["2022", 3], ["2023", null], ["2024", null]]);
});

test("ratios need both parts and a big enough denominator", () => {
  const ratio = { ...def("rate"), numerator: "homes", denominator: "units", scale: 1000, minDenominator: 10 };
  const rows = [
    obs("a", "2024", 5), obs("a", "2024", 100, 0, "units"),
    obs("b", "2024", 5), obs("b", "2024", 9, 0, "units"),
    obs("c", "2024", 5),
  ];
  assert.deepEqual(divide(ratio, rows).map((r) => [r.geoId, r.value]), [["a", 50], ["b", null]]);
});
