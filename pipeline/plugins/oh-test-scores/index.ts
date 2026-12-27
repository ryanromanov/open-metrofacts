/** Ohio's state tests by school district: grades 3-8 and high school. See docs/data-sources.md. */
import { STATE, type Observation } from "../../../shared/types.ts";
import type { PluginContext, SourcePlugin } from "../../core/plugin.ts";
import { districtIds, LICENSE, NOTICE, PAGE, PUBLISHER, saved, UNDER_REVIEW } from "../../ohio/files.ts";
import { averageProficient, GRADES_3_TO_8, HIGH_SCHOOL } from "./scores.ts";

/** Spring of each school year, and the sheet its results are on. */
const YEARS: Record<string, string> = {
  2018: "Performance_Indicators",
  2019: "Performance_Indicators",
  2023: "Report_Only_Indicators",
  2024: "Report_Only_Indicators",
  2025: "Report_Only_Indicators",
  2026: "Report_Only_Indicators",
};
const TESTS = { pct_grade_level: GRADES_3_TO_8, pct_high_school_proficient: HIGH_SCHOOL };

async function collect({ rawDir, force, readSheet }: PluginContext): Promise<Observation[]> {
  const geoIdOf = await districtIds({ rawDir, force });
  const out: Observation[] = [];
  for (const [period, sheet] of Object.entries(YEARS)) {
    const year = Number(period);
    const path = saved(`${rawDir}/${year}.xlsx`, "District Achievement Ratings", year);
    const rows = await readSheet(path, { sheet, lastColumn: "CZ" });
    for (const [signal, tests] of Object.entries(TESTS)) {
      for (const [number, share] of averageProficient(rows, tests, year)) {
        const geoId = number === STATE ? STATE : geoIdOf(number);
        if (!geoId) continue;
        out.push({ geoId, signal, period, ...share });
      }
    }
  }
  return out;
}

export default {
  id: "oh-test-scores",
  name: "Ohio School Report Cards, district achievement",
  publisher: PUBLISHER,
  url: PAGE,
  license: LICENSE,
  notice: NOTICE,
  cadence: "yearly",
  states: ["39"],
  geoLevel: "district",
  signals: [
    {
      id: "pct_grade_level",
      label: "Grades 3-8 at grade level",
      description: `Share of students who scored proficient or better on Ohio's reading and math tests, averaged over grades 3 to 8. Grade 8 math is left out, because strong students take the algebra test instead. Scores closely follow family income, so this shows which districts score well, not which ones teach best. Charter schools aren't included in a district's figure. ${UNDER_REVIEW}`,
      unit: "share",
      change: "points",
    },
    {
      id: "pct_high_school_proficient",
      label: "High schoolers proficient",
      description: `Share of students who scored proficient or better on Ohio's high school tests in Algebra I and English II, averaged. Some students take the algebra test in middle school. Scores closely follow family income. Charter schools aren't included in a district's figure. ${UNDER_REVIEW}`,
      unit: "share",
    },
  ],
  collect,
} satisfies SourcePlugin;
