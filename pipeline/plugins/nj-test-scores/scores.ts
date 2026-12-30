import { STATE } from "../../../shared/types.ts";

/** Grade 8 math is left out, because strong students take the algebra test instead. */
export const GRADES_3_TO_8 = ["ELA03", "ELA04", "ELA05", "ELA06", "ELA07", "ELA08", "MAT03", "MAT04", "MAT05", "MAT06", "MAT07"];
export const HIGH_SCHOOL = "ELA09";
/** About two thirds. A few results are hidden, and one or two grades would say little about a district. */
const MIN_TESTS = 7;

/** Share of students at the top two of five levels, by the state's county and district number. Null when hidden. */
export type Results = Map<string, number | null>;

const COLUMNS = { county: 0, district: 2, school: 4, group: 6, met: 15, exceeded: 16 };

export function readResults(rows: (string | null)[][]): Results {
  const start = rows.findIndex((r) => /^County\s*Code$/.test(r[0]?.trim() ?? ""));
  const names = (rows[start] ?? []).map((h) => h?.replace(/\s+/g, " ").trim());
  if (start < 0 || names[COLUMNS.district] !== "District Code" || names[COLUMNS.school] !== "School Code" || names[COLUMNS.group] !== "Subgroup" || names[COLUMNS.met] !== "L4 Percent" || names[COLUMNS.exceeded] !== "L5 Percent") {
    throw new Error("New Jersey's score file changed layout");
  }
  const out: Results = new Map();
  for (const r of rows.slice(start + 1)) {
    if (r[COLUMNS.group] !== "Total" || r[COLUMNS.school]) continue;
    const parts = [r[COLUMNS.met], r[COLUMNS.exceeded]].map((v) => (v == null || v.trim() === "" ? NaN : Number(v)));
    const share = parts.every(Number.isFinite) ? (parts[0]! + parts[1]!) / 100 : null;
    if (share !== null && !(share >= 0 && share <= 1.002)) throw new Error(`New Jersey score out of range: ${share}`);
    out.set(r[COLUMNS.district] ? `${r[COLUMNS.county]}${r[COLUMNS.district]}` : STATE, share === null ? null : Math.min(share, 1));
  }
  if (out.get(STATE) == null) throw new Error("New Jersey's score file has no state total");
  return out;
}

/**
 * Averages a district's tests, in the order of GRADES_3_TO_8. Where its schools stop before 8th grade, the results of
 * the district that takes over fill in the grades it doesn't teach, starting at the first grade sent there.
 */
export function gradesThreeToEight(tests: Results[], own: string, later?: string, from = 0): number | null {
  const taken = (i: number) => Number(GRADES_3_TO_8[i]!.slice(-2)) >= from;
  const shares = tests.map((t, i) => (t.has(own) ? t.get(own)! : (later && taken(i) ? t.get(later) : null))).filter((v): v is number => typeof v === "number");
  return shares.length < MIN_TESTS ? null : shares.reduce((a, b) => a + b, 0) / shares.length;
}

/** The district's own high school, or the one that takes over. */
export function highSchool(test: Results, own: string, later?: string): number | null {
  return test.has(own) ? test.get(own)! : (later ? test.get(later) ?? null : null);
}
