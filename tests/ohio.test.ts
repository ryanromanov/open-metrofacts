import assert from "node:assert/strict";
import { test } from "node:test";
import { shownName } from "../pipeline/housing/names.ts";
import { irn } from "../pipeline/ohio/files.ts";
import { projectsFrom, type Row } from "../pipeline/plugins/oh-construction-permits/permits.ts";
import { PLACES } from "../pipeline/plugins/oh-construction-permits/places.ts";
import { enrollment, graduation, teacherPay } from "../pipeline/plugins/oh-report-card/files.ts";
import { averageProficient, HIGH_SCHOOL } from "../pipeline/plugins/oh-test-scores/scores.ts";
import { STATE } from "../shared/types.ts";

const heading = (test: string, place: string) => `${test}  2025-2026 Percent Proficient or above - ${place}`;
const header = ["District IRN", ...["High School Algebra I", "High School English II"].flatMap((t) => ["District", "Similar District", "State"].map((p) => heading(t, p)))];

test("Ohio's scores are averaged, and a district missing a test has none", () => {
  const found = averageProficient([header, ["442", " 40", "90", "NC", "60", "90", "62"], ["000450", "NC", "90", "50", "80", "90", "62"]], HIGH_SCHOOL, 2026);
  assert.deepEqual(found.get("000442"), { value: 0.5, moe: null });
  assert.deepEqual(found.get("000450"), { value: null, moe: null });
  assert.deepEqual(found.get(STATE), { value: 0.56, moe: null });
  assert.equal(irn("OH-000442"), "000442");
});

test("a changed Ohio file stops the build", () => {
  assert.throws(() => averageProficient([header, ["442", "40", "", "", "60", "", ""]], HIGH_SCHOOL, 2025), /expected one column/);
  assert.throws(() => averageProficient([header, ["442", "140", "", "50", "60", "", "50"]], HIGH_SCHOOL, 2026), /out of range/);
});

/** The parsers expect a full file, so pad with districts that have no figures. */
const file = (header: string[], ...rows: string[][]) => [header, ...rows, ...Array.from({ length: 600 }, (_, i) => [String(900000 + i), ...header.slice(1).map(() => "NC")])];

test("Ohio's graduation rate counts students, and hidden districts have none", () => {
  const rates = (year: number, word = "Four Year") => [`${word} Graduation Rate Numerator - Class of ${year}`, `${word} Graduation Rate Denominator - Class of ${year}`];
  const { districts, state } = graduation(file(["District IRN", ...rates(2025)], ["442", "90", "100"], ["450", "40", "100"], ["469", "<10", "<10"]), 2026);
  assert.equal(districts.get("000442")!.value, 0.9);
  assert.equal(districts.get("000469")!.value, null);
  assert.equal(state.value, 0.65);
  assert.throws(() => graduation(file(["District IRN", ...rates(2024)], ["442", "90", "100"]), 2026), /expected one column/);
});

test("Ohio's hidden grades count as five students unless most are hidden", () => {
  const grades = ["Kindergarten", ...["First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth", "Tenth", "Eleventh", "Twelfth"].map((g) => `${g} Grade`)].map((g) => `${g} Enrollment`);
  const { districts, state } = enrollment(file(["District IRN", ...grades], ["442", "<10", ...Array(12).fill("20")], ["450", ...Array(7).fill("<10"), ...Array(6).fill("20")]));
  assert.equal(districts.get("000442")!.value, 245);
  assert.equal(districts.get("000450")!.value, null);
  assert.equal(state.value, 245);
});

test("Ohio's teacher pay is averaged by teachers", () => {
  const { districts, state } = teacherPay(file(["DIST_IRN", "TEACHER_AVG_SALARY", "TEACHER_FTE"], ["442", "$60,000.00", "30"], ["450", "$80,000.00", "10"]));
  assert.equal(districts.get("000442")!.value, 60000);
  assert.equal(state.value, 65000);
  assert.throws(() => teacherPay(file(["DIST_IRN", "TEACHER_AVG_SALARY", "TEACHER_FTE"], ["442", "unknown", "30"])), /isn't a number/);
});

test("an Ohio project is dated by its first permit, wherever the renewals are listed", () => {
  const row = (ohio_epa_no: string, issued: string, permit_status = "ACTIVE", x: number | null = -83): Row => ({ ohio_epa_no, facility_name: "Oak Estates", issue_date: Date.parse(issued), permit_status, x, y: x && 40 });
  const { permits, facilities } = projectsFrom([
    row("3GC1*BG", "2023-06-01"), row("3GC1*AG", "2012-06-01", "EXPIRED", null), row("3GC2*AG", "2024-01-01", "REVOKED"),
    row("3GC3*CG", "2023-06-01"), // Its first permit isn't listed, so its age is unknown.
  ]);
  assert.deepEqual(permits, [{ id: "3GC1", version: 1, status: "EFF", issued: "2012-06-01" }, { id: "3GC2", version: 0, status: "TRM", issued: "2024-01-01" }]);
  assert.deepEqual(facilities[0], { id: "3GC1", name: "Oak Estates", lat: 40, lon: -83 });
  assert.throws(() => projectsFrom([row("3GC4*AG", "2024-01-01", "PAUSED")]), /unknown status/);
});

test("Ohio's extra words don't let a person's name through", () => {
  assert.equal(shownName("Harvest Crossing Subdivision", PLACES), "Harvest Crossing Subdivision");
  assert.equal(shownName("Harvest Crossing Subdivision"), "Private subdivision");
  assert.equal(shownName("Doe Crossing Subdivision", PLACES), "Private subdivision");
});
