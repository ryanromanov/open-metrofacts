/** Districts are the unit everything is scored by. Boundaries: Census TIGER/Line. */
import type { DuckDBConnection } from "@duckdb/node-api";
import type { GeoLevel, MapPoint } from "../../shared/types.ts";
import { lit, rows } from "./db.ts";
import { download } from "./download.ts";

const TIGER = "https://www2.census.gov/geo/tiger";
// About 50 m in Pennsylvania; plenty for a district-level map.
const SIMPLIFY_DEGREES = 0.0005;

export interface DistrictRow {
  id: string;
  name: string;
  county: string;
  county_fips: string;
  /** The district that teaches this one's older students. Null for most districts. */
  high_id: string | null;
  high_name: string | null;
  /** The first grade sent there, when the town pays for it. Null for a regional high school district. */
  high_from: number | null;
}

export interface DistrictOptions {
  year: number;
  fips: string;
  rawDir: string;
  force: boolean;
  /** Also map elementary districts, each paired with the high school district around it. */
  elementary?: boolean;
  /** Census IDs to leave out, such as a military base without its own schools. */
  skip?: string[];
  /** Districts that pay another to teach their older students, by Census ID. */
  sent?: Sending["sent"];
  /** Elementary districts inside two high school districts, by Census ID, so they aren't paired with either. */
  split?: string[];
}

/** Where towns without a high school send their students, when the boundary files don't settle it. Kept by hand in sending/. */
export interface Sending {
  sent: Record<string, { name: string; to: string; from: number }>;
  several: Record<string, string>;
  unknown: string[];
}

export async function loadDistricts(db: DuckDBConnection, opts: DistrictOptions): Promise<DistrictRow[]> {
  const { year, fips, rawDir, force, elementary = false, skip = [], sent = {}, split = [] } = opts;
  const county = `cb_${year}_us_county_20m.zip`;
  const shapes = async (kind: "unsd" | "elsd" | "scsd"): Promise<string> => {
    const file = `tl_${year}_${fips}_${kind}.zip`;
    const path = await download(`${TIGER}/TIGER${year}/${kind.toUpperCase()}/${file}`, `${rawDir}/${file}`, force);
    return `ST_Read(${lit(`/vsizip/${path}`)})`;
  };
  const unified = await shapes("unsd");
  const pairs = elementary ? `
        UNION ALL
        SELECT e.GEOID, e.NAME, h.GEOID, h.NAME, NULL, e.geom FROM ${await shapes("elsd")} e
        LEFT JOIN ${await shapes("scsd")} h ON ST_Intersects(e.geom, h.geom) AND ST_Area(ST_Intersection(e.geom, h.geom)) > 0.9 * ST_Area(e.geom)
          AND e.GEOID NOT IN (${["", ...split].map(lit).join(", ")})` : "";
  const countyPath = await download(`${TIGER}/GENZ${year}/shp/${county}`, `${rawDir}/${county}`, force);

  // Districts can span counties, so each gets the county that covers most of it.
  // Both files are NAD83, so comparing them needs no reprojection.
  // District codes 99997-99999 are TIGER placeholders for area outside any district.
  await db.run(`
    CREATE TABLE counties AS
      SELECT GEOID AS county_fips, NAME AS county, geom FROM ST_Read(${lit(`/vsizip/${countyPath}`)})
      WHERE STATEFP = ${lit(fips)};
    CREATE TABLE districts AS
      WITH d AS (
        SELECT GEOID AS id, NAME AS name, NULL::VARCHAR AS high_id, NULL::VARCHAR AS high_name, NULL::INTEGER AS high_from, geom FROM ${unified}
        WHERE UNSDLEA NOT IN ('99997', '99998', '99999') AND GEOID NOT IN (${["", ...skip].map(lit).join(", ")})${pairs}
      )
      SELECT d.id, d.name, d.high_id, d.high_name, d.high_from, c.county, c.county_fips, d.geom
      FROM d LEFT JOIN counties c ON ST_Intersects(d.geom, c.geom)
      QUALIFY row_number() OVER (PARTITION BY d.id ORDER BY ST_Area(ST_Intersection(d.geom, c.geom)) DESC) = 1;
    -- The county map leaves out small islands, so districts there get the nearest county.
    UPDATE districts SET (county, county_fips) = (
      SELECT (c.county, c.county_fips) FROM counties c ORDER BY ST_Distance(districts.geom, c.geom), c.county_fips LIMIT 1)
    WHERE county IS NULL;
  `);
  for (const [id, { name, to, from }] of Object.entries(sent)) {
    const receivers = `SELECT GEOID, NAME FROM ${unified}${elementary ? ` UNION ALL SELECT GEOID, NAME FROM ${await shapes("scsd")}` : ""}`;
    const changed = await rows(db, `
      UPDATE districts SET high_id = r.GEOID, high_name = r.NAME, high_from = ${Number(from)} FROM (${receivers}) r
      WHERE districts.id = ${lit(id)} AND districts.name = ${lit(`${name} School District`)} AND high_id IS NULL AND r.GEOID = ${lit(to)} RETURNING districts.id`);
    if (changed.length !== 1) throw new Error(`can't send ${name} (${id}) to ${to}: check both Census IDs`);
  }
  const found = await rows<DistrictRow>(db, "SELECT id, name, county, county_fips, high_id, high_name, high_from FROM districts ORDER BY id");
  const orphan = found.find((d) => !d.county);
  if (orphan) throw new Error(`no county found for ${orphan.name}`);
  if (elementary) {
    const { n } = (await rows<{ n: number }>(db, `SELECT count(*)::INTEGER AS n FROM ${await shapes("elsd")} WHERE GEOID NOT IN (${["", ...split].map(lit).join(", ")})`))[0]!;
    if (found.filter((d) => d.high_id && d.high_from === null).length !== n) throw new Error("some elementary districts have no high school district around them");
  }
  return found;
}

/** Five decimals is about 1 m, and keeps the file small. */
const roundCoordinate = (_key: string, v: unknown): unknown => (typeof v === "number" ? Math.round(v * 1e5) / 1e5 : v);

/** Simplified as one coverage, so neighbors keep sharing exactly the same border. */
export async function districtsGeoJson(db: DuckDBConnection): Promise<GeoJSON.FeatureCollection> {
  const shapes = await rows<{ id: string; geometry: string }>(db, `
    WITH c AS (
      SELECT list(id ORDER BY id) AS ids,
             ST_CoverageSimplify_Agg(geom, ${SIMPLIFY_DEGREES} ORDER BY id) AS g
      FROM districts
    ), parts AS (SELECT ids, unnest(ST_Dump(g)) AS part FROM c)
    SELECT ids[part.path[1]] AS id, ST_AsGeoJSON(ST_Collect(list(part.geom))) AS geometry
    FROM parts GROUP BY 1 ORDER BY 1`);
  return {
    type: "FeatureCollection",
    features: shapes.map((s) => ({ type: "Feature", properties: { id: s.id }, geometry: JSON.parse(s.geometry, roundCoordinate) })),
  };
}

/** How much of one place lies in one district. */
export interface Overlap {
  geoId: string;
  district: string;
  /** Fraction of the place's area inside the district. */
  ofPlace: number;
  /** Fraction of the district's area covered by the place. */
  ofDistrict: number;
}

/**
 * The single place where other geographies are matched to districts, so plugins never do their own.
 * Zip codes are split by where people live instead (homes.ts).
 */
export async function loadOverlaps(db: DuckDBConnection, level: GeoLevel, opts: { year: number; fips: string; rawDir: string; force: boolean }): Promise<Overlap[]> {
  if (level !== "municipality") throw new Error(`converting ${level} to district is not built yet (pipeline/core/geography.ts)`);
  const file = `tl_${opts.year}_${opts.fips}_cousub.zip`;
  const path = await download(`${TIGER}/TIGER${opts.year}/COUSUB/${file}`, `${opts.rawDir}/${file}`, opts.force);
  // Shares under 1% come from borders drawn slightly differently, not from real overlap.
  return rows<Overlap>(db, `
    WITH m AS (SELECT GEOID AS id, geom FROM ST_Read(${lit(`/vsizip/${path}`)})),
    o AS (
      SELECT m.id AS geoId, d.id AS district, ST_Area(m.geom) AS place, ST_Area(d.geom) AS area,
             ST_Area(ST_Intersection(m.geom, d.geom)) AS shared
      FROM m JOIN districts d ON ST_Intersects(m.geom, d.geom)
    )
    SELECT geoId, district, shared / sum(shared) OVER (PARTITION BY geoId) AS ofPlace, shared / area AS ofDistrict
    FROM o WHERE shared / place > 0.01 OR shared / area > 0.01`);
}

/** Dots for the map, each with its district. Places outside every district are dropped, which also catches bad coordinates. */
export async function pointsGeoJson(db: DuckDBConnection, points: MapPoint[]): Promise<GeoJSON.FeatureCollection> {
  if (!points.length) return { type: "FeatureCollection", features: [] };
  const values = points.map((p, i) => `(${i}, ${p.lon}, ${p.lat})`).join(", ");
  const found = await rows<{ i: number; district: string }>(db, `
    SELECT p.i, min(d.id) AS district FROM (VALUES ${values}) p(i, lon, lat)
    JOIN districts d ON ST_Intersects(d.geom, ST_Point(p.lon, p.lat)) GROUP BY p.i ORDER BY p.i`);
  return {
    type: "FeatureCollection",
    features: found.map(({ i, district }) => {
      const { name, date, lat, lon } = points[i]!;
      return { type: "Feature", properties: { name, date, district }, geometry: { type: "Point", coordinates: [lon, lat].map((v) => roundCoordinate("", v) as number) } };
    }),
  };
}

export interface Amount { lat: number; lon: number; value: number }

/** Grid step for amountNearby, in degrees: about 0.7 by 0.5 miles in Pennsylvania. */
const CELL = 0.01;
const MILES_PER_DEGREE = 69.0;

/**
 * The amount within a straight-line distance of home, averaged over each group's homes. Groups are usually districts.
 * Places are first added up in small grid cells, so a distance is off by up to about half a mile.
 */
export function amountNearby(amounts: Amount[], homes: (Amount & { group: string })[], miles: number): Map<string, number> {
  const row = (lat: number) => Math.floor(lat / CELL);
  const column = (lon: number) => Math.floor(lon / CELL);
  const byRow = new Map<number, Map<number, number>>();
  for (const a of amounts) {
    const cells = byRow.get(row(a.lat)) ?? new Map<number, number>();
    byRow.set(row(a.lat), cells);
    cells.set(column(a.lon), (cells.get(column(a.lon)) ?? 0) + a.value);
  }
  // Running totals along each row turn "every cell from here to there" into one subtraction.
  const totals = new Map([...byRow].map(([r, cells]) => {
    const first = [...cells.keys()].reduce((x, y) => Math.min(x, y));
    const last = [...cells.keys()].reduce((x, y) => Math.max(x, y));
    const sums = new Float64Array(last - first + 2);
    for (let c = first; c <= last; c++) sums[c - first + 1] = sums[c - first]! + (cells.get(c) ?? 0);
    return [r, { first, last, sums }] as const;
  }));
  const reach = Math.floor(miles / (CELL * MILES_PER_DEGREE));
  const around = new Map<string, number>();
  const near = (lat: number, lon: number): number => {
    const cell = `${row(lat)}|${column(lon)}`;
    const known = around.get(cell);
    if (known !== undefined) return known;
    // The middle of the cell, so every home in it gets the same answer whichever is read first.
    const width = CELL * MILES_PER_DEGREE * Math.cos(((row(lat) + 0.5) * CELL * Math.PI) / 180);
    let sum = 0;
    for (let up = -reach; up <= reach; up++) {
      const line = totals.get(row(lat) + up);
      if (!line) continue;
      const side = Math.floor(Math.sqrt(miles ** 2 - (up * CELL * MILES_PER_DEGREE) ** 2) / width);
      const from = Math.max(column(lon) - side, line.first);
      const to = Math.min(column(lon) + side, line.last);
      if (from <= to) sum += line.sums[to - line.first + 1]! - line.sums[from - line.first]!;
    }
    around.set(cell, sum);
    return sum;
  };
  const found = new Map<string, { sum: number; homes: number }>();
  for (const h of homes) {
    const t = found.get(h.group) ?? { sum: 0, homes: 0 };
    found.set(h.group, t);
    t.sum += near(h.lat, h.lon) * h.value;
    t.homes += h.value;
  }
  return new Map([...found].filter(([, t]) => t.homes > 0).map(([g, t]) => [g, t.sum / t.homes]));
}
