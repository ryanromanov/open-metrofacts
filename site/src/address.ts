/** What the page's address remembers, so a search survives a reload and can be bookmarked or shared. */
export interface Place {
  /** A preset's id. */
  view: string;
  /** The city or district distances are measured from. */
  center: string;
  /** Null for the whole state. */
  miles: number | null;
  /** Used only by the region page. */
  regionOnly: boolean;
}

export interface Known { views: string[]; centers: { has(id: string): boolean }; distances: number[] }

/** Reads an address. Anything missing or unknown falls back to the starting value, so an old link still opens. */
export function readAddress(search: string, start: Place, known: Known): Place {
  const q = new URLSearchParams(search);
  const [view, center, miles] = [q.get("view"), q.get("center"), q.get("miles")];
  return {
    view: view !== null && known.views.includes(view) ? view : start.view,
    center: center !== null && known.centers.has(center) ? center : start.center,
    miles: miles === "all" ? null : known.distances.find((n) => String(n) === miles) ?? start.miles,
    regionOnly: q.get("area") === "state" ? false : start.regionOnly,
  };
}

/** Writes only what differs from the start, so the plain page keeps a plain address. */
export function writeAddress(now: Place, start: Place): string {
  const q = new URLSearchParams();
  if (now.view !== start.view) q.set("view", now.view);
  if (now.center !== start.center) q.set("center", now.center);
  if (now.miles !== start.miles) q.set("miles", now.miles === null ? "all" : String(now.miles));
  if (now.regionOnly !== start.regionOnly) q.set("area", "state");
  return q.size ? `?${q}` : "";
}
