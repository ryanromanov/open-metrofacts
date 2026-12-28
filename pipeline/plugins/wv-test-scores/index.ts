/** West Virginia's state tests by county: grades 3-8 and the SAT in 11th grade. See docs/data-sources.md. */
import type { Observation } from "../../../shared/types.ts";
import { download } from "../../core/download.ts";
import type { PluginContext, SourcePlugin } from "../../core/plugin.ts";
import { DATA, districtIds, DOCUMENTS, LICENSE, PAGE, PUBLISHER } from "../../west-virginia/files.ts";
import { averageProficient, averageYears, GRADES_3_TO_8, HIGH_SCHOOL } from "./scores.ts";

const HISTORY = `${DATA}/Historical_AssessmentResults_SY15-to-SY21.xlsx`;

/** Spring of each school year. Today's tests began in 2018. */
const YEARS: Record<string, { url: string; file: string; sheet: string }> = {
  2018: { url: HISTORY, file: "2015-2021", sheet: "SY18 School & District" },
  2019: { url: HISTORY, file: "2015-2021", sheet: "SY19 School & District" },
  2023: { url: `${DATA}/SY23_AssessmentProficiency_Public_v1.xlsx`, file: "2023", sheet: "SY23 Schl & Dist Prof by Grade" },
  2024: { url: `${DOCUMENTS}/documents/SY24_AssessmentProficiency_Public_Final.xlsx`, file: "2024", sheet: "SY24 Schl & Dist Prof by Grade" },
  2025: { url: `${DATA}/SY25_AssessmentResults_Public_All_Final.xlsx`, file: "2025", sheet: "SY25 Schl & Dist Prof by Grade" },
  2026: { url: `${DOCUMENTS}/SY26_AssessmentResults_Public_Final.xlsx`, file: "2026", sheet: "SY26 Schl & Dist Prof by Grade" },
};
/** One grade in a small county can be a few dozen students, so the high school figure averages these years. */
const HIGH_SCHOOL_YEARS = [2024, 2025, 2026];

async function collect(ctx: PluginContext): Promise<Observation[]> {
  const idOf = await districtIds(ctx);
  const out: Observation[] = [];
  const highSchool: Map<string, number | null>[] = [];
  for (const [period, { url, file, sheet }] of Object.entries(YEARS)) {
    const path = await download(url, `${ctx.rawDir}/${file}.xlsx`, ctx.force);
    const rows = await ctx.readSheet(path, { sheet, lastColumn: "DZ" });
    const year = Number(period);
    for (const [geoId, value] of averageProficient(rows, GRADES_3_TO_8, year, idOf)) out.push({ geoId, signal: "pct_grade_level", period, value, moe: null });
    if (HIGH_SCHOOL_YEARS.includes(year)) highSchool.push(averageProficient(rows, HIGH_SCHOOL, year, idOf));
  }
  const period = String(HIGH_SCHOOL_YEARS.at(-1));
  for (const [geoId, value] of averageYears(highSchool)) out.push({ geoId, signal: "pct_high_school_proficient", period, value, moe: null });
  return out;
}

export default {
  id: "wv-test-scores",
  name: "Statewide assessment results by county",
  publisher: PUBLISHER,
  url: PAGE,
  license: LICENSE,
  cadence: "yearly",
  states: ["54"],
  geoLevel: "district",
  signals: [
    {
      id: "pct_grade_level",
      label: "Grades 3-8 at grade level",
      description: "Share of students who scored proficient or better on West Virginia's reading and math tests, averaged over grades 3 to 8. It's an average for the whole county, and schools within one can differ a lot. Scores closely follow family income, so this shows which counties score well, not which ones teach best. Charter schools aren't included in a county's figure.",
      unit: "share",
      change: "points",
    },
    {
      id: "pct_high_school_proficient",
      label: "High schoolers proficient",
      description: "Share of 11th graders who met the state's standard in reading and math on the SAT, which schools give to every 11th grader. It's the average of 2024, 2025 and 2026, because a few students can move a small county's figure a lot in one year. Pennsylvania's and Ohio's figures cover a single year. Scores closely follow family income. Charter schools aren't included in a county's figure.",
      unit: "share",
    },
  ],
  collect,
} satisfies SourcePlugin;
