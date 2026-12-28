import { ALL, complete, type Row } from "../../west-virginia/files.ts";

export type Test = { subject: "math" | "reading"; grade: number };
const GRADES = [3, 4, 5, 6, 7, 8, 11];
const both = (grades: number[]): Test[] => (["math", "reading"] as const).flatMap((subject) => grades.map((grade) => ({ subject, grade })));
export const GRADES_3_TO_8 = both([3, 4, 5, 6, 7, 8]);
/** The SAT, which every 11th grader takes in school. */
export const HIGH_SCHOOL = both([11]);

/** Where each test's share proficient is. Files from 2023 on name the subject and grade; older ones have only the repeated word "Proficiency". */
export function columns(header: Row): (test: Test) => number {
  const named = header.some((h) => h?.startsWith("Mathematics: Grade"));
  if (named) {
    return ({ subject, grade }) => {
      const names = (subject === "math" ? ["Mathematics"] : ["Reading", "ELA"]).map((s) => `${s}: Grade ${String(grade).padStart(2, "0")}`);
      const found = header.flatMap((h, i) => (names.includes(h?.trim() ?? "") ? [i] : []));
      if (found.length !== 1) throw new Error(`expected one column for ${names[0]}, found ${found.length}`);
      return found[0]!;
    };
  }
  // Grades 3 to 8, 11 and all grades, five columns each, for math and then reading.
  const shares = header.flatMap((h, i) => (/^Proficiency Rate/.test(h ?? "") ? [i] : []));
  if (shares.length < 16 || shares.some((c, i) => c !== 10 + 5 * i)) throw new Error("West Virginia's older score files have changed layout");
  return ({ subject, grade }) => shares[(subject === "math" ? 0 : 8) + GRADES.indexOf(grade)]!;
}

/** Average share proficient by place. Null when any of the tests is hidden, which the state does for small groups. */
export function averageProficient(rows: Row[], tests: Test[], year: number, idOf: (number: string) => string | null): Map<string, number | null> {
  const [header, ...rest] = rows;
  const at = columns(header!);
  const scale = year < 2023 ? 100 : 1;
  const out = new Map<string, number | null>();
  for (const r of rest) {
    if (r[2] !== ALL || !r.slice(3, 7).some((v) => /^Total( \(All Students\))?$/.test(v?.trim() ?? ""))) continue;
    const id = idOf(r[0]!);
    if (!id) continue;
    if (out.has(id)) throw new Error(`${year} lists ${r[1]} twice`);
    const shares = tests.map((t) => {
      const v = r[at(t)]?.trim();
      if (!v || /^\*+$/.test(v)) return null;
      const share = Number(v) / scale;
      if (!(share >= 0 && share <= 1)) throw new Error(`${year}: ${r[1]} has a share out of range: ${v}`);
      return share;
    });
    out.set(id, shares.includes(null) ? null : shares.reduce<number>((a, b) => a + b!, 0) / shares.length);
  }
  return complete(out, `West Virginia's ${year} score file`);
}

/** Each place's average over several years, every year counting the same. Null when any year is hidden. */
export function averageYears(years: Map<string, number | null>[]): Map<string, number | null> {
  return new Map([...years[0]!.keys()].map((id) => {
    const values = years.map((y) => y.get(id) ?? null);
    return [id, values.includes(null) ? null : values.reduce<number>((a, b) => a + b!, 0) / values.length];
  }));
}
