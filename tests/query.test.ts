import assert from "node:assert/strict";
import { test } from "node:test";
import { areaCutoff, areaValues, matches, misses, nearMiss, outOf100, runQuery, scoreDistrict } from "../shared/query.ts";
import type { District, Metric, Query } from "../shared/types.ts";

const metric = (m: Partial<Metric>): Metric => ({
  latest: null, previous: null, change: null, changeVsState: null, changeMoe: null, uncertain: null, levelZ: null, changeZ: null, ...m,
});
/** Places near the center are about 7 miles from it; the others about 70. */
const near = { lat: 40, lon: -80, miles: 10 };
const district = (id: string, close: boolean, income: Partial<Metric>, price: Partial<Metric>): District =>
  ({ id, name: id, county: "", inRegion: id === "solid", lat: close ? 40.1 : 41, lon: -80, markers: id === "solid" ? ["growing"] : [], metrics: { income: metric(income), price: metric(price) } });

const districts = [
  district("noisy", true, { changeZ: 3, uncertain: true }, { latest: 100, levelZ: 0 }),
  district("solid", true, { changeZ: 1, uncertain: false }, { latest: 200, levelZ: 0 }),
  district("outside", false, { changeZ: 2, uncertain: false }, { latest: 300, levelZ: 1 }),
  district("missing", true, {}, { latest: 100, levelZ: 0 }),
];
const query: Query = {
  weights: [{ signal: "income", measure: "change", weight: 1 }, { signal: "price", measure: "level", weight: -0.5 }],
  filters: {},
  ignoreUncertain: false,
};
const ids = (q: Query) => runQuery(districts, q).map((r) => r.district.id);

test("ranks best first and leaves out districts with missing data", () => {
  assert.deepEqual(ids(query), ["noisy", "outside", "solid"]);
});

test("changes within the margin of error can count as zero", () => {
  assert.deepEqual(ids({ ...query, ignoreUncertain: true }), ["outside", "solid", "noisy"]);
});

test("filters by distance and value range", () => {
  assert.deepEqual(ids({ ...query, filters: { near } }), ["noisy", "solid"]);
  assert.deepEqual(ids({ ...query, filters: { near: { ...near, miles: 80 } } }), ["noisy", "outside", "solid"]);
  assert.deepEqual(ids({ ...query, filters: { ranges: [{ signal: "price", min: 200, max: 200 }] } }), ["solid"]);
});

test("the fixed region and the distance are separate filters", () => {
  assert.deepEqual(ids({ ...query, filters: { regionOnly: true } }), ["solid"]);
  assert.deepEqual(ids({ ...query, filters: { regionOnly: false } }), ["noisy", "outside", "solid"]);
});

test("filters by the upper half of the state and by marker", () => {
  assert.deepEqual(ids({ ...query, filters: { upperHalf: ["price"] } }), ["noisy", "outside", "solid"]);
  assert.deepEqual(ids({ ...query, filters: { upperHalf: ["income"] } }), []);
  assert.deepEqual(ids({ ...query, filters: { markers: ["growing"] } }), ["solid"]);
});

test("explains what keeps a district out of the upper half", () => {
  const q: Query = { ...query, filters: { near, upperHalf: ["income", "price"] } };
  const make = (z: number | null, close = true) => district("x", close, { latest: 5, levelZ: z }, { levelZ: 1 });
  assert.deepEqual(misses(make(-0.3), q, new Map()), [{ signal: "income", latest: 5, half: "upper", near: true }]);
  assert.equal(nearMiss(make(-0.3), q, new Map()), true);
  assert.equal(nearMiss(make(-0.4), q, new Map()), false, "more than 10 percentile points below");
  assert.equal(nearMiss(make(null), q, new Map()), false, "missing data is not a near miss");
  assert.equal(nearMiss(make(-0.3, false), q, new Map()), false, "too far away");
  assert.equal(nearMiss(make(0.1), q, new Map()), false, "already qualifies");
});

test("finds districts in the lower half of the area on one signal and not yet in the upper half on others", () => {
  const q: Query = { ...query, filters: { near, lowerHalf: ["price"], notAllUpperHalf: ["income", "test"] } };
  const make = (price: number | null, income: number | null, scores: number, close = true) => {
    const d = district("x", close, { levelZ: income, changeZ: 1 }, { latest: price, levelZ: 3 });
    return { ...d, metrics: { ...d.metrics, test: metric({ levelZ: scores }) } };
  };
  // Eleven nearby prices, 100 to 200, so the middle is 150. The cheap ones far away don't count.
  const area = areaValues([...Array.from({ length: 11 }, (_, i) => make(100 + i * 10, 0, 0)), make(1, 0, 0, false), make(2, 0, 0, false), make(null, 0, 0)], q);
  assert.equal(areaCutoff(area, "price"), 150);
  assert.equal(matches(make(140, 1, -1), q, area), true, "upper half on only one of the two");
  assert.equal(matches(make(140, 1, 1), q, area), false, "already in the upper half on both");
  assert.equal(matches(make(140, null, -1), q, area), false, "can't say without data");
  assert.equal(matches(make(null, -1, -1), q, area), false, "no price");
  assert.equal(matches(make(150, -1, -1), q, area), false, "the middle counts as the upper half");
  assert.equal(nearMiss(make(160, -1, -1), q, area), true, "just above the middle on price");
  assert.equal(nearMiss(make(170, -1, -1), q, area), false, "well above it");
  assert.equal(nearMiss(make(160, 1, 1), q, area), false, "already good is not a near miss");
});

test("the lower half follows the area being searched", () => {
  const at = (miles: number) => runQuery(districts, { ...query, weights: [query.weights[1]!], filters: { near: { ...near, miles }, lowerHalf: ["price"] } }).map((r) => r.district.id);
  assert.deepEqual(at(10), ["noisy", "missing"], "200 is the dearest nearby");
  assert.deepEqual(at(80), ["noisy", "missing"], "200 and 300 are the dearer half");
});

test("being in the upper half on any one signal can be enough, and the best one sets the score", () => {
  const q: Query = { weights: [{ signal: "income", measure: "level", weight: 1 }, { signal: "price", measure: "level", weight: 1 }], scoreBy: "best", filters: { anyUpperHalf: ["income", "price"] }, ignoreUncertain: false };
  const make = (id: string, a: number | null, b: number | null) => district(id, true, { latest: a, levelZ: a }, { latest: b, levelZ: b });
  const all = [make("first only", 0.5, -1), make("second only", -1, 1), make("no data on one", 0.2, null), make("neither", -0.1, -1), make("no data", null, null)];
  const found = runQuery(all, q);
  assert.deepEqual(found.map((r) => r.district.id), ["second only", "first only", "no data on one"]);
  assert.deepEqual(found.map((r) => r.contributions.map((c) => c.signal)), [["price"], ["income"], ["income"]]);
  assert.deepEqual(misses(all[0]!, q, new Map()), [], "missing one of them isn't a miss");
  assert.equal(misses(all[3]!, q, new Map()).length, 2);
  assert.equal(nearMiss(all[3]!, q, new Map()), true, "close on one is a near miss");
  assert.equal(nearMiss(all[4]!, q, new Map()), false);
});

test("scores run from 0 to 100 with the middle at 50", () => {
  // The top and bottom of evenly spread ranks are sqrt(3) standard deviations from the middle.
  const top = Math.sqrt(3);
  const q: Query = { weights: [{ signal: "income", measure: "level", weight: 0.25 }, { signal: "price", measure: "level", weight: -0.5 }], filters: {}, ignoreUncertain: false };
  const out = (income: number, price: number, query = q) => outOf100(scoreDistrict(district("x", true, { levelZ: income }, { levelZ: price }), query)!.score, query);
  assert.equal(out(top, -top), 100);
  assert.equal(out(-top, top), 0);
  assert.equal(out(0, 0), 50);
  assert.equal(out(top, 0), 67, "a third of the weight");
  assert.equal(out(top * 1.1, -top * 1.1), 100, "never above 100");
  const best: Query = { ...q, scoreBy: "best", weights: q.weights.map((w) => ({ ...w, weight: 1 })) };
  assert.equal(out(top / 2, -top, best), 75, "only the best one counts");
});
