/** Wisconsin's report cards by district: growth and advanced classes. See docs/data-sources.md. */
import { STATE, type Observation } from "../../../shared/types.ts";
import { download } from "../../core/download.ts";
import type { PluginContext, SourcePlugin } from "../../core/plugin.ts";
import { districtIds, enrollmentShareOnline, highSchools, LATEST, LICENSE, NOTICE, PUBLISHER } from "../../wisconsin/files.ts";
import { readCards } from "./files.ts";

const FILE = "https://dpi.wi.gov/media/56551/download?inline";
/** These figures can't be split by school, so a district with this share of its students online has none. */
const MOSTLY_LOCAL = 0.1;

async function collect(ctx: PluginContext): Promise<Observation[]> {
  const idOf = await districtIds(ctx);
  const path = await download(FILE, `${ctx.rawDir}/${LATEST}.xlsx`, ctx.force);
  const online = await enrollmentShareOnline(ctx, LATEST);
  const cards = new Map([...readCards(await ctx.readSheet(path, { sheet: "Data", lastColumn: "EZ" }))]
    .filter(([number]) => (online.get(number) ?? 0) < MOSTLY_LOCAL)
    .map(([number, card]) => [number === STATE ? STATE : idOf(number), card]));
  const period = String(LATEST - 1);
  return [{ id: STATE, high: STATE }, ...await highSchools(ctx)].flatMap(({ id, high }) => [
    { geoId: id, signal: "student_growth", period, value: cards.get(id)?.growth ?? null, moe: null },
    { geoId: id, signal: "took_ap", period, value: cards.get(high)?.ap ?? null, moe: null },
    { geoId: id, signal: "took_college_credit", period, value: cards.get(high)?.credit ?? null, moe: null },
  ]);
}

const LEFT_OUT = "Districts where online schools have a tenth or more of the students have no figure, because those students can live anywhere in the state.";

export default {
  id: "wi-report-card",
  name: "District report cards",
  publisher: PUBLISHER,
  url: "https://apps6.dpi.wi.gov/reportcards/HistoricalReports",
  license: LICENSE,
  notice: NOTICE,
  cadence: "yearly",
  states: ["55"],
  geoLevel: "district",
  signals: [
    {
      id: "student_growth",
      label: "Student growth score",
      description: `Whether students progressed more or less than similar students elsewhere in the state, in reading and math. The scale runs from 0 to 100, and 66 is the state's average. It comes from the state's report cards, which combine more than one year. It's less tied to family income than test scores are, but not free of it. ${LEFT_OUT}`,
      unit: "rate",
      average: "mean",
    },
    {
      id: "took_ap",
      label: "Students who completed an AP or IB class",
      description: `Share of high school students who completed at least one Advanced Placement or International Baccalaureate class that year. It covers every grade from 9 to 12, so it looks lower than a figure for seniors alone. Some schools offer college-credit classes instead, so look at both. ${LEFT_OUT}`,
      unit: "share",
    },
    {
      id: "took_college_credit",
      label: "Students who completed a college-credit class",
      description: `Share of high school students who completed at least one class that also counts for college credit (dual enrollment) that year. It covers every grade from 9 to 12. Some schools offer AP instead, so look at both. ${LEFT_OUT}`,
      unit: "share",
    },
  ],
  collect,
} satisfies SourcePlugin;
