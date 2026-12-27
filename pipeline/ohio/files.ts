/** Shared by the plugins that read the Ohio Department of Education and Workforce's report card files. */
import { existsSync } from "node:fs";
import { downloadJson } from "../core/download.ts";
import type { PluginContext } from "../core/plugin.ts";

export const PAGE = "https://reportcard.education.ohio.gov/download";
export const PUBLISHER = "Ohio Department of Education and Workforce";
export const LICENSE = "Not to be sold or otherwise distributed for profit; district IDs from NCES through the Urban Institute Education Data Portal (ODC-By)";
export const NOTICE = "District IDs matched with the Urban Institute's Education Data Portal.";

// The federal school directory lists each district's state number (IRN) beside its Census GEOID.
const DIRECTORY = "https://educationdata.urban.org/api/v1/school-districts/ccd/directory/2022/?fips=39&per_page=2000";

/** Newbury, which joined West Geauga in 2020, so it isn't on today's map. */
const CLOSED = new Set(["047217"]);

/** Ohio's own district number, which some files write without its leading zeros. */
export const irn = (v: string | null | undefined): string => (v ?? "").replace(/\D/g, "").padStart(6, "0");

/** Finds the Census GEOID for a state number. Null for a district that has since closed; an unknown number stops the build. */
export async function districtIds({ rawDir, force }: Pick<PluginContext, "rawDir" | "force">): Promise<(number: string) => string | null> {
  const directory = (await downloadJson(DIRECTORY, `${rawDir}/directory_2022.json`, { force })) as { count: number; results: { leaid: string; state_leaid: string }[] };
  if (directory.results.length !== directory.count) throw new Error("the district directory is cut short");
  const geoIds = new Map(directory.results.map((r) => [irn(r.state_leaid), r.leaid]));
  return (number) => {
    if (CLOSED.has(number)) return null;
    const id = geoIds.get(number);
    if (!id) throw new Error(`no Census ID for Ohio district ${number}`);
    return id;
  };
}

/** The page makes a new link for each visit, so its files can't be fetched by address. `year` is the spring of the school year. */
export function saved(path: string, title: string, year: number): string {
  if (!existsSync(path)) throw new Error(`open ${PAGE}, download "${title}" for ${year - 1}-${year}, and save it as ${path}`);
  return path;
}

/** Added to anything built from 2026 tests. The files mark nine districts; docs/data-sources.md names them. */
export const UNDER_REVIEW = "Ohio is reviewing or has thrown out some 2026 test results in nine districts, including Cincinnati, Cleveland and Columbus, so their figures may change.";
