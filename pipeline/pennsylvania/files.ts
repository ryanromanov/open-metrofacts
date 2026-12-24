/** Shared by the plugins that read the Pennsylvania Department of Education's Excel files. */
import { downloadJson } from "../core/download.ts";
import type { PluginContext } from "../core/plugin.ts";

export const FILES_URL = "https://www.pa.gov/content/dam/copapwp-pagov/en/education/documents/data-and-reporting";
export const LICENSE = "Copyright Commonwealth of Pennsylvania; district IDs from NCES through the Urban Institute Education Data Portal (ODC-By)";
export const NOTICE = "District IDs matched with the Urban Institute's Education Data Portal.";

// The federal school directory lists each district's state number (AUN) beside its Census GEOID.
const DIRECTORY = "https://educationdata.urban.org/api/v1/school-districts/ccd/directory/2022/?fips=42";

/** Census GEOID by state number (AUN), for the 500 regular school districts. Charter and technical schools are left out. */
export async function districtIds({ state, rawDir, force }: Pick<PluginContext, "state" | "rawDir" | "force">): Promise<Map<string, string>> {
  if (state.fips !== "42") throw new Error("this source only covers Pennsylvania");
  const directory = (await downloadJson(DIRECTORY, `${rawDir}/directory_2022.json`, { force })) as {
    next: string | null; results: { leaid: string; state_leaid: string; agency_type: number }[];
  };
  if (directory.next) throw new Error("the district directory now spans several pages");
  return new Map(directory.results.filter((r) => r.agency_type === 1).map((r) => [r.state_leaid.replace("PA-", ""), r.leaid]));
}

/** For files that list only school districts, so an unknown number means something changed. */
export function required(geoIds: Map<string, string>, aun: string): string {
  const id = geoIds.get(aun);
  if (!id) throw new Error(`no Census ID for Pennsylvania district ${aun}`);
  return id;
}

/** Split a sheet at its header row, which some years put under a title. Columns are found by any of their names. */
export function table(rows: (string | null)[][]): { lines: (string | null)[][]; column(...names: string[]): number; has(name: string): boolean } {
  const top = rows.findIndex((r) => r.some((c) => c?.trim() === "AUN"));
  const header = (rows[top] ?? []).map((c) => c?.replace(/\s+/g, " ").trim());
  return {
    lines: rows.slice(top + 1),
    has: (name) => header.includes(name),
    column: (...names) => {
      const i = header.findIndex((h) => h !== undefined && names.includes(h));
      if (i < 0) throw new Error(`file has no column "${names[0]}"`);
      return i;
    },
  };
}
