/**
 * Build the site's data from every plugin.
 *
 *   npm run pipeline [-- --force]     --force re-downloads sources
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { halfFilters } from "../shared/query.ts";
import { milesBetween } from "../shared/distance.ts";
import type { Centers, DerivedDef, District, Manifest, MarkerDef, Observation, PointLayerDef, Preset, SignalDef, SignalGroup } from "../shared/types.ts";
import { openDb, lit, readSheet, rows } from "./core/db.ts";
import { derive, marked } from "./core/derive.ts";
import { districtsGeoJson, loadDistricts, loadOverlaps, pointsGeoJson } from "./core/geography.ts";
import { homeCenters, loadHomes, zipOverlaps, type Home } from "./core/homes.ts";
import { loadPriceIndex } from "./core/inflation.ts";
import { groupSignals, loadPlugins, validate, type PluginContext } from "./core/plugin.ts";
import { constantDollars, divide, MAX_MISSING_ZIPS, sumYears, toDistricts } from "./core/transform.ts";

interface Config {
  displayName: string;
  sourceCode: string;
  state: { fips: string; abbr: string; name: string };
  region: { label: string; countyFips: string[] };
  centers: Centers;
  boundaries: { tigerYear: number };
  dollarYear: number;
  plugins: Record<string, Record<string, unknown>>;
  groups: SignalGroup[];
  notIncluded: string[];
  presets: Preset[];
  markers: MarkerDef[];
}

const root = fileURLToPath(new URL("..", import.meta.url));
const RAW = `${root}data/raw`;
const STORE = `${root}data/store`;
const OUT = `${root}data/out`; // published as-is by the site

const { values: args } = parseArgs({ options: { force: { type: "boolean", default: false } } });
const config: Config = JSON.parse(await readFile(`${root}config.json`, "utf8"));
const plugins = await loadPlugins();
const db = await openDb();

console.log("Boundaries");
const tiger = { year: config.boundaries.tigerYear, fips: config.state.fips, rawDir: `${RAW}/tiger`, force: args.force };
const places = await loadDistricts(db, tiger);
const ids = places.map((p) => p.id);

let loaded: Promise<Home[]> | undefined;
const homes = () => (loaded ??= loadHomes(db, { abbr: config.state.abbr, rawDir: `${RAW}/homes`, force: args.force }));

let observations: Observation[] = [];
const pointLayers: { layer: PointLayerDef; dots: GeoJSON.FeatureCollection }[] = [];
for (const p of plugins) {
  console.log(p.name);
  const ctx: PluginContext = {
    state: config.state, options: config.plugins[p.id] ?? {}, rawDir: `${RAW}/${p.id}`, force: args.force,
    readSheet: (path, options) => readSheet(db, path, options),
    query: (sql) => rows(db, sql),
    homes,
  };
  if (p.points) pointLayers.push({ layer: p.points.layer, dots: await pointsGeoJson(db, await p.points.collect(ctx)) });
  const found = await p.collect(ctx);
  validate(p, found);
  const byDistrict = p.geoLevel === "district" || !found.length ? found
    : p.geoLevel === "zip" ? toDistricts(found, zipOverlaps(await homes()), ids, MAX_MISSING_ZIPS)
    : toDistricts(found, await loadOverlaps(db, p.geoLevel, tiger), ids);
  for (const o of byDistrict) observations.push(o);
}

const collected: SignalDef[] = plugins.flatMap((p) => p.signals);
const dollarSignals = new Set(collected.filter((s) => s.unit === "usd").map((s) => s.id));
const dollarYears = observations.filter((o) => dollarSignals.has(o.signal)).map((o) => Number(o.period.slice(0, 4)));
const cpi = await loadPriceIndex(dollarYears.reduce((a, b) => Math.min(a, b), config.dollarYear), config.dollarYear, `${RAW}/inflation`, args.force);
observations = constantDollars(observations, collected, cpi, config.dollarYear);
observations = sumYears(observations, collected);
const derived: DerivedDef[] = plugins.flatMap((p) => p.derived ?? []);
for (const def of derived) {
  const made = divide(def, observations);
  if (!made.some((o) => o.value !== null)) throw new Error(`"${def.id}" has no values: check that ${def.numerator} and ${def.denominator} share periods`);
  for (const o of made) observations.push(o);
}

const signals = plugins.flatMap((p) => [...p.signals, ...(p.derived ?? [])].filter((s) => !s.hidden).map((s) => ({
  id: s.id, label: s.label, description: s.description, unit: s.unit, change: s.change, average: s.average,
  source: p.id,
  periods: [...new Set(observations.filter((o) => o.signal === s.id).map((o) => o.period))].sort(),
})));
for (const preset of config.presets) {
  for (const id of [...preset.query.weights.map((w) => w.signal), ...halfFilters(preset.query)]) {
    if (!signals.some((s) => s.id === id)) throw new Error(`preset "${preset.id}" uses unknown signal "${id}"`);
  }
}
const groups = groupSignals(config.groups, signals.map((s) => s.id));
const markers = config.markers.map((m) => [m.id, marked(m.signal, m.topShare, observations, ids)] as const);

const metrics = new Map(signals.map((s) => [s.id, derive(s, observations, ids)]));
const spots = homeCenters(await homes());
const empty = places.filter((p) => !spots.has(p.id));
if (empty.length) throw new Error(`no homes found in ${empty.map((p) => p.name).join(", ")}`);
const { places: cities, distances, miles } = config.centers;
if (!cities.length || new Set(cities.map((c) => c.id)).size !== cities.length) throw new Error("centers.places needs at least one city, each with its own id");
if (!distances.includes(miles)) throw new Error("centers.miles must be one of centers.distances");
const districts: District[] = places.map((p, i) => ({
  id: p.id,
  name: p.name,
  county: p.county,
  inRegion: config.region.countyFips.includes(p.county_fips),
  ...spots.get(p.id)!,
  markers: markers.flatMap(([id, found]) => (found.has(p.id) ? [id] : [])),
  metrics: Object.fromEntries(signals.map((s) => [s.id, metrics.get(s.id)![i]!])),
}));

const manifest: Manifest = {
  built: new Date().toISOString().slice(0, 10),
  displayName: config.displayName,
  sourceCode: config.sourceCode,
  state: config.state.name,
  regionLabel: config.region.label,
  centers: config.centers,
  dollarYear: config.dollarYear,
  notIncluded: config.notIncluded,
  sources: plugins.map(({ signals: _, derived: __, collect: ___, points: ____, ...info }) => info),
  signals,
  groups,
  presets: config.presets,
  markers: config.markers,
  pointLayers: pointLayers.map((p) => p.layer),
};

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
await mkdir(STORE, { recursive: true });
await writeFile(`${OUT}/manifest.json`, JSON.stringify(manifest, null, 2));
await writeFile(`${OUT}/districts.json`, JSON.stringify(districts));
await writeFile(`${OUT}/districts.geojson`, JSON.stringify(await districtsGeoJson(db)));

for (const { layer, dots } of pointLayers) {
  if (!dots.features.length) throw new Error(`"${layer.id}" has no places`);
  await writeFile(`${OUT}/${layer.id}.geojson`, JSON.stringify(dots));
}

// Every observation, for looking into the data. The site doesn't use it.
await writeFile(`${STORE}/observations.json`, JSON.stringify(observations));
await db.run(`COPY (SELECT * FROM read_json(${lit(`${STORE}/observations.json`)})) TO ${lit(`${STORE}/observations.parquet`)} (FORMAT parquet)`);
await rm(`${STORE}/observations.json`);

console.log(`Wrote ${districts.length} districts (${cities.map((c) => `${districts.filter((d) => milesBetween(c, d) <= miles).length} within ${miles} miles of ${c.label}`).join(", ")}) and ${signals.length} signals to data/out/`);
