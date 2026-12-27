import type { Observation } from "../../../shared/types.ts";
import { irn } from "../../ohio/files.ts";
import { graduationRate } from "../pa-graduation/graduation.ts";

type Sheet = (string | null)[][];
type Line = { number: string; cell(name: RegExp): string };

/** The lines about districts, read by column name because the order and wording change from year to year. */
function lines(sheet: Sheet): Line[] {
  const header = sheet[0]!.map((h) => (h ?? "").replace(/\s+/g, " ").trim());
  const found = new Map<RegExp, number>();
  const column = (name: RegExp): number => {
    const matches = header.flatMap((h, i) => (name.test(h) ? [i] : []));
    if (matches.length !== 1) throw new Error(`Ohio report card: expected one column like ${name}, found ${matches.length}`);
    return matches[0]!;
  };
  const out = sheet.slice(1).filter((r) => /\d/.test(r[0] ?? "")).map((r) => ({
    number: irn(r[0]),
    cell(name: RegExp): string {
      if (!found.has(name)) found.set(name, column(name));
      return r[found.get(name)!]?.trim() ?? "";
    },
  }));
  if (out.length < 600) throw new Error("Ohio report card: a file is missing districts");
  return out;
}

/** "NC" means not calculated, and "<10" means too few students to say. Anything else that isn't a number stops the build. */
function amount(text: string): number | null {
  if (text === "" || text === "NC" || /^<\s*10$/.test(text)) return null;
  const n = Number(text.replace(/[$,]/g, ""));
  if (!Number.isFinite(n)) throw new Error(`Ohio report card: "${text}" isn't a number`);
  return n;
}

function percent(text: string): number | null {
  const n = amount(text);
  if (n !== null && (n < 0 || n > 100)) throw new Error("Ohio report card: a percentage is out of range");
  return n === null ? null : n / 100;
}

export type Amount = Pick<Observation, "value" | "moe">;
export interface Result { districts: Map<string, Amount>; state: Amount }

const plain = (value: number | null): Amount => ({ value, moe: null });

/** One figure per district, with the state's as the average weighted by students or teachers. */
function weighted(rows: { number: string; value: number | null; weight: number | null }[]): Result {
  let total = 0;
  let weights = 0;
  for (const { value, weight } of rows) {
    if (value === null || weight === null) continue;
    total += value * weight;
    weights += weight;
  }
  if (!weights) throw new Error("Ohio report card: no values to average");
  return { districts: new Map(rows.map((r) => [r.number, plain(r.value)])), state: plain(total / weights) };
}

/** Students in the class that should have graduated the spring before the file's year. */
export function graduation(sheet: Sheet, year: number): Result {
  const name = (part: string) => new RegExp(`^Four.Year Graduation Rate ${part} - Class of ${year - 1}$`);
  const [graduated, students] = [name("Numerator"), name("Denominator")];
  const all = { graduates: 0, students: 0 };
  const districts = new Map(lines(sheet).map((l) => {
    const c = { graduates: amount(l.cell(graduated)), students: amount(l.cell(students)) };
    if (c.graduates === null || !c.students) return [l.number, plain(null)];
    if (c.graduates > c.students) throw new Error(`Ohio report card: bad graduation counts for ${l.number}`);
    all.graduates += c.graduates;
    all.students += c.students;
    return [l.number, graduationRate({ graduates: c.graduates, students: c.students })];
  }));
  return { districts, state: graduationRate(all) };
}

const GRADES = ["Kindergarten", "First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth", "Tenth", "Eleventh", "Twelfth"]
  .map((g) => new RegExp(`^${g}( Grade)? Enrollment$`));
/** The state hides grades with fewer than 10 students. They count as 5 each, unless more than half of a district's grades are hidden. */
const HIDDEN = 5;

export function enrollment(sheet: Sheet): Result {
  let all = 0;
  const districts = new Map(lines(sheet).map((l) => {
    const grades = GRADES.map((g) => amount(l.cell(g)));
    if (grades.filter((g) => g === null).length > GRADES.length / 2) return [l.number, plain(null)];
    const students = grades.reduce<number>((sum, g) => sum + (g ?? HIDDEN), 0);
    all += students;
    return [l.number, plain(students)];
  }));
  return { districts, state: plain(all) };
}

const TEACHERS = /^(TEACHER_FTE|FTE Full Time Tchrs)$/;
export const teacherPay = (sheet: Sheet): Result => weighted(lines(sheet).map((l) =>
  ({ number: l.number, value: amount(l.cell(/^TEACHER.AVG.SALARY$/i)) || null, weight: amount(l.cell(TEACHERS)) })));
export const teacherExperience = (sheet: Sheet, misreported: string[] = []): Result => weighted(lines(sheet).map((l) =>
  ({ number: l.number, value: misreported.includes(l.number) ? null : amount(l.cell(/^TEACHER_AVG_EXPERIENCE$/)), weight: amount(l.cell(TEACHERS)) })));

/** The state's effect size in hundredths, so 0 is as expected. */
export const growth = (sheet: Sheet): Result => weighted(lines(sheet).map((l) => {
  const effect = amount(l.cell(/^Overall Composite Effect Size$/));
  return { number: l.number, value: effect === null ? null : Math.round(effect * 100), weight: amount(l.cell(/^Overall ELA Student Count$/)) };
}));

export const college = (sheet: Sheet, year: number): Result => weighted(lines(sheet).map((l) => ({
  number: l.number,
  value: percent(l.cell(new RegExp(`^Percent of ${year - 3} 4 Year Graduation Cohort Enrolled in College within 2 Years`))),
  weight: amount(l.cell(new RegExp(`^${year - 3} 4 Year Graduation Cohort Denominator$`))),
})));

/** The two sheets list the same class, and only the first says how many students were in it. */
export function readiness(overview: Sheet, details: Sheet): { ap: Result; credit: Result } {
  const students = new Map(lines(overview).map((l) => [l.number, amount(l.cell(/^Graduation Cohort$/))]));
  return {
    ap: weighted(lines(details).map((l) => ({ number: l.number, value: percent(l.cell(/^AP Participation Percent$/)), weight: students.get(l.number) ?? null }))),
    credit: weighted(lines(overview).map((l) => ({
      number: l.number, value: percent(l.cell(/^Percent of Students who Earned 12 or more Dual Enrollment Credits$/)), weight: students.get(l.number)!,
    }))),
  };
}

export const absence = (sheet: Sheet): Result => weighted(lines(sheet).filter((l) => l.cell(/^Student Group$/) === "All Students").map((l) =>
  ({ number: l.number, value: percent(l.cell(/^Chronic Absenteeism Rate$/)), weight: amount(l.cell(/^Enrollment$/)) })));
