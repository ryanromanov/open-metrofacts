/** Supermarkets near each district's homes, from the USDA's list of stores that take SNAP. See docs/data-sources.md. */
import type { Observation } from "../../../shared/types.ts";
import { lit } from "../../core/db.ts";
import { download, unzip } from "../../core/download.ts";
import { amountNearby, type Amount } from "../../core/geography.ts";
import type { PluginContext, SourcePlugin } from "../../core/plugin.ts";

const MILES = 5;
const AS_OF = "2025";
const ZIP = "https://www.fna.usda.gov/sites/default/files/resource-files/snap-retailer-locator-data2005-2025.zip";
const FILE = "Historical SNAP Retailer Locator Data 2005-2025.csv";
/** Leaves out "Large Grocery Store", which is mostly small shops, and "Combination Grocery", which includes dollar stores. */
const TYPES = ["Supermarket", "Super Store"];

async function collect({ rawDir, force, query, homes }: PluginContext): Promise<Observation[]> {
  const csv = await unzip(await download(ZIP, `${rawDir}/stores.zip`, force), FILE, `${rawDir}/stores.csv`, force);
  // Open stores have no end date. A store that was listed again under a new number has the same spot and first word.
  const stores = await query<Amount>(`
    SELECT min(Latitude::DOUBLE) AS lat, min(Longitude::DOUBLE) AS lon, 1 AS value FROM read_csv(${lit(csv)}, all_varchar = true)
    WHERE "Store Type" IN (${TYPES.map(lit).join(", ")}) AND trim(coalesce("End Date", '')) = '' AND abs(coalesce(TRY_CAST(Latitude AS DOUBLE), 0)) > 1
    GROUP BY round(Latitude::DOUBLE, 3), round(Longitude::DOUBLE, 3), lower(split_part(trim("Store Name"), ' ', 1)) ORDER BY 1, 2`);
  if (stores.length < 20_000) throw new Error(`only ${stores.length} open supermarkets in the country: has the file changed?`);
  return [...amountNearby(stores, await homes(), MILES)].map(([geoId, value]) => ({ geoId, signal: "supermarkets_nearby", period: AS_OF, value, moe: null }));
}

export default {
  id: "usda-supermarkets",
  name: "SNAP retailer historical data",
  publisher: "U.S. Department of Agriculture, Food and Nutrition",
  url: "https://www.fna.usda.gov/snap/retailer-locator/data",
  license: "Released for public use by a federal agency",
  cadence: "yearly",
  geoLevel: "district",
  signals: [{
    id: "supermarkets_nearby",
    label: `Supermarkets within ${MILES} miles`,
    description: `Supermarkets and big stores with a full grocery section within ${MILES} miles of the average home in the district, in a straight line, at the end of ${AS_OF}. Only stores that accept SNAP food benefits are counted, which is nearly all of them. Crowded areas have more stores, so a low number can just mean the district is rural.`,
    unit: "rate",
    average: "mean",
  }],
  collect,
} satisfies SourcePlugin;
