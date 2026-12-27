/** Ohio's state tests by school district: grades 3-8 and high school. See docs/data-sources.md. */
import { existsSync } from "node:fs";
import { STATE, type Observation } from "../../../shared/types.ts";
import { downloadJson } from "../../core/download.ts";
import type { PluginContext, SourcePlugin } from "../../core/plugin.ts";
import { averageProficient, GRADES_3_TO_8, HIGH_SCHOOL, irn } from "./scores.ts";

const PAGE = "https://reportcard.education.ohio.gov/download";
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

// The federal school directory lists each district's state number (IRN) beside its Census GEOID.
const DIRECTORY = "https://educationdata.urban.org/api/v1/school-districts/ccd/directory/2022/?fips=39&per_page=2000";

/** Newbury, which joined West Geauga in 2020, so it isn't on today's map. */
const CLOSED = new Set(["047217"]);

async function collect({ rawDir, force, readSheet }: PluginContext): Promise<Observation[]> {
  const directory = (await downloadJson(DIRECTORY, `${rawDir}/directory_2022.json`, { force })) as { count: number; results: { leaid: string; state_leaid: string }[] };
  if (directory.results.length !== directory.count) throw new Error("the district directory is cut short");
  const geoIds = new Map([[STATE, STATE], ...directory.results.map((r) => [irn(r.state_leaid), r.leaid] as const)]);
  const out: Observation[] = [];
  for (const [period, sheet] of Object.entries(YEARS)) {
    const year = Number(period);
    const path = `${rawDir}/${year}.xlsx`;
    // The page makes a new link for each visit, so these can't be fetched by address.
    if (!existsSync(path)) throw new Error(`open ${PAGE}, download "District Achievement Ratings" for ${year - 1}-${year}, and save it as ${path}`);
    const rows = await readSheet(path, { sheet, lastColumn: "CZ" });
    for (const [signal, tests] of Object.entries(TESTS)) {
      for (const [number, share] of averageProficient(rows, tests, year)) {
        if (CLOSED.has(number)) continue;
        const geoId = geoIds.get(number);
        if (!geoId) throw new Error(`no Census ID for Ohio district ${number}`);
        out.push({ geoId, signal, period, ...share });
      }
    }
  }
  return out;
}

export default {
  id: "oh-test-scores",
  name: "Ohio School Report Cards, district achievement",
  publisher: "Ohio Department of Education and Workforce",
  url: PAGE,
  license: "Not to be sold or otherwise distributed for profit; district IDs from NCES through the Urban Institute Education Data Portal (ODC-By)",
  notice: "District IDs matched with the Urban Institute's Education Data Portal.",
  cadence: "yearly",
  states: ["39"],
  geoLevel: "district",
  signals: [
    {
      id: "pct_grade_level",
      label: "Grades 3-8 at grade level",
      description: "Share of students who scored proficient or better on Ohio's reading and math tests, averaged over grades 3 to 8. Grade 8 math is left out, because strong students take the algebra test instead. Scores closely follow family income, so this shows which districts score well, not which ones teach best. Charter schools aren't included in a district's figure.",
      unit: "share",
      change: "points",
    },
    {
      id: "pct_high_school_proficient",
      label: "High schoolers proficient",
      description: "Share of students who scored proficient or better on Ohio's high school tests in Algebra I and English II, averaged. Some students take the algebra test in middle school. Scores closely follow family income. Charter schools aren't included in a district's figure.",
      unit: "share",
    },
  ],
  collect,
} satisfies SourcePlugin;
