import type { Observation } from "../../../shared/types.ts";
import { table } from "../../pennsylvania/files.ts";

export interface Cohort {
  graduates: number;
  students: number;
}

const Z90 = 1.645;
// Midland has no high school but is listed with a stray student.
const MIN_STUDENTS = 5;

/** School districts by state number (AUN). Charter and technical schools are left out. */
export function parseCohorts(rows: (string | null)[][]): Map<string, Cohort> {
  const { lines, column } = table(rows);
  const type = column("LEA Type");
  const aun = column("AUN");
  const graduates = column("Grads", "Total Grads");
  const students = column("Cohort", "Total Cohort");
  const out = new Map<string, Cohort>();
  for (const r of lines) {
    if (r[type]?.trim() !== "SD") continue;
    const id = r[aun]!.trim();
    if (Number(r[students]) < MIN_STUDENTS) continue;
    const c = { graduates: Number(r[graduates] ?? NaN), students: Number(r[students] ?? NaN) };
    if (out.has(id)) throw new Error(`district ${id} is listed twice`);
    if (!(c.students > 0 && c.graduates >= 0 && c.graduates <= c.students)) throw new Error(`bad graduation counts for district ${id}`);
    out.set(id, c);
  }
  if (!out.size) throw new Error("graduation file has no school districts");
  return out;
}

export function graduationRate({ graduates, students }: Cohort): Pick<Observation, "value" | "moe"> {
  // Adding two graduates and two non-graduates keeps the margin above zero when everyone graduates.
  const n = students + 4;
  const p = (graduates + 2) / n;
  return { value: graduates / students, moe: Z90 * Math.sqrt((p * (1 - p)) / n) };
}
