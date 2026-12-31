/** Wisconsin's state tests by school district: grades 3-8 and the ACT in 11th grade. See docs/data-sources.md. */
import { STATE, type Observation } from "../../../shared/types.ts";
import type { PluginContext, SourcePlugin } from "../../core/plugin.ts";
import { counts, districtIds, highSchools, LICENSE, NO_ONLINE, NOTICE, PAGE, PUBLISHER } from "../../wisconsin/files.ts";
import { averageShare, averageYears, GRADES_3_TO_8, HIGH_SCHOOL, MIN_TESTS } from "./scores.ts";

/** Spring of the school year. New passing scores began in 2024, so earlier results can't be compared. */
const YEAR = 2026;
/** Half of the high schools test fewer than about 80 students a year, so the high school figure averages these. */
const HIGH_SCHOOL_YEARS = [2024, 2025, 2026];

/** Students who took each test and how many met the standard, which is the top two of four levels. */
async function results(ctx: PluginContext, test: "Forward" | "ACT", spring: number) {
  const act = test === "ACT";
  const byLevel = await counts(ctx, act ? "act_statewide_certified" : "forward_certified", spring, {
    parts: act ? undefined : ["_ELA_RDG_WRT", "_MTH_SCN_SOC"],
    columns: ["TEST_SUBJECT", ...(act ? ["'11' AS GRADE_LEVEL"] : ["GRADE_LEVEL"]), "TEST_RESULT_CODE", "STUDENT_COUNT"],
    where: `GROUP_BY = 'All Students' AND TEST_GROUP = '${test}' AND TEST_SUBJECT IN ('ELA', 'Mathematics') AND TEST_RESULT_CODE IN ('1', '2', '3', '4')`,
    key: "TEST_SUBJECT || ' ' || GRADE_LEVEL || ' ' || TEST_RESULT_CODE",
    n: "STUDENT_COUNT",
  });
  return new Map([...byLevel].map(([district, levels]) => {
    const totals = new Map<string, number>();
    const add = (key: string, n: number) => totals.set(key, (totals.get(key) ?? 0) + n);
    for (const [key, n] of levels) {
      const name = key.slice(0, -2);
      add(`${name} tested`, n);
      if (/[34]$/.test(key)) add(`${name} met`, n);
    }
    return [district, totals] as const;
  }));
}

async function collect(ctx: PluginContext): Promise<Observation[]> {
  const idOf = await districtIds(ctx);
  const byId = <T>(found: Map<string, T>) => new Map([...found].flatMap(([number, v]) => {
    const id = idOf(number);
    return id ? [[id, v] as const] : [];
  }));
  const lower = byId(await results(ctx, "Forward", YEAR));
  const act: Awaited<ReturnType<typeof results>>[] = [];
  for (const year of HIGH_SCHOOL_YEARS) act.push(byId(await results(ctx, "ACT", year)));
  return [{ id: STATE, high: STATE }, ...await highSchools(ctx)].flatMap(({ id, high }) => [
    { geoId: id, signal: "pct_grade_level", period: String(YEAR), value: averageShare(lower.get(id), GRADES_3_TO_8, MIN_TESTS), moe: null },
    {
      geoId: id, signal: "pct_high_school_proficient", period: String(YEAR), moe: null,
      value: averageYears(act.map((year) => averageShare(year.get(high), HIGH_SCHOOL, HIGH_SCHOOL.length))),
    },
  ]);
}

export default {
  id: "wi-test-scores",
  name: "Forward Exam and ACT results by district",
  publisher: PUBLISHER,
  url: PAGE,
  license: LICENSE,
  notice: NOTICE,
  cadence: "yearly",
  states: ["55"],
  geoLevel: "district",
  signals: [
    {
      id: "pct_grade_level",
      label: "Grades 3-8 at grade level",
      description: `Share of tested students who met Wisconsin's standard or better in reading and math, averaged over grades 3 to 8. ${NO_ONLINE} Scores closely follow family income, so this shows which districts score well, not which ones teach best. Independent charter schools and private schools aren't included, even when the state pays the tuition.`,
      unit: "share",
    },
    {
      id: "pct_high_school_proficient",
      label: "High schoolers proficient",
      description: `Share of tested 11th graders who met Wisconsin's standard or better in reading and math on the ACT, which schools give to every 11th grader. It's the average of 2024, 2025 and 2026, because a few students can move a small district's figure a lot in one year. Where a town's older students go to a separate high school district, this is that district's result. ${NO_ONLINE} Scores closely follow family income.`,
      unit: "share",
    },
  ],
  collect,
} satisfies SourcePlugin;
