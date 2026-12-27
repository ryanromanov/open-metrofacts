/** Pennsylvania's state tests by school district: PSSA (grades 3-8) and Keystone (high school). See docs/data-sources.md. */
import { STATE, type Observation } from "../../../shared/types.ts";
import { download } from "../../core/download.ts";
import type { PluginContext, SourcePlugin } from "../../core/plugin.ts";
import { districtIds, FILES_URL, LICENSE, NOTICE, required } from "../../pennsylvania/files.ts";
import { atGradeLevel, checkComplete, KEYSTONE, parseSheet, PSSA, type Exam, type Tested } from "./scores.ts";

interface Source {
  signal: string;
  exam: Exam;
  folder: string;
  /** Prefix for cached files. */
  cache: string;
  /** File names change from year to year. */
  files: Record<string, string>;
}

const SOURCES: Source[] = [
  {
    signal: "pct_grade_level",
    exam: PSSA,
    folder: "pssa-and-ayp-results",
    cache: "",
    // No tests were given in 2020.
    files: {
      2015: "2015%20pssa%20district%20data.xlsx",
      2016: "2016%20pssa%20district%20data.xlsx",
      2017: "2017%20pssa%20district%20data.xlsx",
      2018: "2018%20pssa%20district%20data.xlsx",
      2019: "2019%20pssa%20district%20data.xlsx",
      2021: "2021%20pssa%20district%20data.xlsx",
      2022: "2022%20pssa%20district%20data.xlsx",
      2023: "2023%20pssa%20district%20level%20data.xlsx",
      2024: "2024-pssa-district-data.xlsx",
      2025: "2025-pssa-district-level-data.xlsx",
    },
  },
  {
    signal: "pct_high_school_proficient",
    exam: KEYSTONE,
    folder: "keystones",
    cache: "keystone_",
    // 2016 and 2021-2024 are left out because their files are missing many students.
    files: {
      2015: "2015%20keystone%20district%20data.xlsx",
      2017: "2017%20keystone%20district%20data.xlsx",
      2018: "2018%20keystone%20district%20data.xlsx",
      2019: "2019%20keystone%20district%20data.xlsx",
      2025: "2025-keystone-exams-district-level-data.xlsx",
    },
  },
];

async function collect(ctx: PluginContext): Promise<Observation[]> {
  const geoIds = await districtIds(ctx);
  const out: Observation[] = [];
  for (const { signal, exam, folder, cache, files } of SOURCES) {
    for (const [period, file] of Object.entries(files)) {
      const path = await download(`${FILES_URL}/${folder}/${file}`, `${ctx.rawDir}/${cache}${period}.xlsx`, ctx.force);
      const everyone: Tested[] = [];
      for (const [aun, tested] of parseSheet(await ctx.readSheet(path), exam)) {
        out.push({ geoId: required(geoIds, aun), signal, period, ...atGradeLevel(tested, exam) });
        everyone.push(...tested);
      }
      checkComplete(everyone, exam, period);
      // All districts combined. The state's own average also counts charter schools, which aren't in these files.
      out.push({ geoId: STATE, signal, period, ...atGradeLevel(everyone, exam) });
    }
  }
  return out;
}

export default {
  id: "pa-test-scores",
  name: "PSSA and Keystone results by district",
  publisher: "Pennsylvania Department of Education",
  url: "https://www.pa.gov/agencies/education/data-and-reporting/assessment-reporting",
  license: LICENSE,
  notice: NOTICE,
  cadence: "yearly",
  states: ["42"],
  geoLevel: "district",
  signals: [
    {
      id: "pct_grade_level",
      label: "Grades 3-8 at grade level",
      description: "Share of state reading and math tests, grades 3 to 8, scored proficient or better. Scores closely follow family income, so this shows which districts score well, not which ones teach best. Charter schools aren't included.",
      unit: "share",
      change: "points",
    },
    {
      id: "pct_high_school_proficient",
      label: "High schoolers proficient",
      description: "Share of 11th graders' Keystone Exams in algebra, literature and biology scored proficient or better. Many students take these exams in earlier grades. No change over time is shown, because results dropped across the state after 2019 in a way that may reflect fewer retakes rather than less learning. Scores closely follow family income. Charter schools aren't included.",
      unit: "share",
    },
  ],
  collect,
} satisfies SourcePlugin;
