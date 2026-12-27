/** Four-year high school graduation rates by school district. See docs/data-sources.md. */
import { STATE, type Observation } from "../../../shared/types.ts";
import { download } from "../../core/download.ts";
import type { PluginContext, SourcePlugin } from "../../core/plugin.ts";
import { districtIds, FILES_URL, LICENSE, NOTICE, required } from "../../pennsylvania/files.ts";
import { graduationRate, parseCohorts } from "./graduation.ts";

// Files go back to 2011. Starting in 2015 gives the same ten years as the test scores.
const YEARS = [2015, 2025] as const;

// Rates at least 25 points below both the year before and the year after, in classes of 100 or more. Almost certainly
// filing mistakes (Easton's 2015 file has 78 graduates of 673 students), so they're left blank.
const MISREPORTED = new Set([
  "2015|120483302", // Easton Area
  "2015|121136603", // Panther Valley
  "2016|104435603", // Sharon City
  "2018|125231232", // Chester-Upland
]);

async function collect(ctx: PluginContext): Promise<Observation[]> {
  const geoIds = await districtIds(ctx);
  const out: Observation[] = [];
  for (let year = YEARS[0]; year <= YEARS[1]; year++) {
    const file = `${year - 1}-${year} pennsylvania 4-year cohort ${year <= 2016 ? "grad" : "graduation"} rates.xlsx`;
    const path = await download(`${FILES_URL}/cohort-graduation-rates/${encodeURIComponent(file)}`, `${ctx.rawDir}/${year}.xlsx`, ctx.force);
    const cohorts = parseCohorts(await ctx.readSheet(path, { sheet: "Grad Rate by LEA" }));
    const everyone = { graduates: 0, students: 0 };
    for (const [aun, cohort] of cohorts) {
      if (MISREPORTED.has(`${year}|${aun}`)) continue;
      out.push({ geoId: required(geoIds, aun), signal: "graduation_rate", period: String(year), ...graduationRate(cohort) });
      everyone.graduates += cohort.graduates;
      everyone.students += cohort.students;
    }
    // All districts combined, without charter schools, to match the test scores.
    out.push({ geoId: STATE, signal: "graduation_rate", period: String(year), ...graduationRate(everyone) });
  }
  return out;
}

export default {
  id: "pa-graduation",
  name: "Four-year graduation rates",
  publisher: "Pennsylvania Department of Education",
  url: "https://www.pa.gov/agencies/education/data-and-reporting/high-school-graduation",
  license: LICENSE,
  notice: NOTICE,
  cadence: "yearly",
  states: ["42"],
  geoLevel: "district",
  signals: [{
    id: "graduation_rate",
    label: "Graduation rate",
    description: "Share of students who graduated within four years of starting ninth grade. Most districts are above 85%, so small differences say little. Charter schools aren't included.",
    unit: "share",
    change: "points",
  }],
  collect,
} satisfies SourcePlugin;
