import { STATE } from "../../../shared/types.ts";

const HEADINGS = {
  district: "District Code", growth: "Growth Score", growthEnglish: "State ELA Growth Score", growthMath: "State Mathematics Growth Score",
  ap: "Rate of AP or IB Course Completers", credit: "Rate of Dual Enrollment Course Completers",
  stateAp: "State Rate of AP or IB Course Completers", stateCredit: "State Rate of Dual Enrollment Course Completers",
};

export interface Card { growth: number | null; ap: number | null; credit: number | null }

/** Each district's report card, by its state number, and the state's own figures. "NA" and "*" mean there's no figure. */
export function readCards(rows: (string | null)[][]): Map<string, Card> {
  const at = Object.fromEntries(Object.entries(HEADINGS).map(([key, name]) => {
    const found = rows[0]!.flatMap((h, i) => (h?.replace(/\s+/g, " ").trim() === name ? [i] : []));
    if (found.length !== 1) throw new Error(`Wisconsin's report cards: expected one column named ${name}, found ${found.length}`);
    return [key, found[0]!];
  })) as Record<keyof typeof HEADINGS, number>;
  const out = new Map<string, Card>();
  for (const r of rows.slice(1)) {
    const cell = (key: keyof typeof HEADINGS, most: number): number | null => {
      const v = r[at[key]]?.trim() ?? "";
      if (v === "" || v === "NA" || v === "*") return null;
      const n = Number(v);
      if (!(n >= 0 && n <= most)) throw new Error(`Wisconsin's report cards: "${v}" isn't a ${HEADINGS[key]}`);
      return n;
    };
    const number = (r[at.district] ?? "").trim().padStart(4, "0");
    if (out.has(number)) throw new Error(`Wisconsin's report cards list district ${number} twice`);
    out.set(number, { growth: cell("growth", 100), ap: cell("ap", 1), credit: cell("credit", 1) });
    const [english, math] = [cell("growthEnglish", 100), cell("growthMath", 100)];
    if (!out.has(STATE) && english !== null && math !== null) out.set(STATE, { growth: (english + math) / 2, ap: cell("stateAp", 1), credit: cell("stateCredit", 1) });
  }
  if (out.size < 400 || !out.has(STATE)) throw new Error("Wisconsin's report cards are missing districts or the state");
  return out;
}
