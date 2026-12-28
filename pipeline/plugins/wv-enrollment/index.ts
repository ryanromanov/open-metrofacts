/** Public school enrollment by county. See docs/data-sources.md. */
import type { Observation } from "../../../shared/types.ts";
import { download } from "../../core/download.ts";
import type { PluginContext, SourcePlugin } from "../../core/plugin.ts";
import { DATA, districtIds, ENROLLMENT, LICENSE, PUBLISHER } from "../../west-virginia/files.ts";
import { countyTotals, schoolTotals } from "./enrollment.ts";

/** Counts are taken each October, so a year here means the school year that starts that fall. */
async function collect(ctx: PluginContext): Promise<Observation[]> {
  const idOf = await districtIds(ctx);
  const older = await download(`${DATA}/SchoolComposition_HistoricalReport_2020.xlsx`, `${ctx.rawDir}/2010-2019.xlsx`, ctx.force);
  const newer = await download(ENROLLMENT, `${ctx.rawDir}/2026.xlsx`, ctx.force);
  const counts = {
    2016: schoolTotals(await ctx.readSheet(older, { sheet: "SY16-17", lastColumn: "AH" }), idOf),
    2026: countyTotals(await ctx.readSheet(newer, { sheet: "District Total Enrollment" }), idOf),
  };
  return Object.entries(counts).flatMap(([period, found]) => [...found].map(([geoId, value]) => ({ geoId, signal: "enrollment", period, value, moe: 0 })));
}

export default {
  id: "wv-enrollment",
  name: "Public school enrollment by county",
  publisher: PUBLISHER,
  url: "https://zoomwv.k12.wv.us/Dashboard/dashboard/28116",
  license: LICENSE,
  cadence: "yearly",
  states: ["54"],
  geoLevel: "district",
  signals: [{
    id: "enrollment",
    label: "Students enrolled",
    description: "Kindergarten to 12th grade students in the county's own schools each October. Students who live there but attend charter or private schools, or are taught at home, aren't counted, so a drop can mean families switched schools rather than moved away.",
    unit: "count",
    change: "percent",
  }],
  collect,
} satisfies SourcePlugin;
