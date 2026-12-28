import { ALL, amount, complete, type Row } from "../../west-virginia/files.ts";

/** Four-year graduation rate by place. `cohort` is the column with the number of students; graduates and the rate follow it. */
export function graduation(rows: Row[], cohort: number, what: string, idOf: (number: string) => string | null): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) {
    if (r[1] !== ALL) continue;
    const id = idOf(r[0]!);
    if (!id) continue;
    const [students, graduates, rate] = [0, 1, 2].map((i) => amount(r[cohort + i], `${what}, ${r[cohort - 1]}`)) as [number, number, number];
    if (Math.abs((graduates / students) * 100 - rate) > 0.02) throw new Error(`${what}: ${r[cohort - 1]}'s rate doesn't match its counts`);
    out.set(id, graduates / students);
  }
  return complete(out, what);
}
