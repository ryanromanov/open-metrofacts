/** Steps every plugin's observations go through before metrics are computed. */
import { STATE, type DerivedDef, type Observation, type SignalDef } from "../../shared/types.ts";
import type { Overlap } from "./geography.ts";

const key = (geoId: string, signal: string, period: string): string => `${geoId}|${signal}|${period}`;
const yearOf = (period: string): number => Number(period.slice(0, 4));

/** Restate dollar signals in one year's dollars. cpi maps a year to its average price level. */
export function constantDollars(rows: Observation[], signals: SignalDef[], cpi: Map<number, number>, dollarYear: number): Observation[] {
  const dollars = new Set(signals.filter((s) => s.unit === "usd").map((s) => s.id));
  const base = cpi.get(dollarYear);
  return rows.map((r) => {
    if (!dollars.has(r.signal)) return r;
    const then = cpi.get(yearOf(r.period));
    if (!base || !then) throw new Error(`no price index for ${r.period}, needed by ${r.signal}`);
    const f = base / then;
    return { ...r, value: r.value === null ? null : r.value * f, moe: r.moe === null ? null : r.moe * f };
  });
}

/** A district is unknown when places covering more than this much of it didn't report. */
const MAX_MISSING = 0.05;
/** Looser for zip codes: the IRS leaves out only the smallest, and they barely move an average. Don't show zip totals as counts. */
export const MAX_MISSING_ZIPS = 0.3;

/** Split each place's amounts across districts by its overlaps, and add them up. */
export function toDistricts(rows: Observation[], overlaps: Overlap[], districtIds: string[], maxMissing = MAX_MISSING): Observation[] {
  const byPlace = Map.groupBy(overlaps, (o) => o.geoId);
  const totals = new Map<string, { value: number; moe2: number | null; covered: number }>();
  const out: Observation[] = rows.filter((r) => r.geoId === STATE);
  const series = new Map<string, [string, string]>();
  for (const r of rows) {
    series.set(`${r.signal}|${r.period}`, [r.signal, r.period]);
    if (r.geoId === STATE || r.value === null) continue;
    for (const o of byPlace.get(r.geoId) ?? []) {
      const k = key(o.district, r.signal, r.period);
      const t = totals.get(k) ?? { value: 0, moe2: 0, covered: 0 };
      t.value += r.value * o.ofPlace;
      t.moe2 = t.moe2 === null || r.moe === null ? null : t.moe2 + (r.moe * o.ofPlace) ** 2;
      t.covered += o.ofDistrict;
      totals.set(k, t);
    }
  }
  for (const [signal, period] of series.values()) {
    for (const geoId of districtIds) {
      const t = totals.get(key(geoId, signal, period));
      const known = t && t.covered >= 1 - maxMissing;
      out.push({ geoId, signal, period, value: known ? t.value : null, moe: known && t.moe2 !== null ? Math.sqrt(t.moe2) : null });
    }
  }
  return out;
}

/** Replace yearly values with multi-year totals. A total needs every year in its window. */
export function sumYears(rows: Observation[], signals: SignalDef[]): Observation[] {
  const windows = new Map(signals.filter((s) => s.sumYears).map((s) => [s.id, s.sumYears!]));
  const at = new Map(rows.filter((r) => windows.has(r.signal)).map((r) => [key(r.geoId, r.signal, r.period), r]));
  return rows.flatMap((r) => {
    const n = windows.get(r.signal);
    if (!n) return [r];
    const parts = Array.from({ length: n }, (_, i) => at.get(key(r.geoId, r.signal, String(yearOf(r.period) - i))));
    if (parts.some((p) => p === undefined)) return [];
    const known = parts.every((p) => p!.value !== null);
    const moes = parts.map((p) => p!.moe);
    return [{
      ...r,
      value: known ? parts.reduce((s, p) => s + p!.value!, 0) : null,
      moe: known && moes.every((m) => m !== null) ? Math.hypot(...moes) : null,
    }];
  });
}

/** Compute one derived signal wherever both of its parts have the same place and period. */
export function divide(def: DerivedDef, rows: Observation[]): Observation[] {
  const below = new Map(rows.filter((r) => r.signal === def.denominator).map((r) => [`${r.geoId}|${r.period}`, r]));
  const scale = def.scale ?? 1;
  return rows.filter((r) => r.signal === def.numerator).flatMap((n): Observation[] => {
    const d = below.get(`${n.geoId}|${n.period}`);
    if (!d) return [];
    const row = { geoId: n.geoId, signal: def.id, period: n.period };
    if (n.value === null || !d.value || d.value < (def.minDenominator ?? 0)) return [{ ...row, value: null, moe: null }];
    const r = n.value / d.value;
    const moe = n.moe === null || d.moe === null ? null : (Math.hypot(n.moe, r * d.moe) / d.value) * scale;
    return [{ ...row, value: r * scale, moe }];
  });
}
