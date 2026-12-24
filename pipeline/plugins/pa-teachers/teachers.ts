import { table } from "../../pennsylvania/files.ts";

type Rows = (string | null)[][];

const number = (raw: string | null | undefined): number | null => {
  const n = Number(raw ?? NaN); // "DNR" means the district didn't report
  return Number.isFinite(n) ? n : null;
};

export interface Staff { teachers: number; pay: number | null; experience: number | null }

/** Full-time classroom teachers by state number (AUN): how many, average salary and average years in education. */
export function parseStaff(rows: Rows): Map<string, Staff> {
  const t = table(rows);
  const [aun, type, count, pay, years] = [t.column("AUN"), t.column("LEA Type", "LEA TYPE"), t.column("CT"), t.column("Sal-CT"), t.column("Svc-CT", "Svc-Ct")];
  return new Map(t.lines.filter((r) => r[type] === "SD").map((r) => [r[aun]!, { teachers: number(r[count]) ?? 0, pay: number(r[pay]) || null, experience: number(r[years]) }]));
}

export interface Turnover { teachers: number; left: number }

/** Teachers one fall, and how many weren't working for the district the next. Someone who changed jobs inside the district hasn't left. */
export function parseTurnover(rows: Rows): Map<string, Turnover> {
  const [header, ...lines] = rows;
  const at = (name: string): number => {
    const i = header!.findIndex((h) => h?.trim() === name);
    if (i < 0) throw new Error(`teacher retention file has no column "${name}"`);
    return i;
  };
  const [aun, type, size] = [at("DISTRICT_KEY"), at("ORG_TYPE_LONG"), at("GROUP_SIZE")];
  // Blank cells are zeros: the five outcomes add up to the group size.
  const gone = ["N NEW LEA CT", "N NEW LEA NOT CT", "N EXITED ED"].map(at);
  return new Map(lines.filter((r) => r[type]?.trim() === "SD").map((r) => [r[aun]!, { teachers: Number(r[size]), left: gone.reduce((s, i) => s + Number(r[i] ?? 0), 0) }]));
}

/** The middle of three yearly rates, so one odd year doesn't count. Empty unless every year is there. */
export function middleRate(years: (Turnover | undefined)[]): number | null {
  const rates = years.flatMap((t) => (t?.teachers ? [t.left / t.teachers] : [])).sort((a, b) => a - b);
  return rates.length === years.length ? rates[Math.floor(rates.length / 2)]! : null;
}
