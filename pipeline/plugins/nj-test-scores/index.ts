/** New Jersey's state tests by school district: grades 3-8 and 9th grade English. See docs/data-sources.md. */
import { STATE, type Observation } from "../../../shared/types.ts";
import { download, downloadJson } from "../../core/download.ts";
import type { PluginContext, SourcePlugin } from "../../core/plugin.ts";
import { GRADES_3_TO_8, gradesThreeToEight, HIGH_SCHOOL, highSchool, readResults, type Results } from "./scores.ts";

const PAGE = "https://www.nj.gov/education/assessment/results/reports/2526/index.shtml";
const FILES = "https://www.nj.gov/education/assessment/results/reports/2526/njsla";
/** Spring of the school year. New tests began in 2026, so earlier results can't be compared. */
const YEAR = "2026";

// The federal school directory lists each district's state number beside its Census GEOID.
const DIRECTORY = "https://educationdata.urban.org/api/v1/school-districts/ccd/directory/2023/?fips=34&per_page=2000";
/** Districts that have merged since the directory was made, by Census GEOID, with their new state number. */
const MERGED: Record<string, string> = {
  3499501: "251456", // Henry Hudson Regional: Highlands and Atlantic Highlands
  3406150: "111466", // Greenwich Stow Creek Regional
  3415840: "111466",
};

async function collect(ctx: PluginContext): Promise<Observation[]> {
  const directory = (await downloadJson(DIRECTORY, `${ctx.rawDir}/directory_2023.json`, { force: ctx.force })) as { count: number; results: { leaid: string; state_leaid: string }[] };
  if (directory.results.length !== directory.count) throw new Error("the district directory is cut short");
  const numbers = new Map(directory.results.map((r) => [r.leaid, r.state_leaid.replace(/^NJ-/, "")]));
  const numberOf = (id: string): string => {
    const number = MERGED[id] ?? numbers.get(id);
    if (!number) throw new Error(`no New Jersey district number for ${id}`);
    return number;
  };
  const results = async (test: string): Promise<Results> => {
    const path = await download(`${FILES}/${test}_NJSLA_DATA_2025_26.xlsx`, `${ctx.rawDir}/${test}.xlsx`, ctx.force);
    return readResults(await ctx.readSheet(path, { lastColumn: "Q" }));
  };
  const lower: Results[] = [];
  for (const test of GRADES_3_TO_8) lower.push(await results(test));
  const ninth = await results(HIGH_SCHOOL);

  const districts = await ctx.query<{ id: string; high_id: string | null; high_from: number | null }>("SELECT id, high_id, high_from FROM districts ORDER BY id");
  return [...districts, { id: STATE, high_id: null, high_from: null }].flatMap(({ id, high_id, high_from }) => {
    const own = id === STATE ? STATE : numberOf(id);
    const later = high_id ? numberOf(high_id) : undefined;
    return [
      { geoId: id, signal: "pct_grade_level", period: YEAR, value: gradesThreeToEight(lower, own, later, high_from ?? 0), moe: null },
      { geoId: id, signal: "pct_high_school_proficient", period: YEAR, value: highSchool(ninth, own, later), moe: null },
    ];
  });
}

export default {
  id: "nj-test-scores",
  name: "New Jersey Student Learning Assessments",
  publisher: "New Jersey Department of Education",
  url: PAGE,
  license: "Free to view, copy or distribute (nj.gov legal statement); district IDs from NCES through the Urban Institute Education Data Portal (ODC-By)",
  notice: "District IDs matched with the Urban Institute's Education Data Portal.",
  cadence: "yearly",
  states: ["34"],
  geoLevel: "district",
  signals: [
    {
      id: "pct_grade_level",
      label: "Grades 3-8 at grade level",
      description: "Share of students who met or exceeded expectations on New Jersey's reading and math tests, averaged over grades 3 to 8. Grade 8 math is left out, because strong students take the algebra test instead. Where another district takes over after 5th or 6th grade, its results are used from there. Scores closely follow family income, so this shows which districts score well, not which ones teach best. Charter schools aren't included in a district's figure.",
      unit: "share",
    },
    {
      id: "pct_high_school_proficient",
      label: "9th graders proficient in English",
      description: "Share of 9th graders who met or exceeded expectations on New Jersey's English test. Where a town's older students go to a regional high school or are sent to a neighboring district, this is that district's result, even though some of them choose other schools. It covers English only, because the state hides 11th grade results for many of its highest-scoring districts. A few towns split their students between two high schools, and those have no figure. Scores closely follow family income.",
      unit: "share",
    },
  ],
  collect,
} satisfies SourcePlugin;
