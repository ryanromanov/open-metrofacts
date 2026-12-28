import { STATE } from "../../../shared/types.ts";
import { ALL, amount, COUNTIES, complete, type Row } from "../../west-virginia/files.ts";

type IdOf = (number: string) => string | null;

/** Students from kindergarten up, by county, and all counties together. Charter schools are left out of both. */
function byCounty(rows: Row[], idOf: IdOf, what: string, of: (r: Row) => number): Map<string, number> {
  const out = new Map<string, number>([[STATE, 0]]);
  for (const r of rows) {
    const id = idOf(r[0]!.trim());
    if (!id || id === STATE) continue;
    const students = of(r);
    out.set(id, (out.get(id) ?? 0) + students);
    out.set(STATE, out.get(STATE)! + students);
  }
  return complete(out, what);
}

function column(header: Row, name: string): number {
  const found = header.flatMap((h, i) => (h?.trim() === name ? [i] : []));
  if (found.length !== 1) throw new Error(`expected one column named ${name}, found ${found.length}`);
  return found[0]!;
}

/** Recent files have a sheet of county totals. */
export function countyTotals(rows: Row[], idOf: IdOf): Map<string, number> {
  const at = rows.findIndex((r) => r[1]?.trim() === "Dist");
  if (at < 0) throw new Error("the county totals have no header");
  const [all, early] = [column(rows[at]!, "Total Head Count"), column(rows[at]!, "Pre-K")];
  const counties = rows.slice(at + 1).filter((r) => /^\d{3}$/.test(r[1]?.trim() ?? "")).map((r) => r.slice(1));
  const found = byCounty(counties, idOf, "West Virginia's county totals", (r) => amount(r[all - 1], r[1]!) - amount(r[early - 1], r[1]!));
  if (counties.filter((r) => idOf(r[0]!.trim()) && r[0]!.trim() !== ALL).length !== COUNTIES) throw new Error("the county totals list a county twice");
  return found;
}

/** Older files list only schools. A blank grade means the school doesn't teach it. */
export function schoolTotals(rows: Row[], idOf: IdOf): Map<string, number> {
  const [header, ...schools] = rows;
  const [all, early] = [column(header!, "Total"), column(header!, "PK")];
  // A few files also give a county's own total, which would count its students twice.
  return byCounty(schools.filter((r) => r[1]?.trim() !== ALL && /^\d{3}$/.test(r[0]?.trim() ?? "")), idOf, "West Virginia's school list", (r) => amount(r[all], r[4]!) - (r[early]?.trim() ? amount(r[early], r[4]!) : 0));
}
