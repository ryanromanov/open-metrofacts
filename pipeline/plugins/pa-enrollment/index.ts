/** Public school enrollment by district. See docs/data-sources.md. */
import { STATE, type Observation } from "../../../shared/types.ts";
import { download } from "../../core/download.ts";
import type { PluginContext, SourcePlugin } from "../../core/plugin.ts";
import { districtIds, FILES_URL, LICENSE, NOTICE, required } from "../../pennsylvania/files.ts";
import { parseEnrollment } from "./enrollment.ts";

// Files go back further. Starting in 2015 gives the same ten years as the test scores.
const YEARS = [2015, 2025] as const;

// Bensalem's 2015 count is about 900 students below both neighboring years, and lists almost no kindergartners.
const MISREPORTED = new Set(["2015|122091002"]);

// Districts that added or dropped whole grades, with the first fall that compares fairly with today.
// Earlier counts are left out so a school moving isn't shown as families coming or going.
const COMPARABLE_FROM = new Map([
  ["103022503", 2022], // Duquesne brought back 7th grade in 2021 and 8th in 2022.
  ["103029803", 2016], // Wilkinsburg stopped teaching grades 7-12 in 2016.
]);

/** Counts are taken each October, so a year here means the school year that starts that fall. */
export async function enrollment(year: number, ctx: Pick<PluginContext, "rawDir" | "force" | "readSheet">): Promise<Map<string, number>> {
  const next = year === 2025 ? "2026" : String(year + 1).slice(2);
  const file = encodeURIComponent(`enrollment public schools ${year}-${next}.xlsx`);
  const path = await download(`${FILES_URL}/enrollment/public-school/${file}`, `${ctx.rawDir}/${year}.xlsx`, ctx.force);
  return parseEnrollment(await ctx.readSheet(path, { sheet: "LEA", lastColumn: "AF" }));
}

async function collect(ctx: PluginContext): Promise<Observation[]> {
  const geoIds = await districtIds(ctx);
  const out: Observation[] = [];
  for (let year = YEARS[0]; year <= YEARS[1]; year++) {
    let all = 0;
    for (const [aun, students] of await enrollment(year, ctx)) {
      all += students;
      if (MISREPORTED.has(`${year}|${aun}`) || year < (COMPARABLE_FROM.get(aun) ?? 0)) continue;
      out.push({ geoId: required(geoIds, aun), signal: "enrollment", period: String(year), value: students, moe: 0 });
    }
    out.push({ geoId: STATE, signal: "enrollment", period: String(year), value: all, moe: 0 });
  }
  return out;
}

export default {
  id: "pa-enrollment",
  name: "Public school enrollment",
  publisher: "Pennsylvania Department of Education",
  url: "https://www.pa.gov/agencies/education/data-and-reporting/enrollment",
  license: LICENSE,
  notice: NOTICE,
  cadence: "yearly",
  states: ["42"],
  geoLevel: "district",
  signals: [{
    id: "enrollment",
    label: "Students enrolled",
    description: "Kindergarten to 12th grade students in the district's own schools each October. Students who live there but attend charter or cyber schools aren't counted, so a drop can mean families switched schools rather than moved away.",
    unit: "count",
    change: "percent",
  }],
  collect,
} satisfies SourcePlugin;
