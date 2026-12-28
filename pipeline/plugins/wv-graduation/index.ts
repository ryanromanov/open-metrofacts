/** Four-year high school graduation rates by county. See docs/data-sources.md. */
import type { Observation } from "../../../shared/types.ts";
import { download } from "../../core/download.ts";
import type { PluginContext, SourcePlugin } from "../../core/plugin.ts";
import { DATA, districtIds, LICENSE, PUBLISHER } from "../../west-virginia/files.ts";
import { graduation } from "./graduation.ts";

/** The first and last give the same ten years as Pennsylvania. `cohort` is the column with the number of students. */
const YEARS = {
  2015: { file: "HistoricalCohorts_GradRates.xlsx", sheet: "2015 4-Year Cohort", cohort: 4 },
  2025: { file: "SY25_GraduationRates_Final.xlsx", sheet: "2025 Cohort 4-Year", cohort: 5 },
};

async function collect(ctx: PluginContext): Promise<Observation[]> {
  const idOf = await districtIds(ctx);
  const out: Observation[] = [];
  for (const [period, { file, sheet, cohort }] of Object.entries(YEARS)) {
    const path = await download(`${DATA}/${file}`, `${ctx.rawDir}/${period}.xlsx`, ctx.force);
    const rates = graduation(await ctx.readSheet(path, { sheet }), cohort, `West Virginia's ${period} graduation file`, idOf);
    for (const [geoId, value] of rates) out.push({ geoId, signal: "graduation_rate", period, value, moe: null });
  }
  return out;
}

export default {
  id: "wv-graduation",
  name: "Four-year graduation rates by county",
  publisher: PUBLISHER,
  url: "https://zoomwv.k12.wv.us/Dashboard/dashboard/28116",
  license: LICENSE,
  cadence: "yearly",
  states: ["54"],
  geoLevel: "district",
  signals: [{
    id: "graduation_rate",
    label: "Graduation rate",
    description: "Share of students who graduated within four years of starting ninth grade. Most counties are above 90%, so small differences say little.",
    unit: "share",
    change: "points",
  }],
  collect,
} satisfies SourcePlugin;
