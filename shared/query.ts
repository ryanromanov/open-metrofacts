import { milesBetween } from "./distance.ts";
import type { District, Query, Weight } from "./types.ts";

export interface Contribution extends Weight {
  /** Points this component adds to the score. */
  points: number;
  /** The change was within its margin of error and counted as zero. */
  ignored: boolean;
}

export interface Result {
  district: District;
  score: number;
  contributions: Contribution[];
}

/** Null when any weighted signal is missing, so incomplete districts are never ranked. When only the best one counts, one is enough. */
export function scoreDistrict(district: District, query: Query): Result | null {
  const contributions: Contribution[] = [];
  for (const w of query.weights) {
    const m = district.metrics[w.signal];
    const z = w.measure === "level" ? m?.levelZ : m?.changeZ;
    if (z == null && query.scoreBy === "best") continue;
    if (z == null) return null;
    const ignored = query.ignoreUncertain && w.measure === "change" && m?.uncertain === true;
    contributions.push({ ...w, ignored, points: ignored ? 0 : z * w.weight });
  }
  if (query.scoreBy === "best") {
    if (!contributions.length) return null;
    const best = contributions.reduce((a, b) => (b.points > a.points ? b : a));
    return { district, contributions: [best], score: best.points };
  }
  return { district, contributions, score: contributions.reduce((sum, c) => sum + c.points, 0) };
}

/**
 * Points out of 100 for a score or one part of it, before adding the 50 that means the middle of the state.
 * A level is a standardized rank, and evenly spread ranks have a standard deviation of 100 / sqrt(12) percentile points.
 */
export function pointsOf100(points: number, query: Query): number {
  const weights = query.weights.map((w) => Math.abs(w.weight));
  const total = query.scoreBy === "best" ? Math.max(...weights) : weights.reduce((sum, w) => sum + w, 0);
  return ((points / total) * 100) / Math.sqrt(12);
}

/** A score from 0 to 100: the weighted average of where the district ranks in the state on each signal, 100 being best. */
export function outOf100(score: number, query: Query): number {
  return Math.round(Math.min(100, Math.max(0, 50 + pointsOf100(score, query))));
}

/** How far past the middle still counts as a near miss, in percentile points. */
const NEAR = 10;

export interface Miss {
  signal: string;
  /** Null when the district has no value. */
  latest: number | null;
  /** The half it needed to be in: the upper half of the state, or the lower half of the area being searched. */
  half: "upper" | "lower";
  near: boolean;
  /** One of several signals where any one would have been enough. */
  either?: true;
}

/** The latest values in the area being searched, sorted, for each signal the query wants in the area's lower half. */
export type AreaValues = Map<string, number[]>;

export function areaValues(districts: District[], query: Query): AreaValues {
  const inside = query.filters.lowerHalf?.length ? districts.filter((d) => inArea(d, query)) : [];
  return new Map((query.filters.lowerHalf ?? []).map((s) => [s, inside.flatMap((d) => d.metrics[s]?.latest ?? []).sort((a, b) => a - b)]));
}

/** How far a value is above the middle of a sorted list, in percentile points. The middle value itself is at 0. */
function aboveMiddle(sorted: number[], v: number): number {
  const below = sorted.filter((x) => x < v).length;
  const equal = sorted.filter((x) => x === v).length;
  return ((below + equal / 2) / sorted.length - 0.5) * 100;
}

/** The lowest value that is too high for the area's lower half. */
export function areaCutoff(area: AreaValues, signal: string): number | undefined {
  const sorted = area.get(signal) ?? [];
  return sorted.find((v) => aboveMiddle(sorted, v) >= 0);
}

/** Every signal the upper-half and lower-half filters look at. */
export function halfFilters({ filters }: Query): string[] {
  return [...(filters.upperHalf ?? []), ...(filters.anyUpperHalf ?? []), ...(filters.lowerHalf ?? []), ...(filters.notAllUpperHalf ?? [])];
}

/** The upper-half and lower-half requirements a district falls short of. */
export function misses(district: District, query: Query, area: AreaValues): Miss[] {
  const check = (signal: string, half: Miss["half"]): Miss[] => {
    const { latest = null, levelZ = null } = district.metrics[signal] ?? {};
    // Percentile points above the middle. Evenly spread ranks have a standard deviation of 100 / sqrt(12) of them.
    const above = half === "upper" ? levelZ && (levelZ * 100) / Math.sqrt(12) : latest === null ? null : aboveMiddle(area.get(signal)!, latest);
    if (above !== null && (half === "upper" ? above >= 0 : above < 0)) return [];
    return [{ signal, latest, half, near: above !== null && Math.abs(above) <= NEAR }];
  };
  const { upperHalf = [], anyUpperHalf = [], lowerHalf = [] } = query.filters;
  const either = anyUpperHalf.flatMap((s) => check(s, "upper")).map((m): Miss => ({ ...m, either: true }));
  return [...upperHalf.flatMap((s) => check(s, "upper")), ...(either.length === anyUpperHalf.length ? either : []), ...lowerHalf.flatMap((s) => check(s, "lower"))];
}

/** Passes every other filter and is only just on the wrong side of the middle on whatever it misses. */
export function nearMiss(district: District, query: Query, area: AreaValues): boolean {
  const missed = misses(district, query, area);
  return missed.length > 0 && missed.every((m) => m.near || (m.either && missed.some((o) => o.either && o.near))) && matches(district, { ...query, filters: { ...query.filters, upperHalf: [], anyUpperHalf: [], lowerHalf: [] } }, area);
}

/** Already in the upper half on everything the query lists, or missing a value, so "not yet" can't be said of it. */
export function pastNotYet(district: District, query: Query): "already" | "unknown" | null {
  const listed = (query.filters.notAllUpperHalf ?? []).map((s) => district.metrics[s]?.levelZ ?? null);
  if (!listed.length) return null;
  if (listed.includes(null)) return "unknown";
  return listed.every((z) => z! >= 0) ? "already" : null;
}

/** Whether a district is in the area the query covers: a fixed region, a distance from a center, or the whole state if it names neither. */
export function inArea(district: District, { filters: { regionOnly, near } }: Query): boolean {
  return (!regionOnly || district.inRegion) && (!near || milesBetween(near, district) <= near.miles);
}

export function matches(district: District, query: Query, area: AreaValues): boolean {
  if (!inArea(district, query)) return false;
  if (query.filters.markers?.some((id) => !district.markers.includes(id))) return false;
  if (pastNotYet(district, query)) return false;
  if (misses(district, query, area).length) return false;
  return (query.filters.ranges ?? []).every(({ signal, min, max }) => {
    const v = district.metrics[signal]?.latest;
    return v != null && v >= (min ?? -Infinity) && v <= (max ?? Infinity);
  });
}

/** Matching districts, best first. */
export function runQuery(districts: District[], query: Query): Result[] {
  const area = areaValues(districts, query);
  return districts
    .filter((d) => matches(d, query, area))
    .map((d) => scoreDistrict(d, query))
    .filter((r) => r !== null)
    .sort((a, b) => b.score - a.score);
}
