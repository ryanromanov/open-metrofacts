/** Private-sector jobs near each district's homes, from the Census Bureau's LODES. See docs/data-sources.md. */
import { STATE, type Observation } from "../../../shared/types.ts";
import { amountNearby } from "../../core/geography.ts";
import type { PluginContext, SourcePlugin } from "../../core/plugin.ts";
import { jobsByPlace } from "./jobs.ts";

const MILES = 10;
/** Averages of three years, labeled by the last, because an employer changing its reporting address can move one year a lot. */
const PERIODS = [2014, 2024];
const threeYears = (last: number): number[] => [last - 2, last - 1, last];

async function collect(ctx: PluginContext): Promise<Observation[]> {
  const { nearby } = ctx.options as { nearby?: string[] };
  if (!nearby?.length) throw new Error(`config.json needs the states around ${ctx.state.abbr} for census-jobs`);
  const source = { ...ctx, states: nearby };
  // The same homes for every period, so the change is about jobs and not about people moving.
  const homes = await ctx.homes();
  const out: Observation[] = [];
  for (const year of PERIODS) {
    const near = amountNearby(await jobsByPlace(threeYears(year), source), [...homes, ...homes.map((h) => ({ ...h, group: STATE }))], MILES);
    for (const [geoId, value] of near) out.push({ geoId, signal: "jobs_nearby", period: String(year), value, moe: null });
  }
  return out;
}

export default {
  id: "census-jobs",
  name: "Jobs by workplace (LEHD Origin-Destination Employment Statistics)",
  publisher: "U.S. Census Bureau",
  url: "https://lehd.ces.census.gov/data/",
  license: "Released for public use by a federal agency",
  cadence: "yearly",
  geoLevel: "district",
  signals: [{
    id: "jobs_nearby",
    label: `Jobs within ${MILES} miles`,
    description: `Private-sector jobs within ${MILES} miles of the average worker's home in the district, in a straight line, including jobs in neighboring states, except Michigan, which hasn't published recent figures. Each figure averages three years, so 2024 means 2022 to 2024. Government jobs aren't counted, and some employers list everyone at one address. This isn't part of any score.`,
    unit: "count",
    average: "mean",
    change: "percent",
  }],
  collect,
} satisfies SourcePlugin;
