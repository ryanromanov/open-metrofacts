/** Teacher pay and experience by district, from Wisconsin's public staff reports. See docs/data-sources.md. */
import { STATE, type Observation } from "../../../shared/types.ts";
import { downloadJson } from "../../core/download.ts";
import type { PluginContext, SourcePlugin } from "../../core/plugin.ts";
import { districtIds, enrollment, LATEST, LICENSE, NOTICE, PUBLISHER } from "../../wisconsin/files.ts";
import { readTeachers, stateAverage } from "./teachers.ts";

const PAGE = "https://publicstaffreports.dpi.wi.gov/PubStaffReport/Public/PublicReport";
/** Spring of the first and last school years. The state's reports start with the first. */
const YEARS = [2017, LATEST];

async function collect(ctx: PluginContext): Promise<Observation[]> {
  const idOf = await districtIds(ctx);
  const out: Observation[] = [];
  for (const spring of YEARS) {
    // District averages only. The state's other staff reports name people, and aren't used.
    const report = await downloadJson(`${PAGE}/GetPublicTeacherSalaryReport`, `${ctx.rawDir}/${spring}.json`, { force: ctx.force, post: { selectedYear: spring } });
    const found = readTeachers(report, spring);
    const students = await enrollment(ctx, spring);
    const period = String(spring - 1);
    for (const signal of ["teacher_pay", "teacher_experience"] as const) {
      if (signal === "teacher_experience" && spring !== LATEST) continue;
      out.push({ geoId: STATE, signal, period, value: stateAverage(found, students, signal), moe: null });
      for (const [number, t] of found) {
        const geoId = idOf(number);
        if (geoId) out.push({ geoId, signal, period, value: t[signal], moe: null });
      }
    }
  }
  return out;
}

export default {
  id: "wi-teachers",
  name: "Public teacher salary report",
  publisher: PUBLISHER,
  url: `${PAGE}/TeacherSalaryReport`,
  license: LICENSE,
  notice: NOTICE,
  cadence: "yearly",
  states: ["55"],
  geoLevel: "district",
  signals: [
    {
      id: "teacher_pay",
      label: "Teacher pay",
      description: "Average salary of the district's full-time teachers. It depends a lot on how long they've been teaching, so a district with many new teachers can look low.",
      unit: "usd",
      average: "mean",
      change: "percent",
    },
    {
      id: "teacher_experience",
      label: "Teacher experience in years",
      description: "How many years the district's full-time teachers have worked in education, on average.",
      unit: "rate",
      average: "mean",
    },
  ],
  collect,
} satisfies SourcePlugin;
