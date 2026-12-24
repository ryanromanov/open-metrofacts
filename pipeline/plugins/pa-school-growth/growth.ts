import { table } from "../../pennsylvania/files.ts";

const SCORES = [
  "MeetingAnnualAcademicGrowthExpectations_PVAASMathematicsAlgebra1_AllStudent",
  "MeetingAnnualAcademicGrowthExpectations_PVAASELALiterature_AllStudent",
];

export interface Growth {
  /** Sum of score times enrollment, over schools and both subjects. */
  points: number;
  weight: number;
}

type Rows = (string | null)[][];

/** Students by "district number|school number". */
export function schoolEnrollment(schools: Rows): Map<string, number> {
  const s = table(schools);
  const [aun, school, enrollment] = [s.column("AUN"), s.column("Schl"), s.column("Enrollment")];
  return new Map(s.lines.map((r) => [`${r[aun]}|${r[school]}`, Number(r[enrollment] ?? NaN)]));
}

/** Totals by state number (AUN), including charter schools. Schools without a score or an enrollment count are skipped. */
export function districtGrowth(measures: Rows, schools: Rows): Map<string, Growth> {
  const enrollment = schoolEnrollment(schools);
  const m = table(measures);
  const [aun, school] = [m.column("AUN"), m.column("Schl")];
  const scores = SCORES.map((name) => m.column(name));
  const out = new Map<string, Growth>();
  for (const r of m.lines) {
    const students = enrollment.get(`${r[aun]}|${r[school]}`);
    if (!students) continue; // missing, zero or not a number
    for (const c of scores) {
      const score = Number(r[c] ?? NaN); // "IS" means too few students
      if (Number.isNaN(score)) continue;
      if (score < 50 || score > 100) throw new Error(`growth score ${score} is outside 50-100`);
      const g = out.get(r[aun]!) ?? { points: 0, weight: 0 };
      out.set(r[aun]!, { points: g.points + score * students, weight: g.weight + students });
    }
  }
  if (!out.size) throw new Error("no growth scores found");
  return out;
}
