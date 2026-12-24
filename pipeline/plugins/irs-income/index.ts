/** Income on tax returns by zip code, from the IRS. See docs/data-sources.md. */
import { STATE, type Observation } from "../../../shared/types.ts";
import { lit } from "../../core/db.ts";
import { download } from "../../core/download.ts";
import type { PluginContext, SourcePlugin } from "../../core/plugin.ts";

// 2020 and 2021 are poor years to compare with: relief payments brought in many extra returns.
const YEARS = [2013, 2023];

async function collect({ state, rawDir, force, query }: PluginContext): Promise<Observation[]> {
  const out: Observation[] = [];
  for (const year of YEARS) {
    const path = await download(`https://www.irs.gov/pub/irs-soi/${String(year).slice(2)}zpallnoagi.csv`, `${rawDir}/${year}.csv`, force);
    // Zip 00000 is the whole state. 99999 collects zips too small to list. Amounts are in thousands of dollars.
    const found = await query<{ zip: string; returns: number; income: number }>(`
      SELECT lpad(ZIPCODE, 5, '0') AS zip, N1::DOUBLE AS returns, A00100::DOUBLE * 1000 AS income
      FROM read_csv(${lit(path)}, all_varchar = true) WHERE STATE = ${lit(state.abbr)} ORDER BY 1`);
    if (!found.some((r) => r.zip === "00000")) throw new Error(`IRS ${year}: no statewide row`);
    for (const { zip, returns, income } of found) {
      if (zip === "99999") continue;
      const place = { geoId: zip === "00000" ? STATE : zip, period: String(year), moe: null };
      out.push({ ...place, signal: "tax_returns", value: returns }, { ...place, signal: "tax_return_income", value: income });
    }
  }
  return out;
}

export default {
  id: "irs-income",
  name: "Individual income tax statistics by zip code",
  publisher: "Internal Revenue Service, Statistics of Income",
  url: "https://www.irs.gov/statistics/soi-tax-stats-individual-income-tax-statistics-zip-code-data-soi",
  license: "Public domain",
  cadence: "yearly",
  geoLevel: "zip",
  signals: [
    { id: "tax_returns", label: "Tax returns", description: "", unit: "count", hidden: true },
    { id: "tax_return_income", label: "Income on tax returns", description: "", unit: "usd", hidden: true },
  ],
  derived: [{
    id: "income_per_return",
    label: "Income per tax return",
    description: "Total income reported to the IRS divided by the number of returns, matched from zip codes to districts by where people live. A few very high earners, or a year of big investment gains, can pull it up, so it runs higher than household income. Neighbors who share a zip code across a district line get the same figure.",
    unit: "usd",
    average: "mean",
    change: "percent",
    numerator: "tax_return_income",
    denominator: "tax_returns",
  }],
  collect,
} satisfies SourcePlugin;
