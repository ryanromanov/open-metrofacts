import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import type { Sending } from "../pipeline/core/geography.ts";
import { STATE } from "../shared/types.ts";
import { knownOr, parseTable, per } from "../pipeline/plugins/census-acs/estimates.ts";
import { gradesThreeToEight, highSchool, readResults, type Results } from "../pipeline/plugins/nj-test-scores/scores.ts";

const header = ["County Code", "County Name", "District Code", "District Name", "School Code", "School Name", "Subgroup", "Subgroup Type", "Registered To \nTest", "Not Tested", "Valid Scores", "Mean", "L1 Percent", "L2 Percent", "L3 Percent", "L4 Percent", "L5 Percent"];
const row = (county: string | null, district: string | null, school: string | null, met: string, exceeded: string, group = "Total") =>
  [county, "", district, "", school, "", group, "", "*", "*", "80", "750", "10", "20", "20", met, exceeded];

test("New Jersey's district rows are read, not its schools or student groups", () => {
  const found = readResults([["This worksheet..."], header, row("01", "0010", "060", "90", "5"), row("01", "0010", null, "30", "10.5"), row("01", "0010", null, "1", "1", "Race/Ethnicity"), row("01", "0020", null, "*", "*"), row("State", null, null, "30", "20")]);
  assert.deepEqual([...found].map(([k, v]) => [k, v?.toFixed(3)]), [["010010", "0.405"], ["010020", undefined], [STATE, "0.500"]]);
  assert.throws(() => readResults([header.with(15, "L5 Percent"), row("State", null, null, "30", "20")]), /changed layout/);
  assert.throws(() => readResults([header, row("01", "0010", null, "30", "10")]), /no state total/);
});

test("a regional high school district fills in only the grades the town doesn't teach", () => {
  const both: Results = new Map([["town", 0.4], ["regional", 0.9]]);
  const later: Results = new Map([["regional", 0.8]]);
  const hidden: Results = new Map([["town", null], ["regional", 0.9]]);
  assert.equal(gradesThreeToEight([...Array(8).fill(both), later, later], "town", "regional")!.toFixed(2), "0.48");
  // A hidden result stays missing, instead of borrowing another district's.
  assert.equal(gradesThreeToEight([...Array(7).fill(both), hidden], "town", "regional")!.toFixed(2), "0.40");
  assert.equal(gradesThreeToEight([...Array(6).fill(both), hidden], "town", "regional"), null);
  assert.equal(highSchool(later, "town", "regional"), 0.8);
  assert.equal(highSchool(later, "town"), null);
  assert.equal(highSchool(hidden, "town", "regional"), null);
});

test("a district paid to teach older students fills in only the grades sent there", () => {
  const all: Results = new Map([["receiver", 0.9]]);
  const own: Results = new Map([["town", 0.4], ["receiver", 0.9]]);
  const every = Array(11).fill(all);
  // Sent from 9th grade: the receiver's younger grades say nothing about this town.
  assert.equal(gradesThreeToEight(every, "town", "receiver", 9), null);
  assert.equal(gradesThreeToEight(every, "town", "receiver", 0)!.toFixed(2), "0.90");
  // English 3-8, then math 3-7: with grades 7 and up sent away, three tests are the receiver's.
  const mixed = [own, own, own, own, all, all, own, own, own, own, all];
  assert.equal(gradesThreeToEight(mixed, "town", "receiver", 7)!.toFixed(3), ((8 * 0.4 + 3 * 0.9) / 11).toFixed(3));
});

test("New Jersey's sending list has no repeats or loops", async () => {
  const { sent, several, unknown } = JSON.parse(await readFile(new URL("../sending/new-jersey.json", import.meta.url), "utf8")) as Sending;
  const ids = [...Object.keys(sent), ...Object.keys(several), ...unknown];
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^34\d{5}$/);
  for (const s of Object.values(sent)) assert.ok(!ids.includes(s.to) && s.from >= 0 && s.from <= 9, s.name);
});

test("the average tax bill stands in only where the median is over the limit", () => {
  const average = { value: 26_652, moe: 900 };
  assert.equal(knownOr({ value: 7847, moe: 300 }, average).value, 7847);
  assert.equal(knownOr({ value: 10_000, moe: 300 }, average).value, 10_000);
  assert.equal(knownOr({ value: 10_000, moe: null, atLeast: true }, average), average);
  assert.equal(knownOr({ value: null, moe: null }, average), average);
});

test("an average tax bill is the total paid over the homes that paid it", () => {
  assert.equal(per({ value: 2_000_000, moe: 0 }, { value: 100, moe: 0 }).value, 20_000);
  assert.ok(parseTable([["B1_001E", "B1_001M", "state", "school district (elementary)"], ["1", "1", "34", "00002"]], ["B1_001"]).has("3400002"));
});
