/** Turns observations into comparable metrics. Works the same for every plugin. */
import { STATE, type Metric, type Observation, type SignalDef } from "../../shared/types.ts";

type Point = Pick<Observation, "value" | "moe" | "atLeast">;

export function change(method: "percent" | "points", from: Point | undefined, to: Point | undefined): Point {
  // A change from or to a value that is only known to be over a limit would be wrong.
  if (from?.value == null || to?.value == null || from.atLeast || to.atLeast) return { value: null, moe: null };
  const moes = from.moe === null || to.moe === null ? null : ([from.moe, to.moe] as const);
  if (method === "points") {
    return { value: to.value - from.value, moe: moes && Math.hypot(...moes) };
  }
  if (from.value === 0) return { value: null, moe: null };
  const r = to.value / from.value;
  return { value: r - 1, moe: moes && Math.hypot(moes[1], r * moes[0]) / Math.abs(from.value) };
}

/** Sample-standard-deviation z-scores; nulls stay null. */
export function zscores(values: (number | null)[]): (number | null)[] {
  const xs = values.filter((v) => v !== null);
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (xs.length - 1));
  return values.map((v) => (v === null ? null : sd > 0 ? (v - mean) / sd : 0));
}

/** 1-based ranks, ties averaged. */
export function ranks(values: (number | null)[]): (number | null)[] {
  const sorted = values.filter((v) => v !== null).sort((a, b) => a - b);
  const rank = new Map<number, number>();
  for (let i = 0; i < sorted.length; ) {
    let end = i;
    while (sorted[end] === sorted[i] && end < sorted.length) end++;
    rank.set(sorted[i]!, (i + 1 + end) / 2);
    i = end;
  }
  return values.map((v) => (v === null ? null : rank.get(v)!));
}

/** Districts in the top share on a signal's latest value, leaving out any that may not even beat the state once its margin counts. */
export function marked(signal: string, topShare: number, observations: Observation[], districtIds: string[]): Set<string> {
  const mine = observations.filter((o) => o.signal === signal && o.value !== null);
  const last = mine.reduce((a, o) => (o.period > a ? o.period : a), "");
  const at = new Map(mine.filter((o) => o.period === last).map((o) => [o.geoId, o]));
  const state = at.get(STATE);
  if (!state) throw new Error(`a marker needs a statewide value for "${signal}"`);
  const found = districtIds.flatMap((id) => at.get(id) ?? []).sort((a, b) => b.value! - a.value!);
  return new Set(found.slice(0, Math.round(found.length * topShare)).filter((o) => o.value! - (o.moe ?? 0) > state.value!).map((o) => o.geoId));
}

/** Metrics for one signal, in the order of districtIds. Compares the first and last periods. */
export function derive(signal: SignalDef, observations: Observation[], districtIds: string[]): Metric[] {
  const mine = observations.filter((o) => o.signal === signal.id);
  const periods = [...new Set(mine.map((o) => o.period))].sort();
  const first = periods[0]!;
  const last = periods.at(-1)!;
  const at = new Map(mine.map((o) => [`${o.geoId}|${o.period}`, o]));
  const compare = signal.change && first !== last ? signal.change : null;
  const delta = (geo: string): Point =>
    compare ? change(compare, at.get(`${geo}|${first}`), at.get(`${geo}|${last}`)) : { value: null, moe: null };

  const state = delta(STATE);
  const partial = districtIds.map((id) => {
    const d = delta(id);
    const vsState = d.value === null || state.value === null ? null : d.value - state.value;
    const moe = d.moe === null || state.moe === null ? null : Math.hypot(d.moe, state.moe);
    return {
      latest: at.get(`${id}|${last}`)?.value ?? null,
      ...(at.get(`${id}|${last}`)?.atLeast && { atLeast: true }),
      previous: compare ? (at.get(`${id}|${first}`)?.value ?? null) : null,
      change: d.value,
      changeVsState: vsState,
      changeMoe: vsState === null ? null : moe,
      // Both margins are already at 90% confidence, so no further multiplier is needed.
      uncertain: vsState === null || moe === null ? null : Math.abs(vsState) < moe,
    };
  });
  const levelZ = zscores(ranks(partial.map((p) => p.latest)));
  const changeZ = zscores(partial.map((p) => p.changeVsState));
  return partial.map((p, i) => ({ ...p, levelZ: levelZ[i]!, changeZ: changeZ[i]! }));
}
