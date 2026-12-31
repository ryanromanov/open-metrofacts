/** Shared by the plugins that read the Wisconsin Department of Public Instruction's files. */
import { existsSync } from "node:fs";
import { rename, rm } from "node:fs/promises";
import { STATE } from "../../shared/types.ts";
import { lit } from "../core/db.ts";
import { download, unzip } from "../core/download.ts";
import type { PluginContext } from "../core/plugin.ts";

export const PAGE = "https://dpi.wi.gov/wisedash/public/download-files";
export const PUBLISHER = "Wisconsin Department of Public Instruction";
export const LICENSE = "Copyright Wisconsin Department of Public Instruction. For noncommercial use";
export const NOTICE = "Scores, rankings and conclusions on this site are ours, not the Wisconsin Department of Public Instruction's.";
export const NO_ONLINE = "Online schools run by the district are left out, because their students can live anywhere in the state.";

const DOWNLOADS = "https://dpi.wi.gov/sites/default/files/wise/downloads";
/** Files kept somewhere other than the usual folder. */
const ELSEWHERE: Record<string, string> = {
  "agency_certified_2016-17": "https://dpi.wi.gov/sites/default/files/imce/zip/agency_certified_2016-17.zip",
  "act_statewide_certified_2025-26": "https://dpi.wi.gov/media/55954/download?attachment",
  "forward_certified_2025-26": "https://dpi.wi.gov/media/55955/download?attachment",
};

/** What the files use in a district's place for the whole state. */
const WHOLE_STATE = "0000";
const DISTRICTS = 420;

type Files = Pick<PluginContext, "rawDir" | "force" | "query">;

/** The school year ending in the given spring, as the state writes it. */
export const span = (spring: number): string => `${spring - 1}-${String(spring).slice(2)}`;

/**
 * The rows wanted from one of the state's files, for the state, each district and each school. The files unpack to
 * hundreds of megabytes, mostly student groups, so only those rows are kept.
 */
async function extract(ctx: Files, name: string, spring: number, opts: { columns: string[]; where: string; parts?: string[] }): Promise<string> {
  const file = `${name}_${span(spring)}`;
  const dest = `${ctx.rawDir}/${file}.parquet`;
  if (existsSync(dest) && !ctx.force) return dest;
  const zip = await download(ELSEWHERE[file] ?? `${DOWNLOADS}/${file}.zip`, `${ctx.rawDir}/${file}.zip`, ctx.force);
  const csvs: string[] = [];
  for (const part of opts.parts ?? [""]) {
    const csv = `${name}${part}_${span(spring)}.csv`;
    csvs.push(await unzip(zip, csv, `${ctx.rawDir}/${csv}`, true));
  }
  await ctx.query(`
    COPY (SELECT DISTRICT_CODE, SCHOOL_CODE, ${opts.columns.join(", ")}
          FROM read_csv([${csvs.map(lit).join(", ")}], all_varchar = true)
          WHERE (SCHOOL_NAME IN ('[Districtwide]', '[Statewide]') OR SCHOOL_CODE <> '') AND ${opts.where})
    TO ${lit(`${dest}.partial`)} (FORMAT parquet)`);
  await rename(`${dest}.partial`, dest);
  for (const csv of csvs) await rm(csv);
  return dest;
}

export interface Agency { district: string; school: string; online: boolean; nces: string }

/** Every public school in one school year. */
export async function agencies(ctx: Files, spring: number): Promise<Agency[]> {
  const file = `agency_certified_${span(spring)}`;
  const zip = await download(ELSEWHERE[file] ?? `${DOWNLOADS}/${file}.zip`, `${ctx.rawDir}/${file}.zip`, ctx.force);
  const csv = await unzip(zip, `${file}.csv`, `${ctx.rawDir}/${file}.csv`, ctx.force);
  const found = await ctx.query<Agency>(`
    SELECT DISTRICT_CODE AS district, SCHOOL_CODE AS school, VIRTUAL_SCH_IND = 'Yes' AS online, FULL_NCES_CODE AS nces
    FROM read_csv(${lit(csv)}, all_varchar = true) ORDER BY ALL`);
  if (found.length < 2000 || !found.some((a) => a.online)) throw new Error(`Wisconsin's ${span(spring)} school list is cut short`);
  return found;
}

/** Finds the Census ID for the state's district number, or STATE. Null for independent charter schools, which are numbered like districts. */
export function idsFrom(list: Agency[]): (number: string) => string | null {
  const ids = new Map<string, string>([[WHOLE_STATE, STATE]]);
  // Schools too new for a federal number say "Unknown".
  for (const { district, nces } of list) {
    if (!/^55\d{10}$/.test(nces) || Number(district) >= 8000) continue;
    const id = nces.slice(0, 7);
    if ((ids.get(district) ?? id) !== id) throw new Error(`Wisconsin district ${district} has two federal numbers`);
    ids.set(district, id);
  }
  return (number) => ids.get(number) ?? null;
}

export const LATEST = 2026;
export async function districtIds(ctx: Files): Promise<(number: string) => string | null> {
  const list = await agencies(ctx, LATEST);
  if (new Set(list.map((a) => a.district)).size < DISTRICTS) throw new Error("Wisconsin's school list is missing districts");
  return idsFrom(list);
}

/** Each district with the one that teaches its older students: itself for most. A district split between two has only its younger grades. */
export async function highSchools(ctx: Pick<PluginContext, "query">): Promise<{ id: string; high: string }[]> {
  return ctx.query("SELECT id, coalesce(high_id, id) AS high FROM districts ORDER BY id");
}

export interface Count { district: string; school: string; key: string; n: number | null }

/**
 * Adds up one kind of count by district and key, taking away the district's online schools. The state's total keeps them.
 * A hidden school is left in, because the state only hides very small groups.
 */
export function withoutOnline(rows: Count[], online: Set<string>): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  const add = (r: Count, sign: 1 | -1) => {
    if (r.n === null) return;
    const mine = out.get(r.district) ?? new Map<string, number>();
    out.set(r.district, mine);
    mine.set(r.key, (mine.get(r.key) ?? 0) + sign * r.n);
  };
  for (const r of rows) if (!r.school) add(r, 1);
  for (const r of rows) if (r.school && out.get(r.district)?.has(r.key) && online.has(`${r.district}|${r.school}`)) add(r, -1);
  for (const [district, mine] of out) for (const [key, n] of mine) if (n < 0) throw new Error(`Wisconsin district ${district} has fewer students than its online schools: ${key}`);
  if (out.size < 300 || !out.has(WHOLE_STATE)) throw new Error("a Wisconsin file is missing districts or the state");
  return out;
}

/** Counts by district from one file, without online schools. `key` and `n` are SQL. */
export async function counts(ctx: Files, name: string, spring: number, opts: { columns: string[]; where: string; parts?: string[]; key: string; n: string; group?: "sum" | "max"; keepOnline?: boolean }): Promise<Map<string, Map<string, number>>> {
  const path = await extract(ctx, name, spring, opts);
  const rows = await ctx.query<Count>(`
    SELECT DISTRICT_CODE AS district, SCHOOL_CODE AS school, ${opts.key} AS key, ${opts.group ?? "sum"}(TRY_CAST(${opts.n} AS INTEGER))::DOUBLE AS n
    FROM read_parquet(${lit(path)}) GROUP BY ALL ORDER BY ALL`);
  const online = opts.keepOnline ? [] : (await agencies(ctx, spring)).filter((a) => a.online).map((a) => `${a.district}|${a.school}`);
  return withoutOnline(rows, new Set(online));
}

/** Students from kindergarten to 12th grade, by district. Pre-kindergarten is left out. */
export async function enrollment(ctx: Files, spring: number, keepOnline = false): Promise<Map<string, number>> {
  const byGrade = await counts(ctx, "enrollment_certified", spring, {
    columns: ["GROUP_BY_VALUE", "STUDENT_COUNT"], where: "GROUP_BY = 'Grade Level' AND GROUP_BY_VALUE NOT IN ('PK', 'K3', 'K4')", key: "GROUP_BY_VALUE", n: "STUDENT_COUNT", keepOnline,
  });
  return new Map([...byGrade].map(([district, grades]) => [district, [...grades.values()].reduce((a, b) => a + b, 0)]));
}

/** The part of each district's students who attend its online schools. */
export async function enrollmentShareOnline(ctx: Files, spring: number): Promise<Map<string, number>> {
  const [all, local] = [await enrollment(ctx, spring, true), await enrollment(ctx, spring)];
  return new Map([...all].map(([district, n]) => [district, n > 0 ? 1 - (local.get(district) ?? 0) / n : 0]));
}
