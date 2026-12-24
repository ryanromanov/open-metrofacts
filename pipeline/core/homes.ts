/**
 * Where people live, block by block: used to average nearby amounts over a district and to split zip codes between districts.
 * From LODES, which counts private-sector workers by the Census block they live in. See docs/data-sources.md.
 */
import type { DuckDBConnection } from "@duckdb/node-api";
import { lit, rows } from "./db.ts";
import { download } from "./download.ts";
import type { Overlap } from "./geography.ts";

const FILES = "https://lehd.ces.census.gov/data/lodes/LODES8";
/** Averaged, because an employer changing how it reports can move one year. */
export const HOME_YEARS = [2022, 2023, 2024];

export interface Home {
  /** The school district's Census ID. */
  group: string;
  metro: string;
  zip: string;
  lat: number;
  lon: number;
  /** Workers living there. */
  value: number;
}

/** Every block in one state where private-sector workers live. */
export async function loadHomes(db: DuckDBConnection, opts: { abbr: string; rawDir: string; force: boolean; years?: number[] }): Promise<Home[]> {
  const { rawDir, force, years = HOME_YEARS } = opts;
  const st = opts.abbr.toLowerCase();
  const get = (file: string) => download(`${FILES}/${st}/${file}`, `${rawDir}/${file.split("/").at(-1)}`, force);
  const files: string[] = [];
  for (const y of years) files.push(await get(`rac/${st}_rac_S000_JT02_${y}.csv.gz`));
  const blocks = await get(`${st}_xwalk.csv.gz`);
  return rows<Home>(db, `
    SELECT x.stschool AS "group", x.cbsa AS metro, x.zcta AS zip, x.blklatdd::DOUBLE AS lat, x.blklondd::DOUBLE AS lon, h.workers AS value
    FROM (SELECT h_geocode AS block, sum(C000::DOUBLE) / ${years.length} AS workers
          FROM read_csv([${files.map(lit).join(", ")}], all_varchar = true, union_by_name = true) GROUP BY 1) h
    JOIN read_csv(${lit(blocks)}, all_varchar = true) x ON x.tabblk2020 = h.block ORDER BY h.block`);
}

/** The average spot where each district's people live. A map's middle would mislead: much of a district can be empty. */
export function homeCenters(homes: Pick<Home, "group" | "lat" | "lon" | "value">[]): Map<string, { lat: number; lon: number }> {
  const sums = new Map<string, { lat: number; lon: number; people: number }>();
  for (const h of homes) {
    const s = sums.get(h.group) ?? { lat: 0, lon: 0, people: 0 };
    sums.set(h.group, { lat: s.lat + h.lat * h.value, lon: s.lon + h.lon * h.value, people: s.people + h.value });
  }
  const round = (v: number) => Math.round(v * 1e4) / 1e4;
  return new Map([...sums].filter(([, s]) => s.people > 0).map(([id, s]) => [id, { lat: round(s.lat / s.people), lon: round(s.lon / s.people) }]));
}

/** How each zip code splits between districts, by where people live. Area would mislead: much of a zip can be empty. */
export function zipOverlaps(homes: Pick<Home, "group" | "zip" | "value">[]): Overlap[] {
  const total = (of: (h: Pick<Home, "group" | "zip" | "value">) => string) => {
    const sums = new Map<string, number>();
    for (const h of homes) sums.set(of(h), (sums.get(of(h)) ?? 0) + h.value);
    return sums;
  };
  const byZip = total((h) => h.zip);
  const byDistrict = total((h) => h.group);
  return [...total((h) => `${h.zip}|${h.group}`)].map(([key, people]) => {
    const [geoId, district] = key.split("|") as [string, string];
    return { geoId, district, ofPlace: people / byZip.get(geoId)!, ofDistrict: people / byDistrict.get(district)! };
  });
}
