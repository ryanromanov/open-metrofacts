/**
 * Build the site's data from every plugin, one state at a time: ranks and cutoffs never mix states.
 *
 *   npm run pipeline [-- --force]     --force re-downloads sources
 */
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { halfFilters } from "../shared/query.ts";
import { milesBetween } from "../shared/distance.ts";
import type { Center, DerivedDef, District, Manifest, MarkerDef, Observation, PointLayerDef, Preset, SignalDef, SignalGroup, Site, StateInfo } from "../shared/types.ts";
import { openDb, lit, readSheet, rows } from "./core/db.ts";
import { derive, marked } from "./core/derive.ts";
import { districtsGeoJson, loadDistricts, loadOverlaps, pointsGeoJson, type DistrictRow, type Sending } from "./core/geography.ts";
import { homeCenters, loadHomes, zipOverlaps, type Home } from "./core/homes.ts";
import { loadPriceIndex } from "./core/inflation.ts";
import { checkSignalIds, groupSignals, loadPlugins, validate, type PluginContext } from "./core/plugin.ts";
import { constantDollars, divide, MAX_MISSING_ZIPS, sumYears, toDistricts } from "./core/transform.ts";

type PluginOptions = Record<string, Record<string, unknown>>;

interface StateConfig {
  fips: string;
  abbr: string;
  name: string;
  region?: { label: string; countyFips: string[] };
  cities: Center[];
  plugins: PluginOptions;
  /** Replaces parts of a preset here, by its id, for a state without all the same signals. */
  presets?: Record<string, Partial<Preset>>;
  /** Also map elementary districts, each paired with its regional high school district. */
  elementary?: boolean;
  /** A file listing where towns without a high school send their students. */
  sending?: string;
  /** Districts to leave out, by Census ID. */
  skip?: string[];
  /** Boundaries from another year than the rest, for a state whose districts have changed since. */
  tigerYear?: number;
  /** Replaces parts of a signal's wording here, by its id, for a state where it's worked out differently. */
  signals?: Record<string, Partial<Pick<SignalDef, "label" | "description" | "average">>>;
  /** Something to know about every search here. */
  note?: string;
}

interface Config {
  displayName: string;
  /** Where feedback goes. Without one, the pages have no feedback link. */
  email?: string;
  sourceCode: string;
  states: StateConfig[];
  distances: number[];
  miles: number;
  boundaries: { tigerYear: number };
  dollarYear: number;
  plugins: PluginOptions;
  groups: SignalGroup[];
  presets: Preset[];
  markers: MarkerDef[];
}

const root = fileURLToPath(new URL("..", import.meta.url));
const RAW = `${root}data/raw`;
const STORE = `${root}data/store`;
const OUT = `${root}data/out`; // published as-is by the site
const BUILDING = `${root}data/building`; // becomes OUT once every state is done, so a failed run keeps the last good data

const { values: args } = parseArgs({ options: { force: { type: "boolean", default: false } } });
const config: Config = JSON.parse(await readFile(`${root}config.json`, "utf8"));
const everyPlugin = await loadPlugins();
const everySignal = new Set(everyPlugin.flatMap((p) => [...p.signals, ...(p.derived ?? [])].map((s) => s.id)));
for (const id of config.groups.flatMap((g) => g.signals)) if (!everySignal.has(id)) throw new Error(`groups in config.json use unknown signal "${id}"`);
const cityIds = config.states.flatMap((s) => s.cities.map((c) => c.id));
if (config.states.some((s) => !s.cities.length) || new Set(cityIds).size !== cityIds.length) throw new Error("every state needs at least one city, each with its own id");
if (!config.distances.includes(config.miles)) throw new Error("miles must be one of distances");

const infoOf = ({ fips, abbr, name, region, cities, note }: StateConfig): StateInfo => ({ id: abbr.toLowerCase(), fips, name, cities, ...(region && { regionLabel: region.label }), ...(note && { note }) });

await rm(BUILDING, { recursive: true, force: true });
await mkdir(BUILDING, { recursive: true });
await mkdir(STORE, { recursive: true });
for (const s of config.states) for (const id of Object.keys(s.presets ?? {})) if (!config.presets.some((p) => p.id === id)) throw new Error(`${s.name} changes an unknown preset "${id}"`);
for (const state of config.states) await buildState(state);
const site: Site = {
  built: new Date().toISOString().slice(0, 10),
  displayName: config.displayName,
  email: config.email,
  sourceCode: config.sourceCode,
  distances: config.distances,
  miles: config.miles,
  states: config.states.map(infoOf),
};
await writeFile(`${BUILDING}/site.json`, JSON.stringify(site, null, 2));
await rm(OUT, { recursive: true, force: true });
await rename(BUILDING, OUT);

function highSchoolOf(p: DistrictRow, sending?: Sending): Pick<District, "highSchool"> {
  if (p.high_id && p.high_name) {
    const to = { id: p.high_id, name: p.high_name };
    return { highSchool: p.high_from === null ? { kind: "regional", ...to } : { kind: "sent", ...to, from: p.high_from } };
  }
  const several = sending?.several[p.id];
  if (several) return { highSchool: { kind: "several", name: several } };
  return sending?.unknown.includes(p.id) ? { highSchool: { kind: "unknown" } } : {};
}

async function buildState(state: StateConfig): Promise<void> {
  const { id: folder } = infoOf(state);
  const plugins = everyPlugin.filter((p) => !p.states || p.states.includes(state.fips));
  checkSignalIds(plugins);
  // A fresh database for each state, so nothing carries over.
  const db = await openDb();

  console.log(`${state.name}: boundaries`);
  const sending = state.sending ? (JSON.parse(await readFile(`${root}${state.sending}`, "utf8")) as Sending) : undefined;
  const tiger = { year: state.tigerYear ?? config.boundaries.tigerYear, fips: state.fips, rawDir: `${RAW}/tiger`, force: args.force, elementary: state.elementary, skip: state.skip, sent: sending?.sent, split: Object.keys(sending?.several ?? {}) };
  const places = await loadDistricts(db, tiger);
  const ids = places.map((p) => p.id);
  for (const id of [...Object.keys(sending?.several ?? {}), ...(sending?.unknown ?? [])]) {
    if (places.find((p) => p.id === id)?.high_id !== null) throw new Error(`${state.sending} lists ${id}, which isn't a district without a high school`);
  }

  let loaded: Promise<Home[]> | undefined;
  const homes = () => (loaded ??= loadHomes(db, { abbr: state.abbr, rawDir: `${RAW}/homes`, force: args.force }));

  let observations: Observation[] = [];
  const pointLayers: { layer: PointLayerDef; dots: GeoJSON.FeatureCollection }[] = [];
  for (const p of plugins) {
    console.log(`${state.name}: ${p.name}`);
    const ctx: PluginContext = {
      state, options: { ...config.plugins[p.id], ...state.plugins[p.id] }, rawDir: `${RAW}/${p.id}`, force: args.force,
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
  const span = [Math.min, Math.max].map((of) => dollarYears.reduce((a, b) => of(a, b), config.dollarYear));
  const cpi = await loadPriceIndex(span[0]!, span[1]!, `${RAW}/inflation`, args.force);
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
    ...state.signals?.[s.id],
  })));
  for (const id of Object.keys(state.signals ?? {})) if (!signals.some((s) => s.id === id)) throw new Error(`${state.name} rewords an unknown signal "${id}"`);
  const presets = config.presets.map((p) => ({ ...p, ...state.presets?.[p.id] }));
  for (const preset of presets) {
    for (const id of [...preset.query.weights.map((w) => w.signal), ...halfFilters(preset.query)]) {
      if (!signals.some((s) => s.id === id)) throw new Error(`preset "${preset.id}" uses "${id}", which ${state.name} doesn't have`);
    }
  }
  const shown = signals.map((s) => s.id);
  // A source may cover only some states, so each state lists just the signals it has.
  const groups = groupSignals(config.groups.map((g) => ({ ...g, signals: g.signals.filter((id) => shown.includes(id)) })).filter((g) => g.signals.length), shown);
  const markers = config.markers.map((m) => [m.id, marked(m.signal, m.topShare, observations, ids)] as const);

  const metrics = new Map(signals.map((s) => [s.id, derive(s, observations, ids)]));
  const spots = homeCenters(await homes());
  const empty = places.filter((p) => !spots.has(p.id));
  if (empty.length) throw new Error(`no homes found in ${empty.map((p) => p.name).join(", ")}`);
  const districts: District[] = places.map((p, i) => ({
    id: p.id,
    name: p.name,
    county: p.county,
    ...highSchoolOf(p, sending),
    inRegion: state.region?.countyFips.includes(p.county_fips) ?? false,
    ...spots.get(p.id)!,
    markers: markers.flatMap(([id, found]) => (found.has(p.id) ? [id] : [])),
    metrics: Object.fromEntries(signals.map((s) => [s.id, metrics.get(s.id)![i]!])),
  }));

  const manifest: Manifest = {
    dollarYear: config.dollarYear,
    sources: plugins.map(({ signals: _, derived: __, collect: ___, points: ____, states: _____, ...info }) => info),
    signals,
    groups,
    presets,
    markers: config.markers,
    pointLayers: pointLayers.map((p) => p.layer),
  };

  const dir = `${BUILDING}/${folder}`;
  await mkdir(dir, { recursive: true });
  await writeFile(`${dir}/manifest.json`, JSON.stringify(manifest, null, 2));
  await writeFile(`${dir}/districts.json`, JSON.stringify(districts));
  await writeFile(`${dir}/districts.geojson`, JSON.stringify(await districtsGeoJson(db)));

  for (const { layer, dots } of pointLayers) {
    if (!dots.features.length) throw new Error(`"${layer.id}" has no places`);
    await writeFile(`${dir}/${layer.id}.geojson`, JSON.stringify(dots));
  }

  // Every observation, for looking into the data. The site doesn't use it.
  await writeFile(`${STORE}/${folder}.json`, JSON.stringify(observations));
  await db.run(`COPY (SELECT * FROM read_json(${lit(`${STORE}/${folder}.json`)})) TO ${lit(`${STORE}/${folder}.parquet`)} (FORMAT parquet)`);
  await rm(`${STORE}/${folder}.json`);

  console.log(`Wrote ${districts.length} districts (${state.cities.map((c) => `${districts.filter((d) => milesBetween(c, d) <= config.miles).length} within ${config.miles} miles of ${c.label}`).join(", ")}) and ${signals.length} signals for ${state.name}`);
}
