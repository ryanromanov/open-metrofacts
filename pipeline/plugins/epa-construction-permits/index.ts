/** Likely housing projects from construction stormwater permits. Shown as dots, never scored. See docs/data-sources.md. */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import type { MapPoint } from "../../../shared/types.ts";
import { download } from "../../core/download.ts";
import type { PluginContext, SourcePlugin } from "../../core/plugin.ts";
import { housingProjects, isoDate, parseLine, type Facility, type Permit } from "../../housing/projects.ts";

const URL = "https://echo.epa.gov/files/echodownloads/npdes_downloads.zip";

/** Rows of one file in the zip whose permit number starts as asked, by column name. */
async function readRows(zip: string, file: string, idColumn: string, ids: RegExp): Promise<Record<string, string>[]> {
  const unzip = spawn("unzip", ["-p", zip, file], { stdio: ["ignore", "pipe", "inherit"] });
  const done = new Promise<void>((resolve, reject) => {
    unzip.on("error", reject);
    unzip.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`could not read ${file} from ${zip}`))));
  });
  unzip.stdout.setEncoding("latin1");
  const out: Record<string, string>[] = [];
  let header: string[] | null = null;
  for await (const line of createInterface({ input: unzip.stdout, crlfDelay: Infinity })) {
    if (!header) {
      header = parseLine(line);
      if (!header.includes(idColumn)) throw new Error(`${file} has no ${idColumn} column`);
      continue;
    }
    if (!ids.test(line)) continue;
    const values = parseLine(line);
    const row = Object.fromEntries(header.map((h, i) => [h, values[i] ?? ""]));
    if (ids.test(`"${row[idColumn]}`)) out.push(row);
  }
  await done;
  return out;
}

/** The national files hold about 600 MB of text, so the state's part is kept. No permit holder names: some are private people. */
async function load({ state, rawDir, force }: PluginContext): Promise<{ permits: Permit[]; facilities: Facility[] }> {
  const extract = `${rawDir}/${state.abbr}.json`;
  if (existsSync(extract) && !force) return JSON.parse(await readFile(extract, "utf8"));
  const zip = await download(URL, `${rawDir}/npdes_downloads.zip`, force);
  // Pennsylvania numbers its general and individual construction permits PAC and PAD.
  const ids = new RegExp(`"${state.abbr}[CD]\\d`);
  const [permits, facilities] = await Promise.all([
    readRows(zip, "ICIS_PERMITS.csv", "EXTERNAL_PERMIT_NMBR", ids),
    readRows(zip, "ICIS_FACILITIES.csv", "NPDES_ID", ids),
  ]);
  if (permits.length < 1000 || facilities.length < 1000) throw new Error("construction permits: far fewer rows than expected; has the file changed?");
  const found = {
    permits: permits.map((r) => ({
      id: r.EXTERNAL_PERMIT_NMBR!, version: Number(r.VERSION_NMBR), status: r.PERMIT_STATUS_CODE!, issued: isoDate(r.ORIGINAL_ISSUE_DATE || r.ISSUE_DATE || ""),
    })),
    facilities: facilities.map((r) => ({ id: r.NPDES_ID!, name: r.FACILITY_NAME!, lat: Number(r.GEOCODE_LATITUDE), lon: Number(r.GEOCODE_LONGITUDE) })),
  };
  await writeFile(extract, JSON.stringify(found));
  return found;
}

export default {
  id: "epa-construction-permits",
  name: "Construction stormwater permits",
  publisher: "U.S. Environmental Protection Agency, from state records",
  url: "https://echo.epa.gov/tools/data-downloads/icis-npdes-download-summary",
  license: "Public domain",
  cadence: "weekly",
  states: ["42"], // Ohio doesn't report these to the EPA; see oh-construction-permits
  geoLevel: "point",
  signals: [],
  collect: async () => [],
  points: {
    layer: {
      id: "housing_projects",
      label: "Likely housing projects",
      description: "Projects from the last five years whose names suggest new homes. They come from permits that larger building sites need before moving earth. We go by name alone, so many housing projects are missing and a few dots may be something else. If a name might belong to a private person, a plain label such as \"Private subdivision\" replaces it, and house numbers are left out when the place might be one family's home. A permit doesn't say how many homes are planned, or that they were or will be built. Dots aren't part of any score.",
      dateLabel: "Permit first issued",
    },
    collect: async (ctx: PluginContext): Promise<MapPoint[]> => {
      const { permits, facilities } = await load(ctx);
      return housingProjects(permits, facilities, 5);
    },
  },
} satisfies SourcePlugin;
