import type { Observation } from "../../../shared/types.ts";
import { table } from "../../pennsylvania/files.ts";

export interface Exam {
  subjects: string[];
  /** What the row for all of a district's students has under "Grade". It can vary by year. */
  allGrades: string[];
}

export const PSSA: Exam = { subjects: ["English Language Arts", "Math"], allGrades: ["Total", "District Total"] };
export const KEYSTONE: Exam = { subjects: ["Algebra I", "Literature", "Biology"], allGrades: ["11"] };

export interface Tested {
  subject: string;
  students: number;
  /** Fraction proficient or advanced. */
  proficient: number;
}

const Z90 = 1.645;
const MIN_COVERAGE = 0.95;

/** All-student totals by the state's district number (AUN). Suppressed results are left out. */
export function parseSheet(rows: (string | null)[][], exam: Exam): Map<string, Tested[]> {
  const { lines, column } = table(rows);
  const aun = column("AUN");
  const subject = column("Subject");
  const group = column("Group");
  const grade = column("Grade");
  const scored = column("Number Scored");
  const pct = column("Percent Proficient and above", "Percent Advanced/Proficient", "% Advanced/Proficient");
  const out = new Map<string, Tested[]>();
  for (const r of lines) {
    if (r[group] !== "All Students" || !exam.allGrades.includes(r[grade] ?? "") || !exam.subjects.includes(r[subject] ?? "")) continue;
    const list = out.get(r[aun]!) ?? [];
    out.set(r[aun]!, list);
    const students = Number(r[scored]);
    const proficient = r[pct] == null || r[pct]!.trim() === "" ? NaN : Number(r[pct]) / 100;
    if (students > 0 && Number.isFinite(proficient)) list.push({ subject: r[subject]!, students, proficient });
  }
  if (!out.size) throw new Error("test file has no all-student totals");
  return out;
}

const studentsBySubject = (tested: Tested[], exam: Exam): number[] =>
  exam.subjects.map((s) => tested.filter((t) => t.subject === s).reduce((n, t) => n + t.students, 0));

/**
 * Some years' files leave out many students, such as those excused during the pandemic, and the
 * ones left out aren't typical. Those years can't be compared with others.
 */
export function checkComplete(tested: Tested[], exam: Exam, period: string): void {
  const counts = studentsBySubject(tested, exam);
  const most = Math.max(...counts);
  exam.subjects.forEach((s, i) => {
    if (counts[i]! < most * MIN_COVERAGE) throw new Error(`${period} ${s} results cover only ${Math.round((counts[i]! / most) * 100)}% of students`);
  });
}

/** All subjects combined, with a margin that reflects how much a class of this size varies by chance. */
export function atGradeLevel(tested: Tested[], exam: Exam): Pick<Observation, "value" | "moe"> {
  const counts = studentsBySubject(tested, exam);
  if (counts.some((n) => n === 0)) return { value: null, moe: null };
  const tests = tested.reduce((n, t) => n + t.students, 0);
  const p = tested.reduce((n, t) => n + t.students * t.proficient, 0) / tests;
  // The same students take every test, so count students rather than tests.
  return { value: p, moe: Z90 * Math.sqrt((p * (1 - p)) / Math.max(...counts)) };
}
