/** Wisconsin's graduation, college, absence and enrollment figures by district. See docs/data-sources.md. */
import { STATE, type Observation } from "../../../shared/types.ts";
import type { PluginContext, SourcePlugin } from "../../core/plugin.ts";
import { counts, districtIds, enrollment, highSchools, LATEST, LICENSE, NO_ONLINE, NOTICE, PAGE, PUBLISHER } from "../../wisconsin/files.ts";
import { graduationRate } from "../pa-graduation/graduation.ts";

/** In files for earlier classes, several districts list nearly everyone as still in school or finishing some other way, which can't be right. */
const FIRST_CLASS = 2019;
const LAST_CLASS = 2025;
/** The latest class with a second fall on file, since some graduates start college a year late. */
const COLLEGE_CLASS = 2024;

/** Students who started ninth grade together, and how many finished with a regular diploma in four years. */
async function graduates(ctx: PluginContext, spring: number): Promise<Map<string, { graduates: number; students: number }>> {
  const opts = { columns: ["COMPLETION_STATUS", "COHORT_COUNT", "STUDENT_COUNT"], where: "GROUP_BY = 'All Students' AND TIMEFRAME = '4-Year rate'" };
  const students = await counts(ctx, "hs_completion_certified", spring, { ...opts, key: "'students'", n: "COHORT_COUNT", group: "max" });
  const finished = await counts(ctx, "hs_completion_certified", spring, { ...opts, key: "CASE WHEN COMPLETION_STATUS LIKE 'Completed - Regular%' THEN 'graduates' ELSE 'others' END", n: "STUDENT_COUNT" });
  return new Map([...students].flatMap(([district, c]) => {
    const n = c.get("students")!;
    return n > 0 ? [[district, { students: n, graduates: finished.get(district)?.get("graduates") ?? 0 }] as const] : [];
  }));
}

async function collect(ctx: PluginContext): Promise<Observation[]> {
  const idOf = await districtIds(ctx);
  const places = [{ id: STATE, high: STATE }, ...await highSchools(ctx)];
  const out: Observation[] = [];
  /** `older` figures come from the high school district, where a town has a separate one. */
  const add = <T>(signal: string, period: number, found: Map<string, T>, figure: (v: T) => Pick<Observation, "value" | "moe">, older = false) => {
    const byId = new Map([...found].map(([number, v]) => [idOf(number), v]));
    for (const { id, high } of places) {
      const v = byId.get(older ? high : id);
      out.push({ geoId: id, signal, period: String(period), ...(v === undefined ? { value: null, moe: null } : figure(v)) });
    }
  };

  for (const year of [FIRST_CLASS, LAST_CLASS]) add("graduation_rate", year, await graduates(ctx, year), graduationRate, true);

  const wentOn = await counts(ctx, "postsecondary_enrollment_current", COLLEGE_CLASS, { columns: ["STUDENT_COUNT"], where: "GROUP_BY = 'All Students'", key: "'college'", n: "STUDENT_COUNT" });
  const finished = await graduates(ctx, COLLEGE_CLASS);
  const college = new Map([...finished].flatMap(([district, { graduates: n }]) => {
    const went = wentOn.get(district)?.get("college");
    // A few finish a year late and still go, which can push a small district just past everyone.
    return went !== undefined && n > 0 ? [[district, Math.min(went / n, 1)] as const] : [];
  }));
  add("college_going", COLLEGE_CLASS, college, (value) => ({ value, moe: null }), true);

  const absent = await counts(ctx, "absenteeism_certified", LATEST - 1, { columns: ["ABSENCE_COUNT", "STUDENT_COUNT"], where: "GROUP_BY = 'All Students' AND ABSENTEE_MEASURE LIKE '%ESSA%'", key: "'absent'", n: "ABSENCE_COUNT" });
  const present = await counts(ctx, "absenteeism_certified", LATEST - 1, { columns: ["ABSENCE_COUNT", "STUDENT_COUNT"], where: "GROUP_BY = 'All Students' AND ABSENTEE_MEASURE LIKE '%ESSA%'", key: "'students'", n: "STUDENT_COUNT" });
  add("chronic_absence", LATEST - 2, new Map([...absent].map(([d, c]) => [d, c.get("absent")! / present.get(d)!.get("students")!])), (value) => ({ value, moe: null }));

  // Counted each September, so a year here means the school year that starts that fall.
  for (const spring of [2017, LATEST]) add("enrollment", spring - 1, await enrollment(ctx, spring), (value) => ({ value, moe: 0 }));
  return out;
}

export default {
  id: "wi-school-data",
  name: "WISEdash data files by district",
  publisher: PUBLISHER,
  url: PAGE,
  license: LICENSE,
  notice: NOTICE,
  cadence: "yearly",
  states: ["55"],
  geoLevel: "district",
  signals: [
    {
      id: "graduation_rate",
      label: "Graduation rate",
      description: `Share of students who earned a regular diploma within four years of starting ninth grade. Most districts are above 90%, so small differences say little. Where a town's older students go to a separate high school district, this is that district's rate. ${NO_ONLINE}`,
      unit: "share",
      change: "points",
    },
    {
      id: "college_going",
      label: "Graduates who went to college",
      description: `Students from the class of ${COLLEGE_CLASS} who enrolled in college by the second fall after high school, compared with the number who graduated on time. It's closely tied to family income, so it says as much about who lives there as about the school. Not going to college isn't a failure: many graduates go straight to work or the military. ${NO_ONLINE}`,
      unit: "share",
    },
    {
      id: "chronic_absence",
      label: "Students who miss a lot of school",
      description: `Share of students who missed at least a tenth of the school year, for any reason. The state calls this chronic absenteeism. Lower is better. It's closely tied to family income. ${NO_ONLINE}`,
      unit: "share",
    },
    {
      id: "enrollment",
      label: "Students enrolled",
      description: `Kindergarten to 12th grade students in the district's own schools each September. It includes students who come from other districts, and leaves out those who live there but go elsewhere, so a drop can mean families switched schools rather than moved away. ${NO_ONLINE}`,
      unit: "count",
      change: "percent",
    },
  ],
  collect,
} satisfies SourcePlugin;
