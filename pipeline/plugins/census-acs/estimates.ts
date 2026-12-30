/** Parsing and margin-of-error math for ACS API responses. MOEs are at 90% confidence. */

export interface Estimate {
  value: number | null;
  moe: number | null;
  /** The real value is over this one. */
  atLeast?: true;
}

// The Census reports a median above a limit only as the limit plus one. The limit for home values was lower until 2015.
const LIMITS: Record<string, number[]> = { B25077_001: [1_000_000, 2_000_000], B19013_001: [250_000], B25103_001: [10_000] };

function limited(column: string, e: Estimate): Estimate {
  return e.value !== null && LIMITS[column]?.includes(e.value - 1) ? { value: e.value - 1, moe: null, atLeast: true } : e;
}

/** GEOID -> column such as "B19013_001" -> estimate. */
export type Table = Map<string, Record<string, Estimate>>;

// Large negative codes mean "not available"...
const CODE_CEILING = -100_000_000;
// ...except this one in a margin column: the estimate is controlled, so its sampling error is zero.
const CONTROLLED = -555_555_555;

function num(raw: string | null | undefined): number | null {
  if (raw == null || raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > CODE_CEILING ? n : null;
}

/** API responses are rows of strings under a header row, with the geography codes in the last columns. */
export function parseTable(json: unknown, columns: string[]): Table {
  const [header, ...lines] = json as (string | null)[][];
  const at = (name: string): number => {
    const i = header?.indexOf(name) ?? -1;
    if (i < 0) throw new Error(`ACS response has no column ${name}`);
    return i;
  };
  const cols = columns.map((c) => [c, at(`${c}E`), at(`${c}M`)] as const);
  const state = at("state");
  const district = header!.findIndex((h) => h?.startsWith("school district ("));
  return new Map(lines.map((line) => [
    `${line[state]}${district < 0 ? "" : line[district]}`,
    Object.fromEntries(cols.map(([c, e, m]) => [c, limited(c, { value: num(line[e]), moe: Number(line[m]) === CONTROLLED ? 0 : num(line[m]) })])),
  ]));
}

export function sum(parts: Estimate[]): Estimate {
  if (parts.some((p) => p.value === null)) return { value: null, moe: null };
  return {
    value: parts.reduce((s, p) => s + p.value!, 0),
    moe: parts.some((p) => p.moe === null) ? null : Math.hypot(...parts.map((p) => p.moe!)),
    ...(parts.some((p) => p.atLeast) && { atLeast: true as const }),
  };
}

/** A median tax bill, or another estimate where the median is only known to be over the limit. */
export function knownOr(median: Estimate, other: Estimate): Estimate {
  return median.value === null || median.atLeast ? other : median;
}

/** Level monthly payment on a fixed-rate loan, per dollar borrowed. */
export function paymentPerDollar(yearlyRate: number, years: number): number {
  const r = yearlyRate / 12;
  return r / (1 - (1 + r) ** (-12 * years));
}

/** Mortgage payment for the full price plus a twelfth of the yearly property tax. */
export function monthlyCost(price: Estimate, yearlyTax: Estimate, yearlyRate: number, years: number): Estimate {
  const scale = (e: Estimate, f: number): Estimate => ({ ...e, value: e.value === null ? null : e.value * f, moe: e.moe === null ? null : e.moe * f });
  return sum([scale(price, paymentPerDollar(yearlyRate, years)), scale(yearlyTax, 1 / 12)]);
}

/** One amount per unit of another that doesn't contain it. */
export function per(part: Estimate, base: Estimate): Estimate {
  if (part.value === null || !base.value) return { value: null, moe: null };
  const r = part.value / base.value;
  return { value: r, moe: part.moe === null || base.moe === null ? null : Math.hypot(part.moe, r * base.moe) / base.value };
}

/** Census Bureau formula for a proportion, falling back to the ratio formula when it goes negative. */
export function ratio(part: Estimate, whole: Estimate): Estimate {
  if (part.value === null || !whole.value) return { value: null, moe: null };
  const p = part.value / whole.value;
  if (part.moe === null || whole.moe === null) return { value: p, moe: null };
  const a = part.moe ** 2;
  const b = (p * whole.moe) ** 2;
  return { value: p, moe: Math.sqrt(a >= b ? a - b : a + b) / whole.value };
}
