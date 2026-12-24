import { STATE, type Observation } from "../../../shared/types.ts";

// Columns: 1 state, 3 county, 5 place code, 6 municipality code, then buildings, units and value
// for one-unit, two-unit, 3-4 unit and 5+ unit buildings starting at 17.
const UNITS = [18, 21, 24, 27];
const VALUES = [19, 22, 25, 28];

// The survey changed these towns' codes partway through. Mapped to the ones in the 2024 boundary file.
const RECODED: Record<string, string> = {
  "4200351794": "4200351696", // Mount Lebanon
  "4200359040": "4200359032", // Penn Hills
  "4206900140": "4206981668", // Abington, Lackawanna County
  "4200357200": "4200329732", // Glen Osborne
};

/**
 * Some counties report part of their towns as a single "unincorporated" line. Those lines count
 * toward the state but match no municipality, so the core marks the districts there as unknown.
 */
export function parsePermits(text: string, stateFips: string, period: string): Observation[] {
  // Files before 2007 have other columns and no Census town codes.
  if (!text.slice(0, 200).includes("FIPS MCD")) throw new Error(`permits ${period}: unknown file layout`);
  const totals = new Map<string, number[]>();
  const add = (geoId: string, amounts: number[]) =>
    totals.set(geoId, (totals.get(geoId) ?? amounts.map(() => 0)).map((v, i) => v + amounts[i]!));
  for (const line of text.split(/\r?\n/).slice(2)) {
    const f = line.split(",").map((v) => v.trim());
    if (f[1]?.padStart(2, "0") !== stateFips) continue;
    const cell = (i: number): number => {
      const n = Number(f[i]);
      if (!f[i] || !Number.isFinite(n)) throw new Error(`permits ${period}: bad number "${f[i]}" for ${f[16]}`);
      return n;
    };
    const sum = (cols: number[]) => cols.reduce((s, i) => s + cell(i), 0);
    const amounts = [sum(UNITS), sum(VALUES), cell(18), cell(19)];
    const own = Number(f[6]) ? f[6]! : f[5]!;
    const code = `${stateFips}${f[3]!.padStart(3, "0")}${own.padStart(5, "0")}`;
    add(RECODED[code] ?? code, amounts);
    add(STATE, amounts);
  }
  if (!totals.size) throw new Error(`permits ${period}: no rows for state ${stateFips}`);
  const signals = ["permitted_homes", "permitted_value", "permitted_houses", "permitted_houses_value"];
  // Permits are counted rather than sampled, so they have no sampling error.
  return [...totals].flatMap(([geoId, t]) => signals.map((signal, i) => ({ geoId, signal, period, value: t[i]!, moe: 0 })));
}
