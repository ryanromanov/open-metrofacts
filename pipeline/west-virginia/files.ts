/** Shared by the plugins that read the West Virginia Department of Education's spreadsheets. Each county is one school district. */
import { STATE } from "../../shared/types.ts";
import { download } from "../core/download.ts";
import type { PluginContext } from "../core/plugin.ts";

/** The files are under "Links" on this dashboard's pages. */
export const PAGE = "https://zoomwv.k12.wv.us/Dashboard/dashboard/7301";
export const DATA = "https://static.k12.wv.us/zoomwv/data";
export const DOCUMENTS = "https://wveis.k12.wv.us/wveis2004";
export const PUBLISHER = "West Virginia Department of Education";
export const LICENSE = "Copyright West Virginia Department of Education. For non-commercial use only";

/** Enrollment for this school year. It also lists every school and county office with its federal number. */
export const ENROLLMENT = `${DOCUMENTS}/documents/SY27_Enrollment-and-SchoolComposition_Final.xlsx`;

export const COUNTIES = 55;
/** What the files use for "whole county" in a school's place, and for the state in a county's. */
export const ALL = "999";

export type Row = (string | null)[];

/** Finds the Census GEOID for the state's county number, or STATE. Null for charter schools, which are numbered like counties. */
export async function districtIds(ctx: Pick<PluginContext, "rawDir" | "force" | "readSheet">): Promise<(number: string) => string | null> {
  const path = await download(ENROLLMENT, `${ctx.rawDir}/directory.xlsx`, ctx.force);
  return idsFrom(await ctx.readSheet(path, { sheet: "SY27 School Directory" }));
}

export function idsFrom(rows: Row[]): (number: string) => string | null {
  const offices = rows.filter((r) => /^54\d{5}$/.test(r[3]?.trim() ?? "") && / County Schools$/.test(r[6]?.trim() ?? ""));
  const ids = new Map(offices.map((r) => [r[0]!.trim(), r[3]!.trim()]));
  if (ids.size !== COUNTIES) throw new Error(`West Virginia's directory has ${ids.size} county offices, not ${COUNTIES}`);
  return (number) => (number === ALL ? STATE : ids.get(number) ?? null);
}

export function amount(v: string | null | undefined, what: string): number {
  const n = v?.trim() ? Number(v) : NaN;
  if (!Number.isFinite(n) || n < 0) throw new Error(`${what} isn't a number: "${v}"`);
  return n;
}

/** Every county and the state must be there, so a file cut short or laid out differently stops the build. */
export function complete<T>(found: Map<string, T>, what: string): Map<string, T> {
  if (found.size !== COUNTIES + 1 || !found.has(STATE)) throw new Error(`${what} has ${found.size} places, not ${COUNTIES} counties and the state`);
  return found;
}
