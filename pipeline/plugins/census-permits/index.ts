/** Homes authorized by building permits, by municipality and year. See docs/data-sources.md. */
import { readFile } from "node:fs/promises";
import type { Observation } from "../../../shared/types.ts";
import { download } from "../../core/download.ts";
import type { PluginContext, SourcePlugin } from "../../core/plugin.ts";
import { parsePermits } from "./permits.ts";

async function collect({ state, options, rawDir, force }: PluginContext): Promise<Observation[]> {
  const { region, years } = options as { region: { folder: string; prefix: string }; years: [number, number] };
  const out: Observation[] = [];
  for (let year = years[0]; year <= years[1]; year++) {
    const file = `${region.prefix}${year}a.txt`;
    const url = `https://www2.census.gov/econ/bps/Place/${encodeURIComponent(region.folder)}/${file}`;
    out.push(...parsePermits(await readFile(await download(url, `${rawDir}/${file}`, force), "utf8"), state.fips, String(year)));
  }
  return out;
}

const hidden = { description: "", hidden: true, sumYears: 5 } as const;

export default {
  id: "census-permits",
  name: "Building Permits Survey",
  publisher: "U.S. Census Bureau",
  url: "https://www.census.gov/construction/bps/",
  license: "Public domain",
  cadence: "yearly",
  // Many Ohio counties report all their townships as one total, so most districts there would have no figure.
  states: ["42"],
  geoLevel: "municipality",
  signals: [
    { id: "permitted_homes", label: "Homes permitted", unit: "count", ...hidden },
    { id: "permitted_value", label: "Value of homes permitted", unit: "usd", ...hidden },
    { id: "permitted_houses", label: "Single-family homes permitted", unit: "count", ...hidden },
    { id: "permitted_houses_value", label: "Value of single-family homes permitted", unit: "usd", ...hidden },
  ],
  derived: [
    {
      id: "new_homes_rate",
      label: "New homes permitted per 1,000",
      description: "Homes given building permits over the latest five years, for every 1,000 homes already there. Includes apartments. Not every permitted home gets built.",
      unit: "rate",
      change: "points",
      numerator: "permitted_homes",
      denominator: "housing_units",
      scale: 1000,
    },
    {
      id: "new_house_cost",
      label: "Cost to build a new house",
      description: "Average construction cost on permits for single-family homes over five years. Leaves out land, so sale prices are higher. Empty when fewer than 10 were permitted.",
      unit: "usd",
      average: "mean",
      change: "percent",
      numerator: "permitted_houses_value",
      denominator: "permitted_houses",
      minDenominator: 10,
    },
    {
      id: "permitted_value_per_home", label: "Permit value per existing home", description: "", unit: "usd", hidden: true,
      numerator: "permitted_value", denominator: "housing_units",
    },
    {
      id: "new_home_investment",
      label: "New home investment",
      description: "Construction cost of homes permitted over five years, compared with the value of all the homes already there. It's high when a place is adding many homes, costly homes, or both.",
      unit: "share",
      change: "points",
      numerator: "permitted_value_per_home",
      denominator: "median_home_value",
    },
  ],
  collect,
} satisfies SourcePlugin;
