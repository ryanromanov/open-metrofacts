/** Teacher pay, experience and turnover by district. See docs/data-sources.md. */
import { STATE, type Observation } from "../../../shared/types.ts";
import { download } from "../../core/download.ts";
import type { PluginContext, SourcePlugin } from "../../core/plugin.ts";
import { districtIds, FILES_URL, LICENSE, NOTICE, required } from "../../pennsylvania/files.ts";
import { middleRate, parseStaff, parseTurnover, type Turnover } from "./teachers.ts";

const FOLDER = `${FILES_URL}/professional-and-support-personnel`;
// Only the summaries. The state also lists every teacher by name, which we never download.
// A year here is the fall the school year starts.
const STAFF: Record<string, string> = {
  2014: "prof-staff-summary/2014-15%20professional%20staff%20summary%20report.xlsx",
  2024: "prof-staff-summary/2024-25%20professional%20staff%20summary%20report.xlsx",
};
/** By the fall when teachers were counted again. Three years, because one can be thrown off by chance or a filing mistake. */
const RETENTION: Record<string, string> = {
  2023: "2022-23-2023-24-retention-classroom-teachers.xlsx",
  2024: "2023-24-2024-25-retention-classroom-teachers.xlsx",
  2025: "2024-25-2025-26-retention-classroom-teachers.xlsx",
};

// 2014 salaries that can't be right: Brookville's is nearly double the years before and after, and Danville's jumps 84% in one year.
const MISREPORTED = new Set(["2014|106330803", "2014|116471803"]);

async function collect(ctx: PluginContext): Promise<Observation[]> {
  const geoIds = await districtIds(ctx);
  const out: Observation[] = [];
  const add = (geoId: string, signal: string, period: string, value: number | null) => out.push({ geoId, signal, period, value, moe: null });

  for (const [period, file] of Object.entries(STAFF)) {
    const path = await download(`${FOLDER}/${file}`, `${ctx.rawDir}/staff_${period}.xlsx`, ctx.force);
    const staff = parseStaff(await ctx.readSheet(path, { sheet: "LEA_Averages", lastColumn: "AZ" }));
    for (const [signal, of] of [["teacher_pay", "pay"], ["teacher_experience", "experience"]] as const) {
      let sum = 0;
      let teachers = 0;
      for (const [aun, s] of staff) {
        if (signal === "teacher_pay" && MISREPORTED.has(`${period}|${aun}`)) continue;
        add(required(geoIds, aun), signal, period, s[of]);
        if (s[of] === null) continue;
        sum += s[of] * s.teachers;
        teachers += s.teachers;
      }
      add(STATE, signal, period, sum / teachers);
    }
  }

  const yearly: Map<string, Turnover>[] = [];
  for (const [period, file] of Object.entries(RETENTION)) {
    const path = await download(`${FOLDER}/${file}`, `${ctx.rawDir}/retention_${period}.xlsx`, ctx.force);
    const found = parseTurnover(await ctx.readSheet(path, { sheet: "All" }));
    const all = [...found.values()];
    yearly.push(found.set(STATE, { teachers: all.reduce((s, t) => s + t.teachers, 0), left: all.reduce((s, t) => s + t.left, 0) }));
  }
  const latest = Object.keys(RETENTION).at(-1)!;
  for (const aun of yearly.at(-1)!.keys()) {
    add(aun === STATE ? STATE : required(geoIds, aun), "teacher_turnover", latest, middleRate(yearly.map((y) => y.get(aun))));
  }
  return out;
}

export default {
  id: "pa-teachers",
  name: "Professional staff summaries and teacher retention",
  publisher: "Pennsylvania Department of Education",
  url: "https://www.pa.gov/agencies/education/data-and-reporting/school-staff/professional-and-support-personnel",
  license: LICENSE,
  notice: NOTICE,
  cadence: "yearly",
  states: ["42"],
  geoLevel: "district",
  signals: [
    {
      id: "teacher_pay",
      label: "Teacher pay",
      description: "Average salary of the district's full-time classroom teachers. It depends a lot on how long they've been teaching, so a district with many new teachers can look low.",
      unit: "usd",
      average: "mean",
      change: "percent",
    },
    {
      id: "teacher_experience",
      label: "Teacher experience in years",
      description: "How many years the district's full-time classroom teachers have worked in education, on average.",
      unit: "rate",
      average: "mean",
    },
    {
      id: "teacher_turnover",
      label: "Teachers who leave each year",
      description: "Share of classroom teachers no longer working for the district a year later: the middle of the last three years. It counts retirements and moves to other districts, and leaves out teachers who took another job in the same district. The state doesn't say why people left.",
      unit: "share",
      average: "median",
    },
  ],
  collect,
} satisfies SourcePlugin;
