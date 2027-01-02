import { Map as MapView, NavigationControl, setWorkerUrl, type FilterSpecification, type GeoJSONSource, type StyleSpecification } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import { circle, milesBetween } from "../../shared/distance.ts";
import { sharedHighSchools, sharers, shortened } from "../../shared/high-schools.ts";
import { areaCutoff, areaValues, halfFilters, inArea, matches, misses, nearMiss, outOf100, pastNotYet, pointsOf100, runQuery, type Result } from "../../shared/query.ts";
import type { Center, District, HighSchool, Manifest, ManifestSignal, PointLayerDef, Preset, Query, Site } from "../../shared/types.ts";
import { readAddress, stateFor, writeAddress, type Place } from "./address.ts";
import { el, json } from "./dom.ts";
import { latest, changeText, counted, day, feedback, list, listOr, NOTES, plural, rewards, title, value } from "./format.ts";

// Nothing in this file names a signal: everything comes from manifest.json, so new plugins just appear.

setWorkerUrl(workerUrl);

/** Rows in the list before "Show all". */
const LIST_LENGTH = 8;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** A color from style.css, worked out for the current light or dark theme. */
const probe = el("i");
probe.hidden = true;
document.body.append(probe);
function css(name: string): string {
  probe.style.color = `var(--${name})`;
  return getComputedStyle(probe).color;
}

/** Keyless street map for orientation. The page still works without it. */
async function basemap(): Promise<StyleSpecification> {
  try {
    const res = await fetch("https://tiles.openfreemap.org/styles/positron", { signal: AbortSignal.timeout(5000) });
    if (res.ok) return (await res.json()) as StyleSpecification;
  } catch { /* fall through to a plain background */ }
  return { version: 8, sources: {}, layers: [{ id: "background", type: "background" }] };
}

const AREAS: Record<string, string> = { park: "park", landcover_wood: "park", water: "water", waterway: "water", building: "road-edge", "aeroway-area": "road-edge" };

/** The street map in the site's own colors. Layers it doesn't know get a plain land, road or label color. */
function recolor(base: StyleSpecification): StyleSpecification {
  const style = structuredClone(base);
  for (const l of style.layers) {
    if (l.type === "background") l.paint = { ...l.paint, "background-color": css("land") };
    if (l.type === "fill") {
      const color = css(AREAS[l.id] ?? "land");
      l.paint = { ...l.paint, "fill-color": color, "fill-outline-color": color };
    }
    if (l.type === "line") {
      const edge = /casing|railway|aeroway/.test(l.id);
      const color = AREAS[l.id] ?? (/boundary/.test(l.id) ? "muted" : /motorway/.test(l.id) ? (edge ? "highway-edge" : "highway") : edge ? "road-edge" : "road");
      l.paint = { ...l.paint, "line-color": css(color) };
    }
    if (l.type === "symbol" && !/shield/.test(l.id)) {
      l.paint = { ...l.paint, "text-color": css(/city|town/.test(l.id) ? "ink" : "muted"), "text-halo-color": css("surface"), "text-halo-width": 1.6, "text-halo-blur": 0, "text-opacity": 1 };
    }
  }
  return style;
}

/** Diagonal stripes on a clear background, drawn so the tile repeats without a seam. */
function stripes(size = 16): ImageData {
  const ctx = Object.assign(document.createElement("canvas"), { width: size, height: size }).getContext("2d")!;
  ctx.strokeStyle = css("muted");
  ctx.lineWidth = 3;
  for (const shift of [-size, 0, size]) {
    ctx.beginPath();
    ctx.moveTo(shift - 2, size + 2);
    ctx.lineTo(shift + size + 2, -2);
    ctx.stroke();
  }
  return ctx.getImageData(0, 0, size, size);
}

/** Dots are an extra: the page works without them. */
async function loadDots(folder: string, layers: PointLayerDef[]): Promise<{ layer: PointLayerDef; dots: GeoJSON.FeatureCollection }[]> {
  const found = await Promise.allSettled(layers.map(async (layer) => ({ layer, dots: await json<GeoJSON.FeatureCollection>(`${folder}/${layer.id}.geojson`) })));
  return found.flatMap((f) => (f.status === "fulfilled" ? [f.value] : (console.error(f.reason), [])));
}

async function start() {
  /**
   * Two separate pages over the same data and scores: index.html searches around a center, region.html covers a fixed region.
   * The settings are kept outside the presets so they survive switching views.
   */
  const method = document.documentElement.dataset.area === "region" ? "region" : "center";
  const site = await json<Site>("site.json");
  const home = site.states.find((s) => s.regionLabel);
  const regionLabel = home?.regionLabel ?? "";
  /** One state at a time: its ranks and cutoffs mean nothing in another. Choosing a city elsewhere loads the page again. */
  const state = (method === "region" && home) || stateFor(location.search, site.states);
  const [manifest, districts, shapes, streets] = await Promise.all([
    json<Manifest>(`${state.id}/manifest.json`),
    json<District[]>(`${state.id}/districts.json`),
    json<GeoJSON.FeatureCollection>(`${state.id}/districts.geojson`),
    basemap(),
  ]);
  const pointLayers = await loadDots(state.id, manifest.pointLayers);
  /** Outside the query on purpose: dots never affect scores, and the choice should survive switching views. */
  const dotsOn = new Set(pointLayers.map((p) => p.layer.id));
  const signals = new Map(manifest.signals.map((s) => [s.id, s]));
  const groups = manifest.groups.map((g) => ({ label: g.label, signals: g.signals.map((id) => signals.get(id)!) }));
  const byId = new Map(districts.map((d) => [d.id, d]));
  /** The lowest value that still counts as the state's upper half. */
  const cutoffs = new Map(manifest.signals.map((s) => [s.id, districts.reduce((low, d) => {
    const m = d.metrics[s.id];
    return m?.latest != null && m.levelZ !== null && m.levelZ >= 0 ? Math.min(low, m.latest) : low;
  }, Infinity)]));
  const cutoff = () => !!(query.filters.upperHalf?.length || query.filters.anyUpperHalf?.length || query.filters.lowerHalf?.length);
  const scoreName = () => preset.scoreName ?? "score";
  const markers = () => (preset.hideMarkers ? [] : manifest.markers);
  const badges = (d: District) => markers().filter((m) => d.markers.includes(m.id)).map((m) => el("span", { className: "badge", textContent: m.label }));

  const { cities } = state;
  const opening: Place = { view: manifest.presets[0]!.id, center: site.states[0]!.cities[0]!.id, miles: site.miles, regionOnly: true };
  const asked = readAddress(location.search, { ...opening, center: cities[0]!.id }, { views: manifest.presets.map((p) => p.id), centers: new Set([...cities.map((c) => c.id), ...byId.keys()]), distances: site.distances });
  /** The place distances are measured from: a city, or a district someone chose. */
  let center: Center = placeOf(asked.center);
  /** Miles from the center, or null for the whole state. */
  let miles: number | null = asked.miles;
  let regionOnly = asked.regionOnly;
  let preset: Preset = manifest.presets.find((p) => p.id === asked.view)!;
  let query: Query = fresh(preset);
  let colorBy = "score";
  let selected: string | null = null;
  /** The district under the pointer, whose shared high school is outlined. */
  let hovered: string | null = null;
  const shared = sharedHighSchools(districts);
  let results: Result[] = [];
  let showAll = false;
  /** The numbers shown large for a chosen district: everything the views score or filter by. */
  const facts = [...new Set(manifest.presets.flatMap((p) => [...p.query.weights.map((w) => w.signal), ...halfFilters(p.query)]))].map((id) => signals.get(id)!);
  /** The signal named beside each district in the list: what counts most in this view. */
  const lead = () => signals.get(preset.query.weights.reduce((a, b) => (Math.abs(b.weight) > Math.abs(a.weight) ? b : a)).signal)!;
  /** What "the lower half" is measured against, for the area on screen. */
  let area = areaValues(districts, query);

  /** At the top of the page and in the footer. */
  const feedbackLinks = site.email ? ["Feedback", "Send feedback"].map((textContent) => el("a", { textContent })) : [];
  $("logo").textContent = site.displayName;
  const other = () => (method === "center" ? el("a", { href: "./region.html", textContent: capital(regionLabel) }) : el("a", { href: "./", textContent: "Search around a city" }));
  $("nav").append(...(home ? [other()] : []), el("a", { href: "./data.html", textContent: "Get the data", className: "spare" }), ...feedbackLinks.slice(0, 1));
  $("sources").append(
    el("p", { textContent: NOTES.mean }),
    el("p", { textContent: NOTES.median }),
    el("p", { textContent: `Dollar amounts are in ${manifest.dollarYear} dollars. Updated ${site.built}.` }),
    ...manifest.sources.filter((s) => s.noticeOnMap).map((s) => el("p", { textContent: s.notice })),
    el("p", {}, el("a", { href: "./data.html", textContent: "Get the data" }), `. ${site.displayName} is open source, under the AGPL. `, el("a", { href: site.sourceCode, textContent: "Get the source code" }), ". ", el("a", { href: "./licenses.html", textContent: "Licenses" }), ...feedbackLinks.slice(1).flatMap((a) => [". ", a])),
  );

  function placeOf(id: string): Center {
    const d = byId.get(id);
    return d ? { id, label: d.name, lat: d.lat, lon: d.lon } : cities.find((c) => c.id === id)!;
  }
  /** Limits a query to the chosen area. */
  function limit(q: Query): Query {
    delete q.filters.near;
    delete q.filters.regionOnly;
    if (method === "region") q.filters.regionOnly = regionOnly;
    else if (miles !== null) q.filters.near = { lat: center.lat, lon: center.lon, miles };
    return q;
  }
  function fresh(p: Preset): Query {
    return limit(structuredClone(p.query));
  }
  /** The chosen area, to follow "No district". */
  const inWords = () => (method === "center" && miles !== null ? `within ${miles} miles of ${center.label}` : method === "region" && regionOnly ? `in the ${regionLabel}` : `in ${state.name}`);
  const ring = () => (method === "region" || miles === null ? [] : circle(center, miles));
  /** The same for a list row, where there is less room. */
  const nearby = (d: District) => place(d, d.id === center.id ? "" : "away");
  const where = (d: District) => place(d, d.id === center.id ? "your center" : `from ${short(center.label)}`);
  /** The county and the distance. A district named for its county doesn't say so twice. */
  function place(d: District, from: string): string {
    const county = `${d.county} County`;
    const spot = method === "region" ? "" : d.id === center.id ? from : `${plural(Math.round(milesBetween(center, d)), "mile")} ${from}`;
    return capital([short(d.name) === county ? "" : county, spot].filter(Boolean).join(", ")) || (method === "region" ? county : "Your center");
  }
  /** Whether part of the circle is outside every district: in another state, or on a big lake. */
  const crossesBorder = () => ring().some((p) => !shapes.features.some((f) => contains(f, p)));
  let cut = crossesBorder();
  const view = () => bounds(ring().length ? ring() : shapes.features.filter((f) => inArea(byId.get(String(f.properties?.id))!, query)).flatMap(points));
  /** Everything outside the circle, the circle, and a dot at its center. */
  const around = (): GeoJSON.FeatureCollection => ({
    type: "FeatureCollection",
    features: !ring().length ? [] : [
      { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [WORLD, ring()] } },
      { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: ring() } },
      { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [center.lon, center.lat] } },
    ],
  });

  /** Room around the area on the map. On wide screens the panels cover its left side. */
  const padding = () => {
    const panel = $("view").getBoundingClientRect();
    const frame = $("map").getBoundingClientRect();
    return { top: 24, right: 24, bottom: 24, left: frame.right - panel.right > 200 ? panel.right - frame.left + 24 : 24 };
  };

  // The page scrolls, so scrolling over the map only zooms it with Command or Ctrl held, or two fingers.
  const map = new MapView({ container: "map", style: recolor(streets), bounds: view(), fitBoundsOptions: { padding: padding() }, cooperativeGestures: true });
  map.addControl(new NavigationControl({ showCompass: false }), "top-right");

  /** Adds everything drawn over the street map. A new theme replaces the whole style, so this runs again after one. */
  function addLayers() {
    const layers = map.getStyle().layers;
    const labels = layers.find((l) => l.type === "symbol")?.id;
    const roads = layers.find((l) => "source-layer" in l && l["source-layer"] === "transportation")?.id ?? labels;
    const none: FilterSpecification = ["==", ["get", "id"], ""];
    map.addImage("stripes", stripes(), { pixelRatio: 2 });
    map.addSource("around", { type: "geojson", data: around() });
    map.addSource("districts", { type: "geojson", data: shapes, promoteId: "id" });
    // Only the land outside the circle fades. A faded district would look like it has a lower score.
    map.addLayer({ id: "outside", type: "fill", source: "around", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": css("surface"), "fill-opacity": 0.6 } }, roads);
    map.addLayer({ id: "fill", type: "fill", source: "districts", paint: { "fill-color": ["coalesce", ["feature-state", "color"], "rgba(0,0,0,0)"], "fill-opacity": 0.85 } }, roads);
    map.addLayer({ id: "near", type: "fill", source: "districts", paint: { "fill-pattern": "stripes", "fill-opacity": 0.6 }, filter: none }, roads);
    map.addLayer({ id: "borders", type: "line", source: "districts", paint: { "line-color": css("muted"), "line-width": 0.7, "line-opacity": 0.6 }, filter: none }, labels);
    map.addLayer({ id: "circle", type: "line", source: "around", filter: ["==", ["geometry-type"], "LineString"], paint: { "line-color": css("ring"), "line-width": 2 } }, labels);
    map.addLayer({ id: "marked", type: "line", source: "districts", paint: { "line-color": css("mark"), "line-width": 2.4 }, filter: none }, labels);
    map.addLayer({ id: "shared", type: "line", source: "districts", paint: { "line-color": css("ink"), "line-width": 2, "line-dasharray": [2, 1.5] }, filter: none }, labels);
    map.addLayer({ id: "selected", type: "line", source: "districts", paint: { "line-color": css("ink"), "line-width": 3 }, filter: none }, labels);
    for (const { layer, dots } of pointLayers) {
      map.addSource(`dots-${layer.id}`, { type: "geojson", data: dots });
      map.addLayer({
        id: `dots-${layer.id}`, type: "circle", source: `dots-${layer.id}`,
        paint: { "circle-color": css("dot"), "circle-radius": ["interpolate", ["linear"], ["zoom"], 7, 2.8, 12, 7], "circle-stroke-color": css("surface"), "circle-stroke-width": 1.2 },
      }, labels);
    }
    map.addLayer({ id: "center", type: "circle", source: "around", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-color": css("ink"), "circle-radius": 5, "circle-stroke-color": css("surface"), "circle-stroke-width": 2 } });
    paint();
  }
  // "load" would wait for every street map tile first.
  map.on("style.load", addLayers);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => map.setStyle(recolor(streets), { diff: false }));

  map.once("style.load", () => {
    const tip = $("tooltip");
    const place = (point: { x: number; y: number }) => {
      tip.hidden = false;
      tip.classList.remove("tapped");
      // Beside the pointer, or on its other side where there's no room.
      const { clientWidth, clientHeight } = map.getContainer();
      const spot = (at: number, size: number, room: number) => (at + 14 + size <= room - 8 ? at + 14 : Math.max(8, Math.min(at - 14 - size, room - size - 8)));
      tip.style.left = `${spot(point.x, tip.offsetWidth, clientWidth)}px`;
      tip.style.top = `${spot(point.y, tip.offsetHeight, clientHeight)}px`;
      map.getCanvas().style.cursor = "pointer";
    };
    /** Shows the dots under the pointer, with a little slack for fingers. False when there are none. */
    const showDots = (point: { x: number; y: number }, slack: number): boolean => {
      const lines = pointLayers.filter((p) => dotsOn.has(p.layer.id)).flatMap(({ layer }) =>
        map.queryRenderedFeatures([[point.x - slack, point.y - slack], [point.x + slack, point.y + slack]], { layers: [`dots-${layer.id}`] })
          .map((f) => ({ name: String(f.properties.name), text: `${layer.dateLabel} ${day(String(f.properties.date))}` })));
      if (!lines.length) return false;
      tip.replaceChildren(...lines.slice(0, 3).map((l) => el("div", {}, el("strong", { textContent: l.name }), el("div", { className: "muted", textContent: l.text }))),
        ...(lines.length > 3 ? [el("div", { className: "muted", textContent: `and ${lines.length - 3} more here` })] : []));
      place(point);
      return true;
    };
    const describe = (d: District, ...more: Node[]) => {
      const rank = results.findIndex((r) => r.district.id === d.id);
      const text = colorBy !== "score" ? latest(signals.get(colorBy)!, d.metrics[colorBy]) : rank < 0 ? "Not ranked" : `${capital(scoreName())} ${outOf100(results[rank]!.score, query)}. ${rankText(d.id)}`;
      const points = colorBy !== "score" ? [] : rank < 0 ? whyNot(d).map(capital) : reasons(results[rank]!);
      tip.replaceChildren(el("strong", { textContent: short(d.name) }), ...badges(d), ...highSchool(d), el("div", { textContent: text }),
        ...(points.length ? [el("ul", { className: "muted" }, ...points.map((textContent) => el("li", { textContent })))] : []), ...more);
    };
    map.on("mousemove", "fill", (e) => {
      const d = byId.get(String(e.features?.[0]?.id));
      hover(d?.id ?? null);
      if (!d || showDots(e.point, 1)) return;
      describe(d);
      place(e.point);
    });
    map.on("mouseleave", "fill", () => { hover(null); tip.hidden = true; map.getCanvas().style.cursor = ""; });
    map.on("click", "fill", (e) => {
      const d = byId.get(String(e.features?.[0]?.id));
      if (!d || showDots(e.point, 6)) return;
      // On a phone the details are below the map, so a tap keeps the map in view and offers them.
      const phone = matchMedia("(hover: none) and (max-width: 900px)").matches;
      select(d.id, !phone);
      if (!phone) return;
      describe(d, el("button", { type: "button", className: "link", textContent: "See details", onclick: () => { tip.hidden = true; $("detail").scrollIntoView({ block: "start" }); } }));
      place(e.point);
      tip.classList.add("tapped");
    });
    map.on("movestart", () => { tip.hidden = true; });
  });

  function hover(id: string | null) {
    if (id === hovered) return;
    hovered = id;
    outlineShared();
  }

  /** Outlines the districts that share a high school with the one under the pointer, or else the chosen one. */
  function outlineShared() {
    const d = byId.get(hovered ?? selected ?? "");
    map.setFilter("shared", ["in", ["get", "id"], ["literal", d ? sharers(d, shared).map((s) => s.id) : []]]);
  }

  /** The other districts that use the same high school, for the details. Its own district goes without saying. */
  function sharedText(d: District): string {
    const h = d.highSchool && "id" in d.highSchool ? d.highSchool : undefined;
    const others = sharers(d, shared).filter((s) => s !== d && s.id !== h?.id);
    return others.length ? `${h ? short(h.name) : "This district"} also teaches older students from ${list(shortened(others.map((s) => short(s.name))))}.` : "";
  }

  function rankText(id: string): string {
    const i = results.findIndex((r) => r.district.id === id);
    if (i < 0) return `Not ranked: ${whyNot(byId.get(id)!).join("; ")}`;
    return `Ranked ${i + 1} of ${results.length}`;
  }

  /** Why a district has no rank, naming every filter it fails. */
  function whyNot(d: District): string[] {
    if (matches(d, query, area)) return ["some data is missing"];
    const { ranges = [], markers = [] } = query.filters;
    const reasons: string[] = [];
    if (!inArea(d, query)) reasons.push(method === "region" ? `outside the ${regionLabel}` : `more than ${miles} miles from ${center.label}`);
    for (const m of misses(d, query, area)) {
      const s = signals.get(m.signal)!;
      reasons.push(m.latest === null ? `no data for ${lowerFirst(s.label)}`
        : `${lowerFirst(s.label)} is ${lowerFirst(latest(s, d.metrics[m.signal]))}, ${m.near ? "just " : ""}${m.half === "upper" ? `below the cutoff of ${value(s, cutoffs.get(s.id))}` : `above the cutoff of ${value(s, areaCutoff(area, s.id))} for districts ${inWords()}`}`);
    }
    const past = pastNotYet(d, query);
    const listed = list((query.filters.notAllUpperHalf ?? []).map((id) => lowerFirst(signals.get(id)!.label)));
    if (past) reasons.push(past === "already" ? `already in the upper half of ${state.name} for ${listed}` : `some data is missing for ${listed}`);
    for (const r of ranges) {
      const s = signals.get(r.signal)!;
      const v = d.metrics[r.signal]?.latest;
      if ((r.min === undefined && r.max === undefined) || (v != null && v >= (r.min ?? -Infinity) && v <= (r.max ?? Infinity))) continue;
      reasons.push(v == null ? `no data for ${lowerFirst(s.label)}` : `${lowerFirst(s.label)} is ${lowerFirst(latest(s, d.metrics[r.signal]))}, outside your filter`);
    }
    for (const id of markers) if (!d.markers.includes(id)) reasons.push(`not marked "${manifest.markers.find((m) => m.id === id)!.label}"`);
    return reasons;
  }

  /** What pushed this district up the list, in plain words. */
  function reasons(r: Result): string[] {
    // When nothing is about change, the values themselves say more than "higher" and "lower".
    if (r.contributions.every((c) => c.measure === "level")) {
      const shown = new Set([...r.contributions.map((c) => c.signal), ...halfFilters(preset.query)]);
      return [...shown].map((id) => `${signals.get(id)!.label}: ${latest(signals.get(id)!, r.district.metrics[id])}`);
    }
    const parts = r.contributions.filter((c) => c.points > 0).sort((a, b) => b.points - a.points).map((c) => rewards(signals.get(c.signal)!, c));
    return parts.length ? parts : ["Nothing raises its score"];
  }

  /** Says what the colors mean, for whatever the map is showing right now. */
  function renderAbout() {
    const signal = signals.get(colorBy);
    const n = results.length;
    const warning: string[] = [];
    if (!n) warning.push(`No district ${inWords()} qualifies. Try turning off a limit under "Adjust the results", or searching a larger area.`);
    if (cut) warning.push(`This search covers ${state.name} only. Anything outside the state isn't shown.`);
    if (state.note) warning.push(state.note);
    $("about").replaceChildren(
      el("p", { textContent: preset.summary }),
      ...(signal ? [el("p", {}, el("strong", { textContent: `The map shows ${signal.label.charAt(0).toLowerCase()}${signal.label.slice(1)}. ` }), `${signal.description} The list is still in order of ${scoreName()}.`)] : []),
      ...warning.map((textContent) => el("p", { className: "muted", textContent })));

    const total = query.weights.reduce((sum, w) => sum + Math.abs(w.weight), 0);
    const tooSmall = (w: Query["weights"][number]) => results.filter((r) => r.district.metrics[w.signal]?.uncertain === true).length;
    const parts = [...query.weights].sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight)).map((w) => {
      const noisy = w.measure === "change" ? tooSmall(w) : 0;
      return el("li", {},
        el("div", { className: "top" }, el("span", { textContent: w.measure === "level" ? `${title(signals.get(w.signal)!)} (${w.weight < 0 ? "lower" : "higher"} is better)` : rewards(signals.get(w.signal)!, w) }), ...(query.scoreBy === "best" ? [] : [el("span", { className: "num", textContent: `${Math.round((Math.abs(w.weight) / total) * 100)}%` })])),
        ...(noisy ? [el("div", { className: "muted", textContent: `Too small to be sure of in ${noisy} of ${n} districts${query.ignoreUncertain ? ", so not counted there" : ""}` })] : []));
    });

    const levels = query.weights.filter((w) => w.measure === "level");
    const unproven = results.filter((r) => r.contributions.every((c) => c.measure === "level" || r.district.metrics[c.signal]?.uncertain === true)).length;
    const notice: string[] = [];
    if (cutoff()) {
      const near = districts.filter((d) => nearMiss(d, query, area)).length;
      notice.push(near ? `${counted(near, "district")} (in stripes) just ${near === 1 ? "misses" : "miss"} the cutoff. Click any district to see why.` : "Click any district to see why it isn't ranked.");
      for (const id of query.filters.lowerHalf ?? []) notice.push(`${signals.get(id)!.label} cutoff here: ${value(signals.get(id)!, areaCutoff(area, id))}.`);
    }
    if (levels.length < query.weights.length && unproven > 0) {
      notice.push(query.ignoreUncertain && levels.length
        ? `For ${unproven} of ${n} districts, the color shows only this: ${list(levels.map((w) => rewards(signals.get(w.signal)!, w).toLowerCase()))}.`
        : `For ${unproven} of ${n} districts, every change is within the margin of error, so the rank may be chance.`);
    }
    const missing = districts.filter((d) => matches(d, query, area)).length - n;
    if (missing) notice.push(`${counted(missing, "district")} ${missing === 1 ? "is missing data, so it isn't" : "are missing data, so they aren't"} ranked.`);
    $("method").replaceChildren(
      el("p", { textContent: preset.description }),
      ...(preset.requirements ? [el("ul", { className: "bullets" }, ...preset.requirements.map((textContent) => el("li", { textContent })))] : []),
      el("h3", { textContent: query.scoreBy === "best" ? "What goes into the score: whichever ranks higher" : "What goes into the score" }),
      el("ul", {}, ...parts),
      el("p", { textContent: `Scores run from 0 to 100. 50 is the middle of ${state.name}.${site.states.length > 1 ? " States use different tests, so don't compare scores between them." : ""}` }),
      ...(notice.length ? [el("p", { textContent: notice.join(" ").trim() })] : []),
      ...markers().map((m) => el("p", {}, el("span", { className: "badge", textContent: m.label }), ` ${m.description}`)));
  }

  /** Values to color by, for matching districts only. */
  function colorValues(): [string, number][] {
    return results.flatMap(({ district, score }): [string, number][] => {
      const v = colorBy === "score" ? score : district.metrics[colorBy]?.latest;
      return v == null ? [] : [[district.id, v]];
    });
  }

  function paint() {
    const entries = colorValues();
    const sorted = entries.map(([, v]) => v).sort((a, b) => a - b);
    // Equal-sized groups, so a few extreme districts don't wash out the rest.
    const cuts = [1, 2, 3, 4].map((i) => sorted[Math.floor((i * sorted.length) / 5)] ?? 0);
    const bin = (v: number) => cuts.filter((c) => v >= c).length;
    // The layers exist only once the style has loaded, and not while a new theme is loading.
    if (map.getLayer("center")) {
      map.removeFeatureState({ source: "districts" });
      for (const [id, v] of entries) map.setFeatureState({ source: "districts", id }, { color: css(`step-${bin(v) + 1}`) });
      map.setFilter("near", ["in", ["get", "id"], ["literal", districts.filter((d) => nearMiss(d, query, area)).map((d) => d.id)]]);
      map.setFilter("borders", ["in", ["get", "id"], ["literal", districts.filter((d) => inArea(d, query)).map((d) => d.id)]]);
      const shown = new Set(results.map((r) => r.district.id));
      map.setFilter("marked", ["in", ["get", "id"], ["literal", districts.filter((d) => markers().some((m) => d.markers.includes(m.id)) && shown.has(d.id)).map((d) => d.id)]]);
      for (const { layer } of pointLayers) {
        map.setLayoutProperty(`dots-${layer.id}`, "visibility", dotsOn.has(layer.id) ? "visible" : "none");
        map.setFilter(`dots-${layer.id}`, ["in", ["get", "district"], ["literal", districts.filter((d) => inArea(d, query)).map((d) => d.id)]]);
      }
      map.setFilter("selected", ["==", ["get", "id"], selected ?? ""]);
      outlineShared();
    }

    const signal = signals.get(colorBy);
    const edges = [sorted[0] ?? 0, ...cuts, sorted.at(-1) ?? 0];
    const swatch = (className: string, step?: number) => {
      const s = el("span", { className });
      if (step) s.style.background = `var(--step-${step})`;
      return s;
    };
    const row = (...parts: (Node | string)[]) => el("div", { className: "row" }, ...parts);
    const steps = [1, 2, 3, 4, 5];
    $("legend").replaceChildren(
      ...(!sorted.length ? [row("No districts match")]
        : signal ? [el("strong", { textContent: title(signal) }), ...steps.map((s) => row(swatch("swatch", s), `${value(signal, edges[s - 1])} to ${value(signal, edges[s])}`)).reverse()]
        : [
          el("strong", { textContent: capital(scoreName()) }),
          row("Lower", el("span", { className: "ramp" }, ...steps.map((s) => swatch("", s))), "Higher"),
          el("p", { className: "muted", textContent: `Higher means ${preset.higherMeans}.` }),
        ]),
      ...(cutoff() ? [row(swatch("swatch striped"), "Just missed the cutoff")] : []),
      ...markers().map((m) => row(swatch("swatch marked"), m.label)),
      ...pointLayers.filter((p) => dotsOn.has(p.layer.id)).map(({ layer }) => row(swatch("dot"), layer.label)),
    );
  }

  function select(id: string | null, scroll = true) {
    selected = id;
    render();
    // A card taller than the screen would otherwise line up with its bottom edge, hiding the name.
    const box = $("detail");
    if (id && scroll) box.scrollIntoView({ block: box.offsetHeight > innerHeight ? "start" : "nearest" });
  }

  function renderDetail() {
    const box = $("detail");
    const d = selected ? byId.get(selected) : undefined;
    box.hidden = !d;
    if (!d) return;
    const result = results.find((r) => r.district.id === d.id);
    const scoreLine = (s: ManifestSignal): string => (result?.contributions ?? [])
      .filter((c) => c.signal === s.id)
      .map((c) => c.ignored ? "The change isn't counted in the score."
        : `The ${c.measure === "level" ? "current value" : "change"} ${c.points < 0 ? "lowers" : "raises"} the score by ${plural(Math.round(Math.abs(pointsOf100(c.points, query))), "point")}.`)
      .join(" ");
    // The list stays open when the settings change, but a new district starts with it closed.
    const open = box.dataset.district === d.id && (box.querySelector("details.all")?.hasAttribute("open") ?? false);
    box.dataset.district = d.id;
    const all = el("details", { className: "all", open }, el("summary", { textContent: `See all ${manifest.signals.length} measures` }),
      ...groups.flatMap((g) => [el("h3", { className: "group", textContent: g.label }), ...g.signals.map((s) => {
        const m = d.metrics[s.id]!;
        return el("div", { className: "signal" },
          el("div", { className: "top" }, el("strong", { textContent: title(s) }), el("span", { className: "value", textContent: latest(s, m) })),
          el("p", { className: "muted", textContent: [changeText(s, m, s.periods, state.name), scoreLine(s)].filter(Boolean).join(" ") }),
          el("details", { className: "muted" }, el("summary", { textContent: "What this means" }), s.description));
      })]),
      ...(dotsOn.size ? [el("h3", { className: "group", textContent: "Dots on the map" })] : []),
      ...pointLayers.filter((p) => dotsOn.has(p.layer.id)).map(({ layer, dots }) => {
        const here = dots.features.filter((f) => f.properties?.district === d.id).reverse();
        return el("div", { className: "signal" },
          el("div", { className: "top" }, el("strong", { textContent: `${layer.label} found` }), el("span", { className: "value", textContent: String(here.length) })),
          ...(here.length ? [el("ul", { className: "places" }, ...here.map((f) => el("li", {}, `${f.properties!.name} `, el("span", { className: "muted", textContent: `${layer.dateLabel} ${day(f.properties!.date)}` }))))] : []));
      }),
    );
    box.replaceChildren(
      el("div", { className: "head" },
        el("div", {}, el("h2", { textContent: short(d.name) }), ...badges(d), ...(result ? [el("p", { className: "score" }, el("strong", { textContent: String(outOf100(result.score, query)) }), ` ${capital(scoreName())}, out of 100`)] : []), el("p", { className: "muted", textContent: `${where(d)}. ${rankText(d.id)}.` }), ...[[d.highSchool ? highSchoolText(d.highSchool) : "", sharedText(d)].filter(Boolean).join(" ")].filter(Boolean).map((textContent) => el("p", { className: "muted", textContent })),
          ...(method === "center" && d.id !== center.id ? [el("button", { type: "button", className: "link", textContent: "Center here", onclick: () => { centerOn(d.id); box.querySelector("button")?.focus({ preventScroll: true }); } })] : [])),
        el("button", { type: "button", className: "link", textContent: "Close", onclick: () => select(null) })),
      el("dl", { className: "facts" }, ...facts.map((s) => el("div", {}, el("dt", { textContent: title(s) }), el("dd", { textContent: latest(s, d.metrics[s.id]) })))),
      all,
    );
  }

  function render() {
    results = runQuery(districts, query);
    area = areaValues(districts, query);
    // Each page remembers only its own way of choosing an area.
    const now: Place = method === "center" ? { view: preset.id, center: center.id, miles, regionOnly: opening.regionOnly }
      : { view: preset.id, center: opening.center, miles: opening.miles, regionOnly };
    const address = `${location.pathname}${writeAddress(now, opening)}`;
    if (address !== location.pathname + location.search) history.replaceState(null, "", address);
    $("extent-count").textContent = `${plural(districts.filter((d) => inArea(d, query)).length, "school district")} `;
    const shown = signals.get(colorBy);
    /** The signal that counts most, named in each row. When only the best one counts, it differs by district. */
    const main = (r: Result) => (query.scoreBy === "best" ? signals.get(r.contributions[0]!.signal)! : lead());
    const length = showAll ? results.length : LIST_LENGTH;
    $("results").replaceChildren(
      el("div", { className: "head" },
        el("h2", { textContent: `${plural(results.length, "district")} ${results.length === 1 ? "qualifies" : "qualify"}` }),
        ...(results.length ? [el("span", { className: "muted", textContent: shown ? title(shown) : capital(scoreName()) })] : [])),
      el("ol", {}, ...results.slice(0, length).map((r, i) => {
        const d = r.district;
        const row = el("button", { type: "button", onclick: () => select(d.id) },
          el("span", { className: "num muted", textContent: String(i + 1) }),
          el("span", {}, el("strong", { textContent: short(d.name) }), ...badges(d), el("div", { className: "muted", textContent: nearby(d) }), ...highSchool(d),
            ...(shown ? [] : [el("div", { className: "muted", textContent: `${title(main(r))}: ${latest(main(r), d.metrics[main(r).id])}` })])),
          el("span", { className: "num", textContent: shown ? latest(shown, d.metrics[shown.id]) : String(outOf100(r.score, query)) }));
        row.setAttribute("aria-current", String(d.id === selected));
        return el("li", {}, row);
      })),
      ...(results.length > LIST_LENGTH ? [el("button", { type: "button", className: "link", textContent: showAll ? "Show fewer" : `Show all ${results.length}`, onclick: () => { showAll = !showAll; render(); $("results").querySelector<HTMLElement>(":scope > .link")?.focus(); } })] : []),
    );
    for (const a of feedbackLinks) a.href = feedback(site.email!, inWords());
    renderAbout();
    renderDetail();
    paint();
  }

  /** Applies a new area to the query, the circle and the map. */
  function moveTo() {
    limit(query);
    cut = crossesBorder();
    showAll = false;
    renderPlace();
    map.getSource<GeoJSONSource>("around")?.setData(around());
    map.fitBounds(view(), { padding: padding(), animate: !matchMedia("(prefers-reduced-motion: reduce)").matches });
    render();
  }

  /** Measures from another place. */
  function centerOn(id: string) {
    if (!cities.some((c) => c.id === id) && !byId.has(id)) {
      location.assign(`${location.pathname}${writeAddress({ view: preset.id, center: id, miles, regionOnly: opening.regionOnly }, opening)}`);
      return;
    }
    center = placeOf(id);
    // A center does nothing for the whole state, so go back to a distance.
    miles ??= site.miles;
    moveTo();
    renderControls();
  }

  /** A drop-down in the site's own style. The browser's own menu copies the heading's size but not its font. */
  function picker(label: string, options: [string, string][], now: string, set: (v: string) => void) {
    const text = options.find(([v]) => v === now)?.[1] ?? "";
    const items = options.map(([v, name]) => {
      const item = el("li", { textContent: name, onclick: () => { menu.hidePopover(); if (v !== now) set(v); } });
      item.tabIndex = -1;
      item.onpointermove = () => item.focus({ preventScroll: true });
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", String(v === now));
      return item;
    });
    const menu = el("ul", { className: "menu" });
    menu.append(...items);
    menu.popover = "auto";
    menu.setAttribute("role", "listbox");
    menu.setAttribute("aria-label", label);
    const button = el("button", { type: "button", className: "pick" }, el("span", { textContent: text }));
    button.popoverTargetElement = menu;
    button.setAttribute("aria-haspopup", "listbox");
    button.setAttribute("aria-label", `${label}: ${text}`);
    button.onkeydown = (e) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      menu.showPopover();
    };
    menu.ontoggle = (e) => {
      if ((e as ToggleEvent).newState !== "open") return;
      // Lines the options up with the words they replace, without leaving the window.
      const at = button.getBoundingClientRect();
      menu.style.left = `${Math.max(8, Math.min(at.left - 18, document.documentElement.clientWidth - menu.offsetWidth - 8)) + scrollX}px`;
      menu.style.top = `${at.bottom + 6 + scrollY}px`;
      (items[options.findIndex(([v]) => v === now)] ?? items[0])?.focus({ preventScroll: true });
    };
    menu.onkeydown = (e) => {
      const i = items.findIndex((item) => item === document.activeElement);
      const to = (n: number) => items[(n + items.length) % items.length]?.focus();
      if (e.key === "ArrowDown") to(i + 1);
      else if (e.key === "ArrowUp") to(i - 1);
      else if (e.key === "Home") to(0);
      else if (e.key === "End") to(-1);
      else if (e.key === "Enter" || e.key === " ") items[i]?.click();
      else if (e.key === "Tab") menu.hidePopover();
      else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const starts = (n: number) => options[n % items.length]?.[1].toLowerCase().startsWith(e.key.toLowerCase());
        const step = items.findIndex((_, n) => starts(i + 1 + n));
        if (step >= 0) to(i + 1 + step);
      } else return;
      if (e.key !== "Tab") e.preventDefault();
    };
    return { button, menu };
  }

  /** The heading, which is also where the area is chosen. */
  function renderPlace() {
    const focused = document.activeElement?.id;
    const pick = (id: string, label: string, options: [string, string][], now: string, set: (v: string) => void) => {
      const { button, menu } = picker(label, options, now, set);
      button.id = id;
      $("head").append(menu);
      return button;
    };
    // The menus sit outside the heading so their options aren't read as part of it.
    $("head").querySelectorAll(".menu").forEach((menu) => menu.remove());
    const count = el("span");
    count.id = "extent-count";
    const small = (textContent: string) => el("span", { className: "small", textContent });
    if (method === "region") {
      $("place").replaceChildren(small(regionOnly ? "The" : "All of"), ` ${regionOnly ? regionLabel : state.name}`);
      $("extent").replaceChildren(count, pick("distance", "Area", [["region", `in the ${regionLabel}`], ["state", `in all of ${state.name}`]], regionOnly ? "region" : "state", (v) => { regionOnly = v === "region"; moveTo(); }));
    } else {
      const city = cities.includes(center);
      const places: [string, string][] = [...site.states.flatMap((s) => s.cities), ...(city ? [] : [center])].map((c) => [c.id, short(c.label)]);
      if (miles === null) $("place").replaceChildren(small("All of"), ` ${state.name}`);
      else $("place").replaceChildren(small(city ? "The Greater" : "Around"), " ", pick("center", "Search around", places, center.id, centerOn), city ? " Area" : "");
      $("extent").replaceChildren(count, pick("distance", "Distance", [...site.distances.map((n): [string, string] => [String(n), `within ${n} miles`]), ["", `anywhere in ${state.name}`]], miles === null ? "" : String(miles), (v) => { miles = v === "" ? null : Number(v); moveTo(); }));
    }
    $("place").classList.toggle("long", method === "center" && miles !== null && !cities.includes(center) && short(center.label).length > 16);
    if (focused === "center" || focused === "distance") document.getElementById(focused)?.focus({ preventScroll: true });
  }

  function renderViews() {
    $("views").replaceChildren(...manifest.presets.map((p) => {
      const button = el("button", { type: "button", textContent: p.label, onclick: () => { usePreset(p.id); $("views").querySelector<HTMLElement>("[aria-pressed=true]")?.focus(); } });
      button.setAttribute("aria-pressed", String(p.id === preset.id));
      return button;
    }));
  }

  function renderControls() {
    const field = (label: string, input: HTMLElement) => el("label", { className: "field" }, label, input);
    const check = (label: string, checked: boolean, set: (on: boolean) => void) => {
      const input = el("input", { type: "checkbox", checked, onchange: () => { set(input.checked); render(); } });
      return el("label", { className: "check" }, input, label);
    };
    const half = (key: "upperHalf" | "anyUpperHalf" | "lowerHalf" | "notAllUpperHalf", label: (names: string) => string, or = false) => {
      const ids = preset.query.filters[key];
      return ids?.length ? [check(label((or ? listOr : list)(ids.map((id) => lowerFirst(signals.get(id)!.label)))), !!query.filters[key]?.length, (on) => (query.filters[key] = on ? ids : []))] : [];
    };
    const color = el("select", { onchange: () => { colorBy = color.value; render(); } },
      new Option(capital(scoreName()), "score"), ...groups.map((g) => {
        const group = el("optgroup", {}, ...g.signals.map((s) => new Option(title(s), s.id)));
        group.label = g.label;
        return group;
      }));
    color.value = colorBy;

    const bound = (s: ManifestSignal, side: "min" | "max") => {
      const scale = s.unit === "share" ? 100 : 1;
      const input = el("input", { type: "number", placeholder: side === "min" ? "Min" : "Max", oninput: () => {
        const ranges = (query.filters.ranges ??= []);
        let range = ranges.find((r) => r.signal === s.id);
        if (!range) ranges.push((range = { signal: s.id }));
        range[side] = input.value === "" ? undefined : Number(input.value) / scale;
        render();
      } });
      const current = query.filters.ranges?.find((r) => r.signal === s.id)?.[side];
      if (current !== undefined) input.value = String(current * scale);
      input.setAttribute("aria-label", `${s.label} ${side === "min" ? "minimum" : "maximum"}`);
      return input;
    };

    $("controls").replaceChildren(
      field("Color the map by", color),
      ...half("upperHalf", (names) => `Only the upper half of ${state.name} for ${names}`),
      ...half("anyUpperHalf", (names) => `Only the upper half of ${state.name} for ${names}`, true),
      ...half("lowerHalf", (names) => `Only the lower half of the search area for ${names}`),
      ...half("notAllUpperHalf", (names) => `Leave out districts already in the upper half for ${names}`),
      ...markers().map((m) => check(`"${m.label}" districts only`, !!query.filters.markers?.includes(m.id),
        (on) => (query.filters.markers = [...(query.filters.markers ?? []).filter((id) => id !== m.id), ...(on ? [m.id] : [])]))),
      ...pointLayers.map(({ layer }) => el("div", {},
        check(`Show ${lowerFirst(layer.label)}`, dotsOn.has(layer.id), (on) => { on ? dotsOn.add(layer.id) : dotsOn.delete(layer.id); }),
        el("details", { className: "muted indent" }, el("summary", { textContent: "About these dots" }), layer.description))),
      ...(query.weights.some((w) => w.measure === "change") ? [check("Ignore changes within the margin of error", query.ignoreUncertain, (on) => (query.ignoreUncertain = on))] : []),
      el("details", {}, el("summary", { textContent: "Filter by value" }),
        ...groups.flatMap((g) => [el("h3", { className: "group", textContent: g.label }),
          ...g.signals.map((s) => el("div", { className: "range" }, `${title(s)}${s.unit === "share" ? " (%)" : s.unit === "usd" ? " ($)" : ""}`, bound(s, "min"), bound(s, "max")))])),
    );
  }

  function usePreset(id: string) {
    preset = manifest.presets.find((x) => x.id === id)!;
    query = fresh(preset);
    showAll = false;
    renderViews();
    renderControls();
    render();
  }
  renderPlace();
  usePreset(preset.id);
}

type Position = [number, number];
/** A frame far larger than any map view here, for fading what is outside the circle. */
const WORLD: Position[] = [[-180, 0], [0, 0], [0, 80], [-180, 80], [-180, 0]];
/** For using a label inside a sentence. "AP" and other initials keep their capitals. */
const lowerFirst = (s: string) => s.replace(/^[A-Z](?![A-Z])/, (c) => c.toLowerCase());
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** Names where older students go, for a district without its own high school. */
const highSchool = (d: District) => (d.highSchool ? [el("div", { className: "muted", textContent: `High school: ${d.highSchool.kind === "unknown" ? "not confirmed" : short(d.highSchool.name)}` })] : []);

function highSchoolText(h: HighSchool): string {
  if (h.kind === "unknown") return "We couldn't confirm which high school its students go to, so there's no high school score.";
  const name = short(h.name);
  if (h.kind === "regional") return `Older students go to ${name}. The test scores here combine both districts.`;
  if (h.kind === "several") return `Older students go to ${name}, so there's no single high school score.`;
  if (h.from === 0) return `Students in every grade are sent to ${name}, so the scores here are from that district.`;
  return `Students are sent to ${name} from grade ${h.from}, so scores from that grade up are from that district. Some students choose other schools.`;
}

/** "School District" goes without saying here. */
const short = (name: string) => name.replace(/ School District$/, "");
const polygons = (f: GeoJSON.Feature) => (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : (f.geometry as GeoJSON.MultiPolygon).coordinates) as Position[][][];
const points = (f: GeoJSON.Feature): Position[] => polygons(f).flat(2);

/** Whether a point is inside a shape: a line from it crosses the edges an odd number of times. */
function contains(f: GeoJSON.Feature, [x, y]: Position): boolean {
  let inside = false;
  for (const edge of polygons(f).flat()) for (let i = 0, j = edge.length - 1; i < edge.length; j = i++) {
    const [[x1, y1], [x2, y2]] = [edge[i]!, edge[j]!];
    if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
}

function bounds(all: Position[]): [number, number, number, number] {
  const box: [number, number, number, number] = [180, 90, -180, -90];
  for (const [x, y] of all) {
    box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
  }
  return box;
}

start().catch((err: unknown) => {
  console.error(err);
  document.title = "Data didn't load";
  $("about").textContent = "The district data didn't load. If you're running this locally, run npm run pipeline first, then reload.";
});
