/** Reads LODES: jobs by the Census block where people work. */
import { lit } from "../../core/db.ts";
import { download } from "../../core/download.ts";
import type { Amount } from "../../core/geography.ts";
import type { PluginContext } from "../../core/plugin.ts";

const FILES = "https://lehd.ces.census.gov/data/lodes/LODES8";
/** All private jobs. Federal jobs are missing before 2010. */
const TYPE = "JT02";

/** `states` is the state and every one it touches, so jobs just over the border count. */
export type Source = Pick<PluginContext, "query" | "rawDir" | "force"> & { states: string[] };

const csv = (paths: string[]): string => `read_csv([${paths.map(lit).join(", ")}], all_varchar = true, union_by_name = true)`;

async function fetchAll(files: string[], { rawDir, force }: Source): Promise<string[]> {
  const paths: string[] = [];
  for (const f of files) paths.push(await download(`${FILES}/${f}`, `${rawDir}/${f.split("/").at(-1)}`, force));
  return paths;
}

const crosswalk = (states: string[], source: Source): Promise<string[]> => fetchAll(states.map((s) => `${s}/${s}_xwalk.csv.gz`), source);

/** Average yearly jobs by block of work. `steady` drops blocks whose average differs by that many jobs from the other years given. */
export async function jobsByPlace(years: number[], source: Source, steady?: { jobs: number; years: number[] }): Promise<Amount[]> {
  const states = source.states.map((s) => s.toLowerCase());
  const blocks = await crosswalk(states, source);
  const load = async (list: number[]) => `(SELECT w_geocode AS block, sum(C000::DOUBLE) / ${list.length} AS jobs FROM ${csv(
    await fetchAll(list.flatMap((y) => states.map((s) => `${s}/wac/${s}_wac_S000_${TYPE}_${y}.csv.gz`)), source))} GROUP BY 1)`;
  const stable = steady ? `LEFT JOIN ${await load(steady.years)} o USING (block) WHERE abs(j.jobs - coalesce(o.jobs, 0)) < ${steady.jobs}` : "";
  return source.query<Amount>(`
    SELECT x.blklatdd::DOUBLE AS lat, x.blklondd::DOUBLE AS lon, j.jobs AS value
    FROM ${await load(years)} j JOIN ${csv(blocks)} x ON x.tabblk2020 = j.block ${stable} ORDER BY j.block`);
}
