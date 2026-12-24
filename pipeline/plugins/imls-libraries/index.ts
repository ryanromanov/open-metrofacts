/** Public libraries near each district's homes. See docs/data-sources.md. */
import type { Observation } from "../../../shared/types.ts";
import { lit } from "../../core/db.ts";
import { download, unzip } from "../../core/download.ts";
import { amountNearby, type Amount } from "../../core/geography.ts";
import type { PluginContext, SourcePlugin } from "../../core/plugin.ts";

const MILES = 5;
const YEAR = "2024";
const ZIP = "https://www.imls.gov/sites/default/files/2026-06/pls_fy2024_csv.zip";

async function collect({ rawDir, force, query, homes }: PluginContext): Promise<Observation[]> {
  const csv = await unzip(await download(ZIP, `${rawDir}/${YEAR}.zip`, force), "CSV/pls_fy24_outlet_pud24i.csv", `${rawDir}/${YEAR}.csv`, force);
  // CE is a central library and BR a branch; the rest are bookmobiles and mail-only. Status 23 is temporarily closed.
  const libraries = await query<Amount>(`
    SELECT LATITUDE::DOUBLE AS lat, LONGITUD::DOUBLE AS lon, 1 AS value FROM read_csv(${lit(csv)}, all_varchar = true, encoding = 'CP1252')
    WHERE C_OUT_TY IN ('CE', 'BR') AND STATSTRU <> '23' AND abs(coalesce(TRY_CAST(LATITUDE AS DOUBLE), 0)) > 1 ORDER BY 1, 2`);
  if (libraries.length < 15_000) throw new Error(`only ${libraries.length} libraries in the country: has the file changed?`);
  return [...amountNearby(libraries, await homes(), MILES)].map(([geoId, value]) => ({ geoId, signal: "libraries_nearby", period: YEAR, value, moe: null }));
}

export default {
  id: "imls-libraries",
  name: "Public Libraries Survey",
  publisher: "Institute of Museum and Library Services",
  url: "https://www.imls.gov/research-evaluation/surveys/public-libraries-survey-pls",
  license: "Released for public use by a federal agency",
  cadence: "yearly",
  geoLevel: "district",
  signals: [{
    id: "libraries_nearby",
    label: `Libraries within ${MILES} miles`,
    description: `Public library buildings within ${MILES} miles of the average home in the district, in a straight line, in ${YEAR}. Bookmobiles aren't counted. Crowded areas have more libraries, so a low number can just mean the district is rural.`,
    unit: "rate",
    average: "mean",
  }],
  collect,
} satisfies SourcePlugin;
