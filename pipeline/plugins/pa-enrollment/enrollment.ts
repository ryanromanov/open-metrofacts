import { table } from "../../pennsylvania/files.ts";

// Kindergarten (half-day and full-day) to 12th grade. Pre-K is left out because districts start and drop programs.
const GRADES = ["K5A", "K5P", "K5F", "001", "002", "003", "004", "005", "006", "007", "008", "009", "010", "011", "012"];
// Students not assigned to a grade, listed only in older files.
const UNGRADED = ["EUG", "SUG"];

/** Students by state number (AUN), school districts only. */
export function parseEnrollment(rows: (string | null)[][]): Map<string, number> {
  const { lines, column, has } = table(rows);
  const type = column("LEA Type");
  const aun = column("AUN");
  const grades = [...GRADES, ...UNGRADED.filter(has)].map((g) => column(g));
  const out = new Map<string, number>();
  for (const r of lines) {
    if (r[type]?.trim() !== "SD") continue;
    const id = r[aun]!.trim();
    const students = grades.reduce((n, c) => n + Number(r[c] ?? NaN), 0);
    if (!Number.isFinite(students)) throw new Error(`enrollment for district ${id} has a grade that isn't a number`);
    if (out.has(id)) throw new Error(`district ${id} is listed twice`);
    out.set(id, students);
  }
  if (!out.size) throw new Error("enrollment file has no school districts");
  return out;
}
