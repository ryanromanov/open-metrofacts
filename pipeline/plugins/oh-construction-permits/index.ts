/** Likely housing projects from Ohio's construction stormwater permits. Shown as dots, never scored. See docs/data-sources.md. */
import { rm } from "node:fs/promises";
import type { MapPoint } from "../../../shared/types.ts";
import { downloadJson } from "../../core/download.ts";
import type { PluginContext, SourcePlugin } from "../../core/plugin.ts";
import { housingProjects } from "../../housing/projects.ts";
import { projectsFrom, type Row } from "./permits.ts";
import { PLACES } from "./places.ts";

const MAP = "https://geo.epa.ohio.gov/arcgis/rest/services/SurfaceWater/NPDES/MapServer";
const LAYERS = { active: 3, inactive: 4 };
const PER_PAGE = 4000;
// Only these. The map also lists a contact person and phone number for each permit, which we never request.
const FIELDS = "ohio_epa_no,facility_name,issue_date,permit_status";

interface Page { features?: { attributes: Omit<Row, "x" | "y">; geometry?: { x: number; y: number } }[]; exceededTransferLimit?: boolean }

async function load({ rawDir, force }: PluginContext): Promise<Row[]> {
  const out: Row[] = [];
  for (const [name, layer] of Object.entries(LAYERS)) {
    for (let page = 0, more = true; more; page++) {
      const query = new URLSearchParams({
        where: "1=1", outFields: FIELDS, orderByFields: "objectid", resultOffset: String(page * PER_PAGE), resultRecordCount: String(PER_PAGE), outSR: "4326", f: "json",
      });
      const dest = `${rawDir}/${name}_${page}.json`;
      const { features, exceededTransferLimit } = (await downloadJson(`${MAP}/${layer}/query?${query}`, dest, { force })) as Page;
      if (!features) {
        await rm(dest); // The server reports errors as ordinary replies, so don't keep one.
        throw new Error(`Ohio construction permits: no ${name} permits in the reply`);
      }
      // Closed permits often have no location, but still show when a project began.
      for (const { attributes, geometry } of features) out.push({ ...attributes, x: geometry?.x ?? null, y: geometry?.y ?? null });
      more = exceededTransferLimit === true;
    }
  }
  if (out.length < 40_000) throw new Error("Ohio construction permits: far fewer than expected; has the map changed?");
  return out;
}

export default {
  id: "oh-construction-permits",
  name: "Construction stormwater permits",
  publisher: "Ohio EPA, Division of Surface Water",
  url: MAP,
  license: "Free to use with credit to Ohio EPA, Division of Surface Water",
  cadence: "weekly",
  states: ["39"],
  geoLevel: "point",
  signals: [],
  collect: async () => [],
  points: {
    layer: {
      id: "housing_projects",
      label: "Likely housing projects",
      description: "Projects from the last five years whose names suggest new homes. They come from permits that larger building sites need before moving earth, and leave out permits listed as revoked or withdrawn. We go by name alone, so many housing projects are missing and a few dots may be something else. If a name might belong to a private person, a plain label such as \"Private subdivision\" replaces it, and house numbers are left out when the place might be one family's home. A permit doesn't say how many homes are planned, or that they were or will be built. Dots aren't part of any score.",
      dateLabel: "Permit first issued",
    },
    collect: async (ctx: PluginContext): Promise<MapPoint[]> => {
      const { permits, facilities } = projectsFrom(await load(ctx));
      return housingProjects(permits, facilities, 5, PLACES);
    },
  },
} satisfies SourcePlugin;
