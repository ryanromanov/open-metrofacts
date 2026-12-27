/** Student growth (PVAAS), college-going and advanced courses by school, combined into districts. See docs/data-sources.md. */
import { STATE, type Observation } from "../../../shared/types.ts";
import { download } from "../../core/download.ts";
import type { PluginContext, SourcePlugin } from "../../core/plugin.ts";
import { districtIds, LICENSE, NOTICE } from "../../pennsylvania/files.ts";
import { districtGrowth, type Growth } from "./growth.ts";
import { districtReadiness, READINESS, type Readiness } from "./readiness.ts";

const SITE = "https://futurereadypa.org/Home/DataFiles";
// File numbers on that page. Earlier years use another layout, and the 2020 file only repeats 2019.
const FILES: Record<string, { measures: number; schools: number }> = {
  2023: { measures: 44, schools: 45 },
  2024: { measures: 49, schools: 50 },
  2025: { measures: 60, schools: 58 },
};

async function collect(ctx: PluginContext): Promise<Observation[]> {
  const geoIds = await districtIds(ctx);
  const get = (id: number, name: string) => download(`https://futurereadypa.org/home/getdatafile?id=${id}`, `${ctx.rawDir}/${name}.xlsx`, ctx.force);
  const out: Observation[] = [];
  for (const [period, file] of Object.entries(FILES)) {
    const measures = await ctx.readSheet(await get(file.measures, `${period}_measures`), { sheet: "State Assessment Measures", lastColumn: "CZ" });
    const schools = await ctx.readSheet(await get(file.schools, `${period}_schools`), { sheet: "School Fast Facts" });
    const careers = await ctx.readSheet(await get(file.measures, `${period}_measures`), { sheet: "College Career Measures", lastColumn: "GZ" });
    const add = (name: string, found: Map<string, Growth>) => {
      const all: Growth = { points: 0, weight: 0 };
      const push = (geoId: string, g: Growth) => out.push(
        { geoId, signal: `${name}_points`, period, value: g.points, moe: null },
        { geoId, signal: `${name}_students`, period, value: g.weight, moe: null },
      );
      for (const [aun, g] of found) {
        const geoId = geoIds.get(aun);
        if (!geoId) continue; // charter or technical school
        push(geoId, g);
        all.points += g.points;
        all.weight += g.weight;
      }
      push(STATE, all);
    };
    add("growth", districtGrowth(measures, schools));
    for (const name of Object.keys(READINESS) as Readiness[]) add(name, districtReadiness(careers, schools, name));
  }
  return out;
}

const hidden = { description: "", unit: "count", hidden: true } as const;
const parts = (name: string, sumYears?: number) => [
  { id: `${name}_points`, label: `${name} total`, ...hidden, ...(sumYears && { sumYears }) },
  { id: `${name}_students`, label: `${name} weight`, ...hidden, ...(sumYears && { sumYears }) },
];

export default {
  id: "pa-school-growth",
  name: "Future Ready PA Index",
  publisher: "Pennsylvania Department of Education",
  url: SITE,
  license: LICENSE,
  notice: NOTICE,
  cadence: "yearly",
  states: ["42"],
  geoLevel: "district",
  signals: [...parts("growth", 3), ...parts("college", 3), ...parts("ap"), ...parts("credit")],
  derived: [{
    id: "student_growth",
    label: "Student growth score",
    description: "Whether students progressed more or less than expected from their own past scores, in reading and math. 75 means about as expected. The state's scale runs from 50 to 100 and shows how strong the evidence is, not how much students gained. This is the average across a district's schools, weighted by enrollment, over three years. It's less tied to family income than test scores are, but not free of it.",
    unit: "rate",
    average: "mean",
    numerator: "growth_points",
    denominator: "growth_students",
  }, {
    id: "college_going",
    label: "Graduates who went to college",
    description: "Share of high school graduates who enrolled in college within 16 months, for the classes of 2021 to 2023 together. It's closely tied to family income, so it says as much about who lives there as about the school. Not going to college isn't a failure: many graduates go straight to work or the military.",
    unit: "share",
    numerator: "college_points",
    denominator: "college_students",
  }, {
    id: "took_ap",
    label: "Seniors who took AP or IB",
    description: "Share of 12th graders in 2024-25 who took at least one Advanced Placement or International Baccalaureate course by the end of high school. It counts taking the course, not passing the exam. Some schools offer college-credit classes instead, so look at both.",
    unit: "share",
    numerator: "ap_points",
    denominator: "ap_students",
  }, {
    id: "took_college_credit",
    label: "Seniors who took college-credit classes",
    description: "Share of 12th graders in 2024-25 who took at least one class that also counts for college credit (dual enrollment) by the end of high school. Some schools offer AP instead, so look at both.",
    unit: "share",
    numerator: "credit_points",
    denominator: "credit_students",
  }],
  collect,
} satisfies SourcePlugin;
