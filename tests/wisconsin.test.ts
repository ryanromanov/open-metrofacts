import assert from "node:assert/strict";
import { test } from "node:test";
import { readCards } from "../pipeline/plugins/wi-report-card/files.ts";
import { readTeachers, stateAverage } from "../pipeline/plugins/wi-teachers/teachers.ts";
import { averageShare, averageYears, HIGH_SCHOOL } from "../pipeline/plugins/wi-test-scores/scores.ts";
import { idsFrom, span, withoutOnline, type Count } from "../pipeline/wisconsin/files.ts";
import { STATE } from "../shared/types.ts";

/** The parsers expect a full file, so pad with districts that say little. */
const padded = (...rows: Count[]): Count[] => [{ district: "0000", school: "", key: "tested", n: 9000 }, ...rows, ...Array.from({ length: 300 }, (_, i) => ({ district: String(7000 + i), school: "", key: "tested", n: 10 }))];

test("Wisconsin's online schools are taken out of their district, but not out of the state", () => {
  const rows = padded(
    { district: "3381", school: "", key: "tested", n: 200 },
    { district: "3381", school: "0040", key: "tested", n: 80 },
    { district: "3381", school: "0900", key: "tested", n: 120 },
  );
  const found = withoutOnline(rows, new Set(["3381|0900"]));
  assert.equal(found.get("3381")!.get("tested"), 80);
  assert.equal(found.get("0000")!.get("tested"), 9000);
  assert.throws(() => withoutOnline(padded({ district: "3381", school: "", key: "tested", n: 5 }, { district: "3381", school: "0900", key: "tested", n: 6 }), new Set(["3381|0900"])), /fewer students/);
});

test("a hidden Wisconsin school is left in, and a hidden district stays missing", () => {
  const found = withoutOnline(padded({ district: "3381", school: "", key: "tested", n: 200 }, { district: "3381", school: "0900", key: "tested", n: null }, { district: "3382", school: "", key: "tested", n: null }), new Set(["3381|0900"]));
  assert.equal(found.get("3381")!.get("tested"), 200);
  assert.equal(found.has("3382"), false);
  assert.throws(() => withoutOnline([{ district: "3381", school: "", key: "tested", n: 1 }], new Set()), /missing districts/);
});

test("Wisconsin districts are matched by their schools' federal numbers", () => {
  const school = (district: string, nces: string) => ({ district, school: "0020", online: false, nces });
  const idOf = idsFrom([school("0007", "Unknown"), school("0007", "550003000001"), school("8005", "550009900001")]);
  assert.equal(idOf("0007"), "5500030");
  assert.equal(idOf("0000"), STATE);
  assert.equal(idOf("8005"), null); // an independent charter school
  assert.throws(() => idsFrom([school("0007", "550003000001"), school("0007", "550004000001")]), /two federal numbers/);
  assert.equal(span(2026), "2025-26");
});

test("Wisconsin's tests count the same, and too few leave no score", () => {
  const counts = new Map([["ELA 11 tested", 10], ["ELA 11 met", 6], ["Mathematics 11 tested", 100], ["Mathematics 11 met", 20]]);
  assert.equal(averageShare(counts, HIGH_SCHOOL, 2)!.toFixed(2), "0.40");
  assert.equal(averageShare(new Map([["ELA 11 tested", 10]]), HIGH_SCHOOL, 2), null);
  assert.equal(averageShare(undefined, HIGH_SCHOOL, 2), null);
  assert.throws(() => averageShare(new Map([["ELA 11 tested", 1], ["ELA 11 met", 2]]), HIGH_SCHOOL, 1), /more students passed/);
  assert.equal(averageYears([0.2, 0.4])!.toFixed(2), "0.30");
  assert.equal(averageYears([0.2, null]), null);
});

test("Wisconsin's report cards are read by column name", () => {
  const names = ["District Code", "Growth Score", "State ELA Growth Score", "State Mathematics Growth Score", "Rate of AP or IB Course Completers", "Rate of Dual Enrollment Course Completers", "State Rate of AP or IB Course Completers", "State Rate of Dual Enrollment Course Completers"];
  const filler = Array.from({ length: 400 }, (_, i) => [String(5000 + i), "NA", "66", "66", "NA", "NA", "0.2", "0.3"]);
  const cards = readCards([names, ["7", "45.1", "66", "66", "0.25", "*", "0.2", "0.3"], ...filler]);
  assert.deepEqual(cards.get("0007"), { growth: 45.1, ap: 0.25, credit: null });
  assert.deepEqual(cards.get(STATE), { growth: 66, ap: 0.2, credit: 0.3 });
  assert.throws(() => readCards([names.with(1, "Growth"), ...filler]), /expected one column named Growth Score/);
  assert.throws(() => readCards([names, ["7", "450", "66", "66", "0", "0", "0", "0"], ...filler]), /isn't a Growth Score/);
});

test("Wisconsin's teacher pay is averaged over the state by students", () => {
  const line = (n: number, pay: number | null) => ({ ContractYear: 2026, ContractAgencyDisplay: `${String(n).padStart(4, "0")} - Somewhere School District`, ContractAverageSalary: pay, ContractAverageTotalExperience: 10 });
  const Data = [line(7, 50_000), line(14, 80_000), ...Array.from({ length: 400 }, (_, i) => line(1000 + i, null))];
  const found = readTeachers({ Data, Total: Data.length }, 2026);
  assert.equal(stateAverage(found, new Map([["0007", 100], ["0014", 300], ["1000", 900]]), "teacher_pay"), 72_500);
  assert.throws(() => readTeachers({ Data, Total: Data.length + 1 }, 2026), /cut short/);
  assert.throws(() => readTeachers({ Data, Total: Data.length }, 2025), /odd line/);
});
