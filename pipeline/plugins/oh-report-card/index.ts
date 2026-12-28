/** Ohio's school report cards: graduation, growth, college, courses, teachers, absence and enrollment. See docs/data-sources.md. */
import { STATE, type Observation } from "../../../shared/types.ts";
import type { PluginContext, SourcePlugin } from "../../core/plugin.ts";
import { districtIds, LICENSE, NOTICE, PAGE, PUBLISHER, saved, UNDER_REVIEW } from "../../ohio/files.ts";
import { absence, college, enrollment, graduation, growth, readiness, teacherExperience, teacherPay, type Result } from "./files.ts";

/** Spring of the first and last school years used. Files between them exist but aren't needed. */
const FIRST = 2018;
const LAST = 2026;

/** Average experience that can't be right in the last file: Cincinnati's jumps from 15 to 26 years at once, Minerva's 31 was 5 in 2020, and Jefferson Township's went from 14 to 25 in a year while its pay fell. */
const MISREPORTED = ["043752", "049890", "048686"];

async function collect({ rawDir, force, readSheet }: PluginContext): Promise<Observation[]> {
  const geoIdOf = await districtIds({ rawDir, force });
  const read = (file: string, title: string, year: number, sheet: string) =>
    readSheet(saved(`${rawDir}/${file}_${year}.xlsx`, title, year), { sheet, lastColumn: "GZ" });
  const out: Observation[] = [];
  const add = (signal: string, period: number, { districts, state }: Result) => {
    out.push({ geoId: STATE, signal, period: String(period), ...state });
    for (const [number, amount] of districts) {
      const geoId = geoIdOf(number);
      if (geoId) out.push({ geoId, signal, period: String(period), ...amount });
    }
  };

  // A class is named for the year it should have graduated. Everything else goes by the fall the school year starts.
  for (const [year, rates, staff] of [[FIRST, "Four Year Graduation", "DISTRICT_Educator_Measures"], [LAST, "Graduation Component", "District_Educator_Measures"]] as const) {
    add("graduation_rate", year - 1, graduation(await read("graduation", "District Graduation Rates", year, rates), year));
    add("enrollment", year - 1, enrollment(await read("enrollment", "District Enrollment", year, "Enrollment_by_Grade")));
    const teachers = await read("teachers", "District Teacher Information", year, staff);
    add("teacher_pay", year - 1, teacherPay(teachers));
    if (year === LAST) add("teacher_experience", year - 1, teacherExperience(teachers, MISREPORTED));
  }
  add("student_growth", LAST - 1, growth(await read("growth", "District Value Added Data", LAST, "OVERALL_VA_3_YEAR_GAINS")));
  add("college_going", LAST - 3, college(await read("college", "District College Readiness Data", LAST, "Post High School"), LAST));
  const title = "District College, Career, Workforce and Military Readiness Data";
  const { ap, credit } = readiness(await read("readiness", title, LAST, "Overview"), await read("readiness", title, LAST, "Additional Details"));
  add("took_ap", LAST - 1, ap);
  add("took_college_credit", LAST - 1, credit);
  add("chronic_absence", LAST - 1, absence(await read("details", "District Details Data", LAST, "District_Details")));
  return out;
}

export default {
  id: "oh-report-card",
  name: "Ohio School Report Cards, district files",
  publisher: PUBLISHER,
  url: PAGE,
  license: LICENSE,
  notice: NOTICE,
  cadence: "yearly",
  states: ["39"],
  geoLevel: "district",
  signals: [
    {
      id: "student_growth",
      label: "Student growth score",
      description: `Whether students progressed more or less than expected from their own past scores. 0 means as expected, above 0 means more and below 0 means less. Most districts fall between -10 and 10. It's the state's "effect size" over three years, times 100. It's less tied to family income than test scores are, but not free of it. ${UNDER_REVIEW}`,
      unit: "rate",
      average: "mean",
    },
    {
      id: "graduation_rate",
      label: "Graduation rate",
      description: "Share of students who graduated within four years of starting ninth grade. Most districts are above 90%, so small differences say little. Charter schools aren't included in a district's figure.",
      unit: "share",
      change: "points",
    },
    {
      id: "college_going",
      label: "Students who went to college",
      description: "Share of the class of 2023 who enrolled in college within two years. It counts everyone who started ninth grade with the class, including students who didn't graduate. It's closely tied to family income, so it says as much about who lives there as about the school. Not going to college isn't a failure: many graduates go straight to work or the military.",
      unit: "share",
    },
    {
      id: "took_ap",
      label: "Students who took an AP test",
      description: "Share of the class of 2025 who took at least one Advanced Placement test in high school, whatever their score. Some schools offer college-credit classes instead, so look at both. The state lists 0% for about a third of districts. Some may offer no AP classes, but we can't rule out missing reports.",
      unit: "share",
    },
    {
      id: "took_college_credit",
      label: "Students with 12 or more college credits",
      description: "Share of the class of 2025 who earned at least 12 college credits in high school, which is about four classes. Students who took fewer aren't counted. Some schools offer AP instead, so look at both.",
      unit: "share",
    },
    {
      id: "teacher_pay",
      label: "Teacher pay",
      description: "Average salary of the district's teachers. It depends a lot on how long they've been teaching, so a district with many new teachers can look low. Some districts' averages jump sharply in a single year. That can be a new contract or a reporting mistake, so be careful with big changes.",
      unit: "usd",
      average: "mean",
      change: "percent",
    },
    {
      id: "teacher_experience",
      label: "Teacher experience in years",
      description: "How many years the district's teachers have been teaching, on average. The state rounds it to whole years.",
      unit: "rate",
      average: "mean",
    },
    {
      id: "chronic_absence",
      label: "Students who miss a lot of school",
      description: "Share of students who missed at least a tenth of the school year, for any reason. The state calls this chronic absenteeism. Lower is better. It's closely tied to family income.",
      unit: "share",
    },
    {
      id: "enrollment",
      label: "Students enrolled",
      description: "Kindergarten to 12th grade students on the district's report card. Students who live there but attend charter or private schools aren't counted, so a drop can mean families switched schools rather than moved away. The state hides grades with fewer than 10 students, and we count those as 5.",
      unit: "count",
      change: "percent",
    },
  ],
  collect,
} satisfies SourcePlugin;
