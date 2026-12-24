import { table } from "../../pennsylvania/files.ts";
import { schoolEnrollment, type Growth } from "./growth.ts";

/** Column names by measure. The state renamed some in the 2025 file, when it switched from graduates to 12th graders. */
export const READINESS = {
  college: ["PercentofGraduatestwoyearspriortoreportedyearEnrolledinaninstitutionofHigherEducation_AllStudent"],
  ap: [
    "Percentof12thGradersWhoTookAdvancedPlacementAPInternationalBaccalaureateIB_AllStudent",
    "PercentofGraduatesWhoTookAdvancedPlacementAPInternationalBaccalaureateIB_AllStudent",
  ],
  credit: [
    "Percentof12thGradersWhoTookinCollegeCourseOfferingsDualCreditEnrollment_AllStudent",
    "PercentofGraduatesWhoTookinCollegeCourseOfferingsDualEnrollment_AllStudent",
  ],
};
export type Readiness = keyof typeof READINESS;

type Rows = (string | null)[][];

/** Shares by state number (AUN), weighted by school enrollment. Suppressed and not-applicable schools are skipped. */
export function districtReadiness(measures: Rows, schools: Rows, measure: Readiness): Map<string, Growth> {
  const enrollment = schoolEnrollment(schools);
  const m = table(measures);
  const [aun, school, value] = [m.column("AUN"), m.column("Schl"), m.column(...READINESS[measure])];
  const out = new Map<string, Growth>();
  for (const r of m.lines) {
    const students = enrollment.get(`${r[aun]}|${r[school]}`);
    const percent = r[value]?.trim() ? Number(r[value]) : NaN;
    if (!students || Number.isNaN(percent)) continue;
    if (percent < 0 || percent > 100) throw new Error(`${measure} is ${percent}%`);
    const g = out.get(r[aun]!) ?? { points: 0, weight: 0 };
    out.set(r[aun]!, { points: g.points + (percent / 100) * students, weight: g.weight + students });
  }
  if (!out.size) throw new Error(`no values found for ${measure}`);
  return out;
}
