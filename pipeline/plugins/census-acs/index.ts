/**
 * American Community Survey 5-year estimates by unified school district, from the
 * Census Data API (needs CENSUS_API_KEY). See docs/data-sources.md.
 */
import { existsSync } from "node:fs";
import { STATE, type Observation } from "../../../shared/types.ts";
import { downloadJson } from "../../core/download.ts";
import type { PluginContext, SourcePlugin } from "../../core/plugin.ts";
import { monthlyCost, parseTable, per, ratio, sum, type Estimate, type Table } from "./estimates.ts";

const COMPUTE: Record<string, (cell: (column: string) => Estimate) => Estimate> = {
  housing_units: (c) => c("B25001_001"),
  population: (c) => c("B01003_001"),
  median_household_income: (c) => c("B19013_001"),
  median_home_value: (c) => c("B25077_001"),
  // 022-025: bachelor's, master's, professional and doctorate.
  pct_bachelors_plus: (c) => ratio(sum(["022", "023", "024", "025"].map((n) => c(`B15003_${n}`))), c("B15003_001")),
  // 003-005: under 3, 3 and 4, and 5 years.
  pct_under_6: (c) => ratio(sum(["003", "004", "005"].map((n) => c(`B09001_${n}`))), c("B01003_001")),
};

const COLUMNS = [
  "B01003_001", "B09001_003", "B09001_004", "B09001_005", "B15003_001", "B15003_022", "B15003_023",
  "B15003_024", "B15003_025", "B19013_001", "B25001_001", "B25077_001",
];

// Homes by decade built. Columns mean different decades in surveys before 2021, so only the latest is read.
const BUILT_2020S = "B25034_002";
const BUILT_2010S = "B25034_003";
const BUILT_EARLIER = ["004", "005", "006", "007", "008", "009", "010", "011"].map((n) => `B25034_${n}`);

// Homes someone lives in, and how many of those are lived in by their owner.
const OCCUPIED = "B25003_001";
const OWNED = "B25003_002";

const HOME_VALUE = "B25077_001";
// Median yearly real estate taxes on owner-occupied homes: school, town and county together.
const PROPERTY_TAX = "B25103_001";

// Freddie Mac's weekly average for a 30-year fixed loan on 2026-12-17. It shifts every district's cost about equally.
const MORTGAGE = { rate: 0.0715, years: 30 };

async function collect({ state, options, rawDir, force }: PluginContext): Promise<Observation[]> {
  const key = process.env.CENSUS_API_KEY;
  const load = async (year: number, name: string, geography: string, columns = COLUMNS): Promise<Table> => {
    const dest = `${rawDir}/${year}/${name}_${state.fips}.json`;
    if (!key && (force || !existsSync(dest))) {
      throw new Error("census-acs needs CENSUS_API_KEY in the environment (free: https://api.census.gov/data/key_signup.html)");
    }
    const vars = columns.flatMap((c) => [`${c}E`, `${c}M`]).join(",");
    const url = `https://api.census.gov/data/${year}/acs/acs5?get=${vars}&${geography}`;
    return parseTable(await downloadJson(url, dest, { force, secrets: { key: key ?? "" } }), columns);
  };

  const latest = Math.max(...(options.vintages as number[]));
  const out: Observation[] = [];
  for (const year of options.vintages as number[]) {
    const districts = await load(year, "districts", `for=school%20district%20(unified):*&in=state:${state.fips}`);
    const statewide = await load(year, "state", `for=state:${state.fips}`);
    for (const [geo, row] of [...districts, ...statewide]) {
      const geoId = geo === state.fips ? STATE : geo;
      for (const [signal, compute] of Object.entries(COMPUTE)) {
        out.push({ geoId, signal, period: String(year), ...compute((column) => row[column]!) });
      }
    }
    const tenure = [
      ...await load(year, "owners_districts", `for=school%20district%20(unified):*&in=state:${state.fips}`, [OCCUPIED, OWNED]),
      ...await load(year, "owners_state", `for=state:${state.fips}`, [OCCUPIED, OWNED]),
    ];
    for (const [geo, row] of tenure) {
      out.push({ geoId: geo === state.fips ? STATE : geo, signal: "homeownership", period: String(year), ...ratio(row[OWNED]!, row[OCCUPIED]!) });
    }
    const taxes = [
      ...await load(year, "taxes_districts", `for=school%20district%20(unified):*&in=state:${state.fips}`, [PROPERTY_TAX]),
      ...await load(year, "taxes_state", `for=state:${state.fips}`, [PROPERTY_TAX]),
    ];
    for (const [geo, row] of taxes) {
      const geoId = geo === state.fips ? STATE : geo;
      const tax = row[PROPERTY_TAX]!;
      out.push({ geoId, signal: "property_tax_bill", period: String(year), ...tax });
      if (year !== latest) continue;
      const price = (districts.get(geo) ?? statewide.get(geo))?.[HOME_VALUE] ?? { value: null, moe: null };
      out.push({ geoId, signal: "monthly_cost", period: String(year), ...monthlyCost(price, tax, MORTGAGE.rate, MORTGAGE.years) });
    }
  }

  if (latest < 2021 || latest > 2029) throw new Error("check which decades the B25034 columns cover before using this survey year");
  const built = [BUILT_2020S, BUILT_2010S, ...BUILT_EARLIER];
  const homes = [
    ...await load(latest, "decades_districts", `for=school%20district%20(unified):*&in=state:${state.fips}`, built),
    ...await load(latest, "decades_state", `for=state:${state.fips}`, built),
  ];
  for (const [geo, row] of homes) {
    const geoId = geo === state.fips ? STATE : geo;
    const before2010 = BUILT_EARLIER.map((c) => row[c]!);
    out.push({ geoId, signal: "homes_added_2010s", period: String(latest), ...per(row[BUILT_2010S]!, sum(before2010)) });
    out.push({ geoId, signal: "homes_added_2020s", period: String(latest), ...per(row[BUILT_2020S]!, sum([row[BUILT_2010S]!, ...before2010])) });
  }
  return out;
}

export default {
  id: "census-acs",
  name: "American Community Survey, 5-year estimates",
  publisher: "U.S. Census Bureau",
  url: "https://www.census.gov/programs-surveys/acs",
  license: "Public domain",
  notice: "This product uses the Census Bureau Data API but is not endorsed or certified by the Census Bureau.",
  noticeOnMap: true,
  cadence: "yearly",
  geoLevel: "district",
  signals: [
    {
      id: "median_household_income",
      label: "Household income",
      description: "Median household income. Rising faster than the state suggests higher earners are moving in.",
      unit: "usd",
      average: "median",
      change: "percent",
    },
    {
      id: "pct_bachelors_plus",
      label: "College graduates",
      description: "Share of adults 25 and over with a bachelor's degree or higher.",
      unit: "share",
      change: "points",
    },
    {
      id: "pct_under_6",
      label: "Children under 6",
      description: "Share of residents under 6. Growth can mean young families are arriving.",
      unit: "share",
      change: "points",
    },
    {
      id: "median_home_value",
      label: "Home value",
      description: "Median value of owner-occupied homes, as estimated by their owners. Not a listing price.",
      unit: "usd",
      average: "median",
      change: "percent",
    },
    {
      id: "property_tax_bill",
      label: "Property tax bill",
      description: "What the middle homeowner reports paying per year in real estate taxes: school, town and county together. Bills above $10,000 are only counted as \"over $10,000\". It comes from a survey of current owners, so a new buyer's bill can be higher or lower. Local wage taxes aren't included.",
      unit: "usd",
      average: "median",
      change: "percent",
    },
    {
      id: "monthly_cost",
      label: "Estimated monthly cost",
      description: `The mortgage payment on a home of the district's median value, plus a twelfth of its median property tax bill. It assumes the full price is borrowed for ${MORTGAGE.years} years at ${(MORTGAGE.rate * 100).toFixed(2)}%, the national average in mid-December 2026. Insurance, utilities and local wage taxes aren't included. Use it to compare districts, not to set a budget.`,
      unit: "usd",
    },
    {
      id: "homeownership",
      label: "Homes lived in by their owner",
      description: "Share of occupied homes where the owner lives, instead of a renter.",
      unit: "share",
      change: "points",
    },
    {
      id: "housing_units",
      label: "Homes",
      description: "",
      unit: "count",
      hidden: true,
    },
    {
      id: "homes_added_2010s",
      label: "Homes added in the 2010s",
      description: "Homes built from 2010 to 2019, compared with the number already standing. 5% means 5 new homes for every 100 older ones.",
      unit: "share",
    },
    {
      id: "homes_added_2020s",
      label: "Homes added since 2020",
      description: "Homes built in 2020 or later, compared with the number already standing. It comes from a survey taken from 2020 to 2024, so the newest homes are undercounted, and figures for small districts are rough. Use it as a hint, not a ranking.",
      unit: "share",
    },
    {
      id: "population",
      label: "Population",
      description: "Residents living in the district.",
      unit: "count",
      change: "percent",
    },
  ],
  collect,
} satisfies SourcePlugin;
