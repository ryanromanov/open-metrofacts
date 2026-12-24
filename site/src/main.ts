import { Map as MapView, NavigationControl, setWorkerUrl, type GeoJSONSource, type StyleSpecification } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import { circle, milesBetween } from "../../shared/distance.ts";
import { areaCutoff, areaValues, halfFilters, inArea, matches, misses, nearMiss, pastNotYet, runQuery, type Result } from "../../shared/query.ts";
import type { Center, District, Manifest, ManifestSignal, PointLayerDef, Preset, Query } from "../../shared/types.ts";
import { readAddress, writeAddress, type Place } from "./address.ts";
import { changeText, day, list, NOTES, plural, rewards, title, value } from "./format.ts";

// Nothing in this file names a signal: everything comes from manifest.json, so new plugins just appear.

setWorkerUrl(workerUrl);

// The basemap is light in both themes, so map colors don't change with the theme.
const RAMP = ["#cce3fd", "#84b9f3", "#338ced", "#1b64be", "#0e3d7e"];
const LINE = "#ffffff";
const INK = "#191919";
const MARK = "#c2410c";
const STRIPE = "#5b6b7f";
const DOT = "#a21caf";
const LIST_LENGTH = 25;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

interface Props {
  className?: string; textContent?: string; href?: string; type?: string; placeholder?: string; checked?: boolean;
  onclick?: () => void; onchange?: () => void; oninput?: () => void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: (Node | string)[]) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

async function json<T>(name: string): Promise<T> {
  const res = await fetch(`./${name}`);
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  return res.json() as Promise<T>;
}

/** Keyless street map for orientation. The page still works without it. */
async function basemap(): Promise<StyleSpecification> {
  try {
    const res = await fetch("https://tiles.openfreemap.org/styles/positron", { signal: AbortSignal.timeout(5000) });
    if (res.ok) return (await res.json()) as StyleSpecification;
  } catch { /* fall through to a plain background */ }
  return { version: 8, sources: {}, layers: [{ id: "background", type: "background", paint: { "background-color": "#f5f5f4" } }] };
}

/** Diagonal stripes on a clear background, drawn so the tile repeats without a seam. */
function stripes(size = 16): ImageData {
  const ctx = Object.assign(document.createElement("canvas"), { width: size, height: size }).getContext("2d")!;
  ctx.strokeStyle = STRIPE;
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
async function loadDots(layers: PointLayerDef[]): Promise<{ layer: PointLayerDef; dots: GeoJSON.FeatureCollection }[]> {
  const found = await Promise.allSettled(layers.map(async (layer) => ({ layer, dots: await json<GeoJSON.FeatureCollection>(`${layer.id}.geojson`) })));
  return found.flatMap((f) => (f.status === "fulfilled" ? [f.value] : (console.error(f.reason), [])));
}

async function start() {
  const [manifest, districts, shapes, style] = await Promise.all([
    json<Manifest>("manifest.json"),
    json<District[]>("districts.json"),
    json<GeoJSON.FeatureCollection>("districts.geojson"),
    basemap(),
  ]);
  const pointLayers = await loadDots(manifest.pointLayers);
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
  const cutoff = () => !!(query.filters.upperHalf?.length || query.filters.lowerHalf?.length);
  const markers = () => (preset.hideMarkers ? [] : manifest.markers);
  const badges = (d: District) => markers().filter((m) => d.markers.includes(m.id)).map((m) => el("span", { className: "badge", textContent: m.label }));

  const cities = manifest.centers.places;
  const opening: Place = { view: manifest.presets[0]!.id, center: cities[0]!.id, miles: manifest.centers.miles, regionOnly: true };
  const asked = readAddress(location.search, opening, { views: manifest.presets.map((p) => p.id), centers: new Set([...cities.map((c) => c.id), ...byId.keys()]), distances: manifest.centers.distances });
  /** The place distances are measured from: a city, or a district someone chose. */
  let center: Center = placeOf(asked.center);
  /**
   * Two separate pages over the same data and scores: index.html searches around a center, region.html covers a fixed region.
   * The settings are kept outside the presets so they survive switching views.
   */
  const method = document.documentElement.dataset.area === "region" ? "region" : "center";
  /** Miles from the center, or null for the whole state. */
  let miles: number | null = asked.miles;
  let regionOnly = asked.regionOnly;
  let preset: Preset = manifest.presets.find((p) => p.id === asked.view)!;
  let query: Query = fresh(preset);
  let colorBy = "score";
  let selected: string | null = null;
  let results: Result[] = [];
  /** What "the lower half" is measured against, for the area on screen. */
  let area = areaValues(districts, query);

  document.title = manifest.displayName;
  $("title").textContent = manifest.displayName;
  const notes = () => el("div", { className: "notes" }, el("p", { textContent: NOTES.mean }), el("p", { textContent: NOTES.median }));
  $("sources").append(
    el("p", {}, method === "center"
      ? el("a", { href: "./region.html", textContent: `See the ${manifest.regionLabel} instead` })
      : el("a", { href: "./", textContent: `Search around a city instead` })),
    notes(),
    ...manifest.sources.map((s) => el("p", {}, "Data: ", el("a", { href: s.url, textContent: s.name }), `, ${s.publisher}. ${s.notice ?? ""}`)),
    el("p", { textContent: `Dollar amounts are in ${manifest.dollarYear} dollars. Updated ${manifest.built}.` }),
    el("p", {}, `${manifest.displayName} is open source, under the AGPL. `, el("a", { href: manifest.sourceCode, textContent: "Get the source code" })),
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
  const inWords = () => (method === "center" && miles !== null ? `within ${miles} miles of ${center.label}` : method === "region" && regionOnly ? `in the ${manifest.regionLabel}` : `in ${manifest.state}`);
  const ring = () => (method === "region" || miles === null ? [] : circle(center, miles));
  const where = (d: District) => `${d.county} County${d.id === center.id ? ", your center" : method === "center" ? `, ${plural(Math.round(milesBetween(center, d)), "mile")} from ${center.label}` : ""}`;
  /** Whether part of the circle is outside every district, and so in another state. */
  const crossesBorder = () => ring().some((p) => !shapes.features.some((f) => contains(f, p)));
  let cut = crossesBorder();
  const view = () => bounds(ring().length ? ring() : shapes.features.filter((f) => inArea(byId.get(String(f.properties?.id))!, query)).flatMap(points));
  /** The circle, and a dot at its center. */
  const around = (): GeoJSON.FeatureCollection => ({
    type: "FeatureCollection",
    features: !ring().length ? [] : [
      { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: ring() } },
      { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [center.lon, center.lat] } },
    ],
  });

  const map = new MapView({ container: "map", style, bounds: view(), fitBoundsOptions: { padding: 24 } });
  map.addControl(new NavigationControl({ showCompass: false }), "top-right");
  // "load" would wait for every street map tile first.
  map.once("style.load", () => {
    const firstLabel = map.getStyle().layers.find((l) => l.type === "symbol")?.id;
    map.addSource("districts", { type: "geojson", data: shapes, promoteId: "id" });
    map.addLayer({
      id: "fill", type: "fill", source: "districts",
      paint: {
        "fill-color": ["coalesce", ["feature-state", "color"], "rgba(0,0,0,0)"],
        "fill-opacity": 0.78,
      },
    }, firstLabel);
    map.addImage("stripes", stripes(), { pixelRatio: 2 });
    map.addLayer({ id: "near", type: "fill", source: "districts", paint: { "fill-pattern": "stripes", "fill-opacity": 0.6 }, filter: ["==", ["get", "id"], ""] }, firstLabel);
    map.addLayer({ id: "borders", type: "line", source: "districts", paint: { "line-color": LINE, "line-width": 1 } }, firstLabel);
    map.addLayer({ id: "marked", type: "line", source: "districts", paint: { "line-color": MARK, "line-width": 2.5 }, filter: ["==", ["get", "id"], ""] }, firstLabel);
    map.addLayer({ id: "selected", type: "line", source: "districts", paint: { "line-color": INK, "line-width": 3 }, filter: ["==", ["get", "id"], ""] });
    map.addSource("around", { type: "geojson", data: around() });
    map.addLayer({ id: "circle", type: "line", source: "around", filter: ["==", ["geometry-type"], "LineString"], paint: { "line-color": INK, "line-width": 1.5, "line-dasharray": [3, 3] } });
    map.addLayer({ id: "center", type: "circle", source: "around", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-color": INK, "circle-radius": 5, "circle-stroke-color": LINE, "circle-stroke-width": 2 } });
    for (const { layer, dots } of pointLayers) {
      map.addSource(`dots-${layer.id}`, { type: "geojson", data: dots });
      map.addLayer({
        id: `dots-${layer.id}`, type: "circle", source: `dots-${layer.id}`,
        paint: { "circle-color": DOT, "circle-radius": ["interpolate", ["linear"], ["zoom"], 7, 3.5, 12, 7], "circle-stroke-color": LINE, "circle-stroke-width": 1.5 },
      });
    }
    paint();

    const tip = $("tooltip");
    const place = (point: { x: number; y: number }) => {
      tip.hidden = false;
      tip.style.left = `${Math.min(point.x + 14, map.getContainer().clientWidth - 230)}px`;
      tip.style.top = `${Math.min(point.y + 14, map.getContainer().clientHeight - 130)}px`;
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
    map.on("mousemove", "fill", (e) => {
      const d = byId.get(String(e.features?.[0]?.id));
      if (!d || showDots(e.point, 1)) return;
      const text = colorBy === "score" ? rankText(d.id) : value(signals.get(colorBy)!, d.metrics[colorBy]?.latest);
      const result = colorBy === "score" ? results.find((r) => r.district.id === d.id) : undefined;
      tip.replaceChildren(el("strong", { textContent: d.name }), ...badges(d), el("div", { textContent: text }),
        ...(result ? [el("div", { className: "muted", textContent: reasons(result) })] : []));
      place(e.point);
    });
    map.on("mouseleave", "fill", () => { tip.hidden = true; map.getCanvas().style.cursor = ""; });
    map.on("click", "fill", (e) => { if (!showDots(e.point, 6)) select(String(e.features?.[0]?.id)); });
  });

  function rankText(id: string): string {
    const i = results.findIndex((r) => r.district.id === id);
    if (i < 0) return whyNot(byId.get(id)!);
    return `Ranked ${i + 1} of ${results.length}`;
  }

  /** Why a district has no rank, naming every filter it fails. */
  function whyNot(d: District): string {
    if (matches(d, query, area)) return "Not ranked: some data is missing";
    const { ranges = [], markers = [] } = query.filters;
    const reasons: string[] = [];
    if (!inArea(d, query)) reasons.push(method === "region" ? `outside the ${manifest.regionLabel}` : `more than ${miles} miles from ${center.label}`);
    for (const m of misses(d, query, area)) {
      const s = signals.get(m.signal)!;
      reasons.push(m.latest === null ? `no data for ${s.label.toLowerCase()}`
        : `${s.label.toLowerCase()} is ${value(s, m.latest)}, ${m.near ? "just " : ""}${m.half === "upper" ? `below the cutoff of ${value(s, cutoffs.get(s.id))}` : `above the cutoff of ${value(s, areaCutoff(area, s.id))} for districts ${inWords()}`}`);
    }
    const past = pastNotYet(d, query);
    const listed = list((query.filters.notAllUpperHalf ?? []).map((id) => signals.get(id)!.label.toLowerCase()));
    if (past) reasons.push(past === "already" ? `already in the upper half of ${manifest.state} for ${listed}` : `some data is missing for ${listed}`);
    for (const r of ranges) {
      const s = signals.get(r.signal)!;
      const v = d.metrics[r.signal]?.latest;
      if ((r.min === undefined && r.max === undefined) || (v != null && v >= (r.min ?? -Infinity) && v <= (r.max ?? Infinity))) continue;
      reasons.push(v == null ? `no data for ${s.label.toLowerCase()}` : `${s.label.toLowerCase()} is ${value(s, v)}, outside your filter`);
    }
    for (const id of markers) if (!d.markers.includes(id)) reasons.push(`not marked "${manifest.markers.find((m) => m.id === id)!.label}"`);
    return `Not ranked: ${reasons.join("; ")}`;
  }

  /** What pushed this district up the list, in plain words. */
  function reasons(r: Result): string {
    // When nothing is about change, the values themselves say more than "higher" and "lower".
    if (r.contributions.every((c) => c.measure === "level")) {
      const shown = new Set([...r.contributions.map((c) => c.signal), ...halfFilters(preset.query)]);
      return [...shown].map((id) => `${signals.get(id)!.label}: ${value(signals.get(id)!, r.district.metrics[id]?.latest)}`).join(". ");
    }
    const parts = r.contributions.filter((c) => c.points > 0).sort((a, b) => b.points - a.points).map((c) => rewards(signals.get(c.signal)!, c));
    return parts.length ? parts.join(". ") : "Nothing raises its score";
  }

  /** Says what the colors mean, for whatever the map is showing right now. */
  function renderAbout() {
    const signal = signals.get(colorBy);
    if (signal) {
      $("about").replaceChildren(
        el("h2", { textContent: `Map shows: ${title(signal)}` }),
        el("p", { textContent: `${signal.description} Darker means higher.` }),
        el("p", { className: "muted", textContent: "The list below is still ordered by overall score." }));
      return;
    }
    const total = query.weights.reduce((sum, w) => sum + Math.abs(w.weight), 0);
    const n = results.length;
    const tooSmall = (w: Query["weights"][number]) => results.filter((r) => r.district.metrics[w.signal]?.uncertain === true).length;
    const parts = [...query.weights].sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight)).map((w) => {
      const noisy = w.measure === "change" ? tooSmall(w) : 0;
      return el("li", {},
        el("div", { className: "top" }, el("span", { textContent: w.measure === "level" ? `${title(signals.get(w.signal)!)} (${w.weight < 0 ? "lower" : "higher"} is better)` : rewards(signals.get(w.signal)!, w) }), el("span", { className: "num", textContent: `${Math.round((Math.abs(w.weight) / total) * 100)}%` })),
        ...(noisy ? [el("div", { className: "muted", textContent: `Too small to be sure of in ${noisy} of ${n} districts${query.ignoreUncertain ? ", so not counted there" : ""}` })] : []));
    });

    const levels = query.weights.filter((w) => w.measure === "level");
    const unproven = results.filter((r) => r.contributions.every((c) => c.measure === "level" || r.district.metrics[c.signal]?.uncertain === true)).length;
    const notice: string[] = [];
    if (cutoff()) {
      const near = districts.filter((d) => nearMiss(d, query, area)).length;
      notice.push(`${n ? `${plural(n, "district")} ${n === 1 ? "qualifies" : "qualify"}.` : `No district ${inWords()} qualifies. Try turning off one of the limits below, or a longer distance.`}${near ? ` ${near === 1 ? "The striped one just misses: it's" : `${near} striped ones just miss: they're`} within 10 percentile points of a cutoff.` : ""}${(query.filters.lowerHalf ?? []).map((id) => ` For districts ${inWords()}, the cutoff for ${signals.get(id)!.label.toLowerCase()} is ${value(signals.get(id)!, areaCutoff(area, id))}.`).join("")} Click any district to see why it isn't ranked.`);
    }
    if (levels.length < query.weights.length && unproven > 0) {
      notice.push(query.ignoreUncertain && levels.length
        ? `For ${unproven} of ${n} districts, the color shows only this: ${list(levels.map((w) => rewards(signals.get(w.signal)!, w).toLowerCase()))}.`
        : `For ${unproven} of ${n} districts, every change is within the margin of error, so the rank may be chance.`);
    }
    const missing = districts.filter((d) => matches(d, query, area)).length - n;
    if (missing) notice.push(`${missing} ${missing === 1 ? "district isn't" : "districts aren't"} ranked or colored because some data is missing.`);
    if (cut) notice.push(`This covers ${manifest.state} only, so places across the state line are missing.`);
    if (manifest.notIncluded.length) notice.push(`Not included yet: ${list(manifest.notIncluded)}.`);
    $("about").replaceChildren(
      el("h2", { textContent: `Map shows: ${preset.label}` }),
      el("p", { textContent: preset.description }),
      el("h3", { textContent: "What goes into the score" }),
      el("ul", {}, ...parts),
      ...(notice.length ? [el("p", { className: "notice", textContent: notice.join(" ") })] : []),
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
    if (map.getSource("districts")) {
      map.removeFeatureState({ source: "districts" });
      for (const [id, v] of entries) map.setFeatureState({ source: "districts", id }, { color: RAMP[bin(v)] });
      map.setFilter("near", ["in", ["get", "id"], ["literal", districts.filter((d) => nearMiss(d, query, area)).map((d) => d.id)]]);
      const shown = new Set(results.map((r) => r.district.id));
      map.setFilter("marked", ["in", ["get", "id"], ["literal", districts.filter((d) => markers().some((m) => d.markers.includes(m.id)) && shown.has(d.id)).map((d) => d.id)]]);
      for (const { layer } of pointLayers) {
        map.setLayoutProperty(`dots-${layer.id}`, "visibility", dotsOn.has(layer.id) ? "visible" : "none");
        map.setFilter(`dots-${layer.id}`, ["in", ["get", "district"], ["literal", districts.filter((d) => inArea(d, query)).map((d) => d.id)]]);
      }
      map.setFilter("selected", ["==", ["get", "id"], selected ?? ""]);
    }

    const signal = signals.get(colorBy);
    const edges = [sorted[0] ?? 0, ...cuts, sorted.at(-1) ?? 0];
    const labels = signal
      ? RAMP.map((_, i) => `${value(signal, edges[i])} to ${value(signal, edges[i + 1])}`)
      : ["Lowest fifth", "Second-lowest fifth", "Middle fifth", "Second-highest fifth", "Highest fifth"];
    $("legend").replaceChildren(
      el("strong", { textContent: signal ? title(signal) : "Overall score" }),
      el("p", { className: "muted", textContent: signal ? "Darker means higher" : `Darker means ${preset.darkerMeans}` }),
      ...(signal?.average ? [el("p", { className: "muted", textContent: NOTES[signal.average] })] : []),
      ...(sorted.length ? RAMP.map((color, i) => {
        const swatch = el("span", { className: "swatch" });
        swatch.style.background = color;
        return el("div", { className: "row" }, swatch, labels[i]!);
      }).reverse() : [el("div", { textContent: "No districts match" })]),
      ...(cutoff() ? [el("div", { className: "row" }, el("span", { className: "swatch striped" }), "Just missed the cutoff")] : []),
      ...markers().map((m) => {
        const swatch = el("span", { className: "swatch" });
        swatch.style.border = `2.5px solid ${MARK}`;
        return el("div", { className: "row" }, swatch, m.label);
      }),
      ...pointLayers.filter((p) => dotsOn.has(p.layer.id)).map(({ layer }) => {
        const swatch = el("span", { className: "dot" });
        swatch.style.background = DOT;
        return el("div", { className: "row" }, swatch, layer.label);
      }),
    );
  }

  function select(id: string | null) {
    selected = id;
    render();
    if (id) $("detail").scrollIntoView({ block: "nearest" });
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
        : `The ${c.measure === "level" ? "current value" : "change"} ${c.points < 0 ? "lowers" : "raises"} the score by ${Math.abs(c.points).toFixed(2)}.`)
      .join(" ");
    box.replaceChildren(
      el("div", { className: "head" },
        el("div", {}, el("h2", { textContent: d.name }), ...badges(d), el("p", { className: "muted", textContent: `${where(d)}. ${rankText(d.id)}${result ? `, overall score ${result.score.toFixed(2)}` : ""}.` }),
          ...(method === "center" && d.id !== center.id ? [el("button", { type: "button", className: "link", textContent: "Center here", onclick: () => { centerOn(d.id); box.querySelector("button")?.focus(); } })] : [])),
        el("button", { type: "button", className: "link", textContent: "Close", onclick: () => select(null) })),
      ...groups.flatMap((g) => [el("h3", { className: "group", textContent: g.label }), ...g.signals.map((s) => {
        const m = d.metrics[s.id]!;
        return el("div", { className: "signal" },
          el("div", { className: "top" }, el("strong", { textContent: title(s) }), el("span", { className: "value", textContent: value(s, m.latest) })),
          el("p", { className: "muted", textContent: [changeText(s, m, s.periods, manifest.state), scoreLine(s)].filter(Boolean).join(" ") }),
          el("details", { className: "muted" }, el("summary", { textContent: "What this means" }), s.description));
      })]),
      ...(dotsOn.size ? [el("h3", { className: "group", textContent: "Dots on the map" })] : []),
      ...pointLayers.filter((p) => dotsOn.has(p.layer.id)).map(({ layer, dots }) => {
        const here = dots.features.filter((f) => f.properties?.district === d.id).reverse();
        return el("div", { className: "signal" },
          el("div", { className: "top" }, el("strong", { textContent: `${layer.label} found` }), el("span", { className: "value", textContent: String(here.length) })),
          ...(here.length ? [el("ul", { className: "places" }, ...here.map((f) => el("li", {}, `${f.properties!.name} `, el("span", { className: "muted", textContent: `${layer.dateLabel} ${day(f.properties!.date)}` }))))] : []));
      }),
      notes(),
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
    $("results").replaceChildren(
      el("h2", { textContent: results.length > LIST_LENGTH ? `Top ${LIST_LENGTH} of ${results.length} districts by overall score` : `${plural(results.length, "district")} by overall score` }),
      el("ol", {}, ...results.slice(0, LIST_LENGTH).map((r, i) => {
        const d = r.district;
        const row = el("button", { type: "button", onclick: () => select(d.id) },
          el("span", { className: "num", textContent: String(i + 1) }),
          el("span", {}, d.name, ...badges(d), el("div", { className: "muted", textContent: where(d) }), el("div", { className: "muted", textContent: reasons(r) })));
        row.setAttribute("aria-current", String(d.id === selected));
        return el("li", {}, row);
      })),
    );
    renderAbout();
    renderDetail();
    paint();
  }

  /** Applies a new area to the query, the circle and the map. */
  function moveTo() {
    limit(query);
    cut = crossesBorder();
    map.getSource<GeoJSONSource>("around")?.setData(around());
    map.fitBounds(view(), { padding: 24, animate: !matchMedia("(prefers-reduced-motion: reduce)").matches });
    render();
  }

  /** Measures from another place. */
  function centerOn(id: string) {
    center = placeOf(id);
    // A center does nothing for the whole state, so go back to a distance.
    miles ??= manifest.centers.miles;
    moveTo();
    renderControls();
  }

  function renderControls() {
    const field = (label: string, input: HTMLElement) => el("label", { className: "field" }, label, input);
    const check = (label: string, checked: boolean, set: (on: boolean) => void) => {
      const input = el("input", { type: "checkbox", checked, onchange: () => { set(input.checked); render(); } });
      return el("label", { className: "check" }, input, label);
    };
    const half = (key: "upperHalf" | "lowerHalf" | "notAllUpperHalf", label: (names: string) => string) => {
      const ids = preset.query.filters[key];
      return ids?.length ? [check(label(list(ids.map((id) => signals.get(id)!.label.toLowerCase()))), !!query.filters[key]?.length, (on) => (query.filters[key] = on ? ids : []))] : [];
    };
    const color = el("select", { onchange: () => { colorBy = color.value; renderAbout(); paint(); } },
      new Option("Overall score", "score"), ...groups.map((g) => {
        const group = el("optgroup", {}, ...g.signals.map((s) => new Option(title(s), s.id)));
        group.label = g.label;
        return group;
      }));
    color.value = colorBy;

    const distance = el("select", { onchange: () => { miles = distance.value === "" ? null : Number(distance.value); moveTo(); } }, ...manifest.centers.distances.map((n) => new Option(`Within ${n} miles`, String(n))), new Option(`Anywhere in ${manifest.state}`, ""));
    distance.id = "distance";
    distance.value = miles === null ? "" : String(miles);

    const from = el("select", { onchange: () => { centerOn(from.value); $("center").focus(); } }, ...cities.map((c) => new Option(c.label, c.id)),
      ...(cities.includes(center) ? [] : [new Option(center.label, center.id)]));
    from.id = "center";
    from.value = center.id;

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

    const nodes: HTMLElement[] = [];
    if (manifest.presets.length > 1) {
      const picker = el("select", { onchange: () => usePreset(picker.value) }, ...manifest.presets.map((p) => new Option(p.label, p.id)));
      picker.value = preset.id;
      nodes.push(field("Looking for", picker));
    }
    nodes.push(
      ...(method === "center" ? [
        field("Search around", from),
        field("Distance", distance),
        el("p", { className: "muted hint", textContent: "In a straight line, to where each district's people live on average. To measure from somewhere else, click a district and choose \"Center here\"." }),
      ] : [check(`${manifest.regionLabel} only`, regionOnly, (on) => { regionOnly = on; moveTo(); })]),
      field("Color the map by", color),
      ...half("upperHalf", (names) => `Only the upper half of ${manifest.state} for ${names}`),
      ...half("lowerHalf", (names) => `Only the lower half of the search area for ${names}`),
      ...half("notAllUpperHalf", (names) => `Leave out districts already in the upper half for ${names}`),
      ...markers().map((m) => check(`"${m.label}" districts only`, !!query.filters.markers?.includes(m.id),
        (on) => (query.filters.markers = [...(query.filters.markers ?? []).filter((id) => id !== m.id), ...(on ? [m.id] : [])]))),
      ...pointLayers.map(({ layer }) => el("div", {},
        check(`Show ${layer.label.toLowerCase()}`, dotsOn.has(layer.id), (on) => { on ? dotsOn.add(layer.id) : dotsOn.delete(layer.id); }),
        el("details", { className: "muted indent" }, el("summary", { textContent: "About these dots" }), layer.description))),
      ...(query.weights.some((w) => w.measure === "change") ? [check("Ignore changes within the margin of error", query.ignoreUncertain, (on) => (query.ignoreUncertain = on))] : []),
      el("details", {}, el("summary", { textContent: "Filter by value" }),
        ...groups.flatMap((g) => [el("h3", { className: "group", textContent: g.label }),
          ...g.signals.map((s) => el("div", { className: "range" }, `${title(s)}${s.unit === "share" ? " (%)" : s.unit === "usd" ? " ($)" : ""}`, bound(s, "min"), bound(s, "max")))])),
    );
    $("controls").replaceChildren(...nodes);
  }

  function usePreset(id: string) {
    preset = manifest.presets.find((x) => x.id === id)!;
    query = fresh(preset);
    renderControls();
    render();
  }
  usePreset(preset.id);
}

type Position = [number, number];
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
