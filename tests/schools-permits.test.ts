import assert from "node:assert/strict";
import { test } from "node:test";
import { parsePermits } from "../pipeline/plugins/census-permits/permits.ts";
import { parseEnrollment } from "../pipeline/plugins/pa-enrollment/enrollment.ts";
import { graduationRate, parseCohorts } from "../pipeline/plugins/pa-graduation/graduation.ts";
import { districtGrowth } from "../pipeline/plugins/pa-school-growth/growth.ts";
import { districtReadiness, READINESS } from "../pipeline/plugins/pa-school-growth/readiness.ts";
import { atGradeLevel, checkComplete, KEYSTONE, parseSheet, PSSA } from "../pipeline/plugins/pa-test-scores/scores.ts";
import { STATE } from "../shared/types.ts";

const header = ["Year", "AUN", "Subject", "Group", "Grade", "Number Scored", "Percent Proficient and above"];

test("test scores use all-student totals for reading and math only", () => {
  const sheet = parseSheet([
    ["2024 PSSA", null, null, null, null, null, null],
    header,
    ["2024", "1", "Math", "All Students", "Total", "100", "40"],
    ["2024", "1", "English Language Arts", "All Students", "District Total", "100", "60"],
    ["2024", "1", "Science", "All Students", "Total", "100", "90"],
    ["2024", "1", "Math", "All Students", "3", "20", "10"],
    ["2024", "1", "Math", "Female", "Total", "50", "10"],
    ["2024", "2", "Math", "All Students", "Total", "5", null],
  ], PSSA);
  const one = atGradeLevel(sheet.get("1")!, PSSA);
  assert.equal(one.value, 0.5);
  assert.ok(Math.abs(one.moe! - 1.645 * 0.05) < 1e-12);
  assert.deepEqual(atGradeLevel(sheet.get("2")!, PSSA), { value: null, moe: null });
});

test("high school results need all three subjects and a complete year", () => {
  const head = ["Year", "AUN", "Subject", "Grade", "Group", "Number Scored", "Percent Advanced/Proficient"];
  const row = (subject: string, students: string, pct: string) => ["2015", "1", subject, "11", "All Students", students, pct];
  const tested = parseSheet([head, row("Algebra I", "100", "40"), row("Literature", "100", "70"), row("Biology", "100", "70")], KEYSTONE).get("1")!;
  assert.ok(Math.abs(atGradeLevel(tested, KEYSTONE).value! - 0.6) < 1e-12);
  assert.equal(atGradeLevel(tested.slice(1), KEYSTONE).value, null);
  checkComplete(tested, KEYSTONE, "2015");
  const partial = tested.map((t) => (t.subject === "Algebra I" ? { ...t, students: 60 } : t));
  assert.throws(() => checkComplete(partial, KEYSTONE, "2022"), /2022 Algebra I results cover only 60%/);
});

test("graduation rates cover school districts only and never claim certainty", () => {
  const cohorts = parseCohorts([
    [null, "SY 2016-17 rates", null, null, null, null],
    [null, "LEA Type", "AUN", "LEA", "Grads", "Cohort"],
    [null, "CS", "9", "A charter school", "1", "2"],
    [null, "SD", "1", "A district", "50", "50"],
    [null, "SD", "2", "No high school", null, "1"],
  ]);
  assert.deepEqual([...cohorts.keys()], ["1"]);
  const rate = graduationRate(cohorts.get("1")!);
  assert.equal(rate.value, 1);
  assert.ok(rate.moe! > 0.02 && rate.moe! < 0.08);
});

test("enrollment counts kindergarten to 12th grade in school districts", () => {
  const grades = ["K5A", "K5P", "K5F", ...Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(3, "0"))];
  const row = (aun: string, type: string, preK: string, ungraded: string) => [aun, "Name", type, preK, ...grades.map(() => "10"), ungraded];
  const sheet = [["October 1 Enrollment by LEA"], ["AUN", "LEA Name", "LEA Type", "PKF", ...grades, "EUG"], row("1", "SD", "99", "3"), row("2", "CS", "0", "0")];
  assert.deepEqual([...parseEnrollment(sheet)], [["1", 153]]);
  assert.throws(() => parseEnrollment([sheet[1]!, row("1", "SD", "0", "x")]), /isn't a number/);
});

test("growth is weighted by enrollment and skips schools without a score", () => {
  const math = "MeetingAnnualAcademicGrowthExpectations_PVAASMathematicsAlgebra1_AllStudent";
  const reading = "MeetingAnnualAcademicGrowthExpectations_PVAASELALiterature_AllStudent";
  const growth = districtGrowth(
    [["AUN", "Schl", math, reading], ["1", "10", "90", "80"], ["1", "11", "60", "IS"], ["1", "12", "IS", "IS"], ["1", "13", "100", "100"]],
    [["Name", "AUN", "Schl", "Enrollment"], ["a", "1", "10", "300"], ["b", "1", "11", "100"], ["c", "1", "12", "500"], ["d", "1", "13", null]],
  );
  // School 13 has no enrollment, so it can't be weighted.
  assert.deepEqual(growth.get("1"), { points: 90 * 300 + 80 * 300 + 60 * 100, weight: 700 });
  assert.throws(() => districtGrowth([["AUN", "Schl", math, reading], ["1", "10", "12", "80"]], [["AUN", "Schl", "Enrollment"], ["1", "10", "5"]]), /outside 50-100/);
});

test("permits add up all building sizes and restore changed town codes", () => {
  const row = (county: string, place: string, town: string) =>
    ["2024", "42", "1", county, "", place, town, "", "", "", "", "", "", "", "", "12", "Town", 2, 2, 500, 1, 2, 300, 0, 0, 0, 1, 10, 900].join(",");
  const rows = parsePermits(["Survey,State,6-Digit,County,Census Place,FIPS Place,FIPS MCD", "", row("003", "51794", "51794"), row("001", "00140", "00000"), "2024,41,x"].join("\n"), "42", "2024");
  const get = (geoId: string, signal: string) => rows.find((r) => r.geoId === geoId && r.signal === signal)?.value;
  assert.equal(get("4200351696", "permitted_homes"), 14);
  assert.equal(get("4200351696", "permitted_houses_value"), 500);
  assert.equal(get("4200100140", "permitted_value"), 1700);
  assert.equal(get(STATE, "permitted_homes"), 28);
  assert.throws(() => parsePermits("Survey,State,6-Digit,County,Place,CSA", "42", "2005"), /unknown file layout/);
});

test("college and course shares are weighted by enrollment, and suppressed schools are skipped, not counted as zero", () => {
  const schools = [["AUN", "Schl", "Enrollment"], ["1", "a", "300"], ["1", "b", "100"], ["1", "c", "500"], ["2", "d", "50"]];
  const measures = (column: string) => [["AUN", "Schl", column], ["1", "a", "80"], ["1", "b", "0"], ["1", "c", "IS"], ["2", "d", "Suppress:Data Does Not Apply"]];
  for (const name of READINESS.ap) {
    const found = districtReadiness(measures(name), schools, "ap");
    assert.deepEqual([...found], [["1", { points: 240, weight: 400 }]]);
  }
  assert.throws(() => districtReadiness(measures("Other"), schools, "college"), /no column/);
});
