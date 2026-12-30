import { readdir } from "node:fs/promises";
import type { MapPoint, Observation, PointLayerDef, SignalGroup, SourceInfo } from "../../shared/types.ts";
import type { SheetOptions } from "./db.ts";
import type { Home } from "./homes.ts";

export interface PluginContext {
  state: { fips: string; abbr: string; elementary?: boolean };
  /** This plugin's entry under "plugins" in config.json, plus the one under the state's own "plugins". */
  options: Record<string, unknown>;
  /** This plugin's own download folder. */
  rawDir: string;
  /** Re-download even if cached. */
  force: boolean;
  /** One sheet of an Excel file as rows of text, blank rows dropped. */
  readSheet(path: string, options?: SheetOptions): Promise<(string | null)[][]>;
  /** Run SQL, for files too big to read row by row. */
  query<T>(sql: string): Promise<T[]>;
  /** Where people live in the state, with each block's district. For averaging nearby amounts over a district. */
  homes(): Promise<Home[]>;
}

export interface SourcePlugin extends SourceInfo {
  /** Census codes of the states this source covers. Every state if left out. */
  states?: string[];
  /** Fetch, parse and return observations. Derived numbers (change, scores) are the core's job. */
  collect(ctx: PluginContext): Promise<Observation[]>;
  /** Named places to draw as dots, for sources that list them. The core finds each one's district. */
  points?: { layer: PointLayerDef; collect(ctx: PluginContext): Promise<MapPoint[]> };
}

const PLUGIN_DIR = new URL("../plugins/", import.meta.url);

/** Every folder in pipeline/plugins/ with an index.ts default export is a plugin. Two may share a signal only if they cover different states. */
export async function loadPlugins(): Promise<SourcePlugin[]> {
  const entries = await readdir(PLUGIN_DIR, { withFileTypes: true });
  const plugins: SourcePlugin[] = [];
  for (const dir of entries.filter((e) => e.isDirectory()).map((e) => e.name).sort()) {
    const mod = (await import(new URL(`${dir}/index.ts`, PLUGIN_DIR).href)) as { default: SourcePlugin };
    if (mod.default?.id !== dir) throw new Error(`plugin folder "${dir}" must export a plugin with id "${dir}"`);
    plugins.push(mod.default);
  }
  return plugins;
}

export function checkSignalIds(plugins: SourceInfo[]): void {
  const owner = new Map<string, string>();
  for (const p of plugins) {
    for (const s of [...p.signals, ...(p.derived ?? [])]) {
      const other = owner.get(s.id);
      if (other) throw new Error(`signal "${s.id}" is declared by both ${other} and ${p.id}`);
      owner.set(s.id, p.id);
    }
  }
}

/** The headings from config.json, plus "Other" for any signal they leave out, so a new source shows up without editing them. */
export function groupSignals(groups: SignalGroup[], ids: string[]): SignalGroup[] {
  const placed = new Set<string>();
  for (const id of groups.flatMap((g) => g.signals)) {
    if (!ids.includes(id)) throw new Error(`groups in config.json use unknown signal "${id}"`);
    if (placed.has(id)) throw new Error(`groups in config.json list "${id}" twice`);
    placed.add(id);
  }
  const rest = ids.filter((id) => !placed.has(id));
  return rest.length ? [...groups, { label: "Other", signals: rest }] : groups;
}

/** Reject output that breaks the contract before it reaches the store. */
export function validate(plugin: SourceInfo, rows: Observation[]): void {
  const declared = new Set(plugin.signals.map((s) => s.id));
  const seen = new Set<string>();
  for (const r of rows) {
    if (!declared.has(r.signal)) throw new Error(`${plugin.id}: undeclared signal "${r.signal}"`);
    if (r.value !== null && !Number.isFinite(r.value)) throw new Error(`${plugin.id}: bad value for ${r.signal} at ${r.geoId}`);
    if (r.moe !== null && !(Number.isFinite(r.moe) && r.moe >= 0)) throw new Error(`${plugin.id}: bad margin of error for ${r.signal} at ${r.geoId}`);
    const key = `${r.geoId}|${r.signal}|${r.period}`;
    if (seen.has(key)) throw new Error(`${plugin.id}: duplicate observation ${key}`);
    seen.add(key);
  }
  for (const id of declared) {
    if (!rows.some((r) => r.signal === id)) throw new Error(`${plugin.id}: no observations for "${id}"`);
  }
}
