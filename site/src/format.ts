import type { Metric, SignalDef, Weight } from "../../shared/types.ts";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const count = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

export function value(signal: SignalDef, v: number | null | undefined): string {
  if (v == null) return "No data";
  if (signal.unit === "usd") return usd.format(v);
  if (signal.unit === "share") return `${(v * 100).toFixed(1)}%`;
  if (signal.unit === "rate") return v.toFixed(1);
  return count.format(v);
}

/** A district's latest value on a signal, saying so when the source only gives a lower limit. */
export function latest(signal: SignalDef, m: Metric | undefined): string {
  // A signal without an average is built from several numbers, so it has no published limit to be over.
  return `${m?.atLeast ? (signal.average ? "Over " : "At least ") : ""}${value(signal, m?.latest)}`;
}

const MARKS = { mean: "*", median: "**" };
/** A signal's name with its mark for mean or median. For headings and menus, not sentences. */
export const title = (s: SignalDef): string => `${s.label}${s.average ? MARKS[s.average] : ""}`;

/** What each mark means. */
export const NOTES = {
  mean: "* Mean",
  median: "** Median",
};

/** What a scoring weight rewards, e.g. "Lower home value". */
export function rewards(signal: SignalDef, w: Weight): string {
  const label = signal.label[0]!.toLowerCase() + signal.label.slice(1);
  return w.measure === "level"
    ? `${w.weight < 0 ? "Lower" : "Higher"} ${label}`
    : `${w.weight < 0 ? "Decline" : "Growth"} in ${label}`;
}

const SMALL = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
/** A count that starts a sentence: "Six districts", "12 districts". */
export const counted = (n: number, thing: string): string => `${SMALL[n] ?? n} ${thing}${n === 1 ? "" : "s"}`;

/** A link that starts an email about what someone was looking at. */
export const feedback = (email: string, about: string): string => `mailto:${email}?subject=${encodeURIComponent(`Feedback: ${about}`)}`;

export const plural = (n: number, thing: string): string => `${n} ${thing}${n === 1 ? "" : "s"}`;

export const list = (items: string[]): string => new Intl.ListFormat("en-US").format(items);
export const listOr = (items: string[]): string => new Intl.ListFormat("en-US", { type: "disjunction" }).format(items);

/** One sentence comparing the district's change with the state's. */
export function changeText(signal: SignalDef, m: Metric, periods: string[], state: string): string {
  if (m.changeVsState === null) return "";
  const plain = signal.unit === "rate";
  const scale = plain ? 1 : 100;
  const amount = (n: number) => `${(Math.abs(n) * scale).toFixed(1)}${plain ? "" : signal.change === "points" ? " points" : "%"}`;
  const own = `${m.change! < 0 ? "Down" : "Up"} ${amount(m.change!)} from ${periods[0]} to ${periods.at(-1)}${signal.unit === "usd" ? " after inflation" : ""}`;
  if (m.uncertain) return `${own}. Too close to ${state}'s change to call: the difference is within the margin of error.`;
  // The gap between two percent changes is in points either way.
  const gap = `${(Math.abs(m.changeVsState) * scale).toFixed(1)}${plain ? "" : " points"} ${m.changeVsState < 0 ? "behind" : "ahead of"} ${state}`;
  return `${own}, ${gap}.`;
}

/** "2023-03-17" as "Mar 17, 2023", without shifting it to the reader's time zone. */
export const day = (iso: string): string => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "UTC" });
