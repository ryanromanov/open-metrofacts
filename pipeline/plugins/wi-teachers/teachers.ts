export interface Teachers { teacher_pay: number | null; teacher_experience: number | null }

interface Line { ContractYear: number; ContractAgencyDisplay: string; ContractAverageSalary: number | null; ContractAverageTotalExperience: number | null }

/** Average pay and experience by the state's district number. */
export function readTeachers(report: unknown, spring: number): Map<string, Teachers> {
  const { Data: lines, Total: total } = report as { Data: Line[]; Total: number };
  if (!Array.isArray(lines) || lines.length !== total || total < 400) throw new Error(`Wisconsin's ${spring} teacher report is cut short`);
  const out = new Map<string, Teachers>();
  for (const l of lines) {
    const number = /^(\d{4}) - /.exec(l.ContractAgencyDisplay)?.[1];
    if (!number || out.has(number) || l.ContractYear !== spring) throw new Error(`Wisconsin's ${spring} teacher report has an odd line for ${l.ContractAgencyDisplay}`);
    const [pay, years] = [l.ContractAverageSalary, l.ContractAverageTotalExperience];
    if (pay && !(pay > 20_000 && pay < 200_000)) throw new Error(`teacher pay out of range in ${l.ContractAgencyDisplay}: ${pay}`);
    out.set(number, { teacher_pay: pay || null, teacher_experience: years || null });
  }
  return out;
}

/** The report has no state average or count of teachers, so districts are weighted by their students. */
export function stateAverage(found: Map<string, Teachers>, students: Map<string, number>, what: keyof Teachers): number {
  let total = 0;
  let weights = 0;
  for (const [number, t] of found) {
    const weight = students.get(number);
    if (t[what] === null || !weight) continue;
    total += t[what] * weight;
    weights += weight;
  }
  if (!weights) throw new Error("no Wisconsin teachers to average");
  return total / weights;
}
