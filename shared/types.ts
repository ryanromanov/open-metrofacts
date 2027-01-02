/**
 * The contract between data sources, the pipeline and the site.
 * Nothing in shared/ may import Node or DuckDB: it also runs in the browser.
 */

/** Geography a source reports by. Everything is converted to districts by the core. */
export type GeoLevel = "district" | "municipality" | "zip" | "county" | "point";

export type Cadence = "daily" | "weekly" | "monthly" | "quarterly" | "yearly";

/** "usd" values are converted to constant dollars by the core. "rate" is a plain number such as homes per 1,000. */
export type Unit = "usd" | "share" | "count" | "rate";

export interface SignalDef {
  /** Unique across all plugins. */
  id: string;
  label: string;
  /** One or two plain sentences shown to users. */
  description: string;
  unit: Unit;
  /** How change over time is measured. Omit for signals where change means nothing. */
  change?: "percent" | "points";
  /** Which kind of average the value is, marked on the page. Omit for shares, counts and estimates built from several numbers. */
  average?: "mean" | "median";
  /** Used only to compute other signals; never shown. */
  hidden?: boolean;
  /** Report the total of this many years, ending with the period. For counts that jump around year to year. */
  sumYears?: number;
}

/** A signal the core computes by dividing one signal by another, from any plugin, period by period. */
export interface DerivedDef extends SignalDef {
  numerator: string;
  denominator: string;
  scale?: number;
  /** Leave the result empty when the denominator is below this. */
  minDenominator?: number;
}

/** A set of named places drawn as dots. Never part of a score. */
export interface PointLayerDef {
  id: string;
  label: string;
  description: string;
  /** What each place's date is, e.g. "Permit first issued". */
  dateLabel: string;
}

export interface MapPoint {
  name: string;
  /** YYYY-MM-DD */
  date: string;
  lat: number;
  lon: number;
}

export interface SourceInfo {
  /** Matches the plugin's folder name. */
  id: string;
  name: string;
  publisher: string;
  url: string;
  license: string;
  /** Wording the source requires on anything that uses it. */
  notice?: string;
  /** Also show the notice under the map, not only on the data page. */
  noticeOnMap?: true;
  cadence: Cadence;
  geoLevel: GeoLevel;
  /** Sources that don't report by district must use amounts that can be added up, not medians or shares. */
  signals: SignalDef[];
  derived?: DerivedDef[];
}

/** One value for one place, signal and period: the only shape plugins produce. */
export interface Observation {
  /** Census GEOID for the plugin's geoLevel, or STATE for the statewide value. */
  geoId: string;
  signal: string;
  /** Sorts chronologically as text, e.g. "2024" or "2024-06". */
  period: string;
  value: number | null;
  /** Margin of error at 90% confidence, if the source publishes one. */
  moe: number | null;
  /** The source only says the value is over this, or it was built from one like that. */
  atLeast?: boolean;
}

/** geoId for the statewide benchmark row. */
export const STATE = "STATE";

/** What the core derives from observations, per district and signal. */
export interface Metric {
  latest: number | null;
  /** The real latest value is over this one. */
  atLeast?: boolean;
  previous: number | null;
  /** Fraction for "percent" signals, share points for "points" signals. */
  change: number | null;
  /** change minus the state's change. Cancels inflation for dollar signals. */
  changeVsState: number | null;
  changeMoe: number | null;
  /** True when changeVsState is within its margin of error; null when that is unknown. */
  uncertain: boolean | null;
  /** Standardized rank of latest among all districts. */
  levelZ: number | null;
  /** Standardized changeVsState among all districts. */
  changeZ: number | null;
}

export type HighSchool =
  /** A regional high school district the town belongs to. */
  | { kind: "regional"; id: string; name: string }
  /** Another district the town pays to teach its students, starting at this grade. 0 means every grade. */
  | { kind: "sent"; id: string; name: string; from: number }
  /** Students are split between districts, so no one result fits. */
  | { kind: "several"; name: string }
  | { kind: "unknown" };

export interface District {
  id: string;
  name: string;
  county: string;
  /** Where older students go, for a district without its own high school. */
  highSchool?: HighSchool;
  /** In the fixed region set in config.json. */
  inRegion: boolean;
  /** The average spot where its people live, which decides how far away it is. */
  lat: number;
  lon: number;
  /** Ids of the markers this district carries. */
  markers: string[];
  metrics: Record<string, Metric>;
}

export interface Weight {
  signal: string;
  measure: "level" | "change";
  /** Negative means lower is better. */
  weight: number;
}

/** The one search format: presets and page controls both use it. */
export interface Query {
  weights: Weight[];
  /** Score by whichever weighted signal is best for each district, skipping missing ones, instead of adding them all up. */
  scoreBy?: "best";
  filters: {
    /** Only districts in the fixed region. */
    regionOnly?: boolean;
    /** Only districts within this many straight-line miles of a place. */
    near?: { lat: number; lon: number; miles: number };
    /** Inclusive bounds on a signal's latest value. */
    ranges?: { signal: string; min?: number; max?: number }[];
    /** Signals whose latest value must be in the upper half of all districts in the state. */
    upperHalf?: string[];
    /** Signals where being in the state's upper half on any one is enough. Missing data on the others doesn't count against a district. */
    anyUpperHalf?: string[];
    /** Signals whose latest value must be in the lower half of the area being searched: the circle, the region, or the whole state. */
    lowerHalf?: string[];
    /** Leaves out districts already in the upper half on every one of these signals. */
    notAllUpperHalf?: string[];
    /** Only districts carrying all of these markers. */
    markers?: string[];
  };
  /** Count changes that are within their margin of error as no change. */
  ignoreUncertain: boolean;
}

export interface Preset {
  id: string;
  label: string;
  /** A sentence or two shown under the view's name. The description says the rest. */
  summary: string;
  description: string;
  /** What a district needs to be included, as bullets after the description. */
  requirements?: string[];
  /** What a higher score means, for the legend. Follows "Higher means". */
  higherMeans: string;
  /** What this view's score is called. "Score" if left out. */
  scoreName?: string;
  /** Leave the markers off the map, list and controls in this view. */
  hideMarkers?: boolean;
  query: Query;
}

/** A label for districts that stand out on one signal. Shown beside the score, never part of it. */
export interface MarkerDef {
  id: string;
  label: string;
  description: string;
  signal: string;
  /** 0.2 marks the highest fifth of the state's districts. */
  topShare: number;
}

/** A heading and the ids of the signals listed under it, in order. */
export interface SignalGroup {
  label: string;
  signals: string[];
}

export interface ManifestSignal extends SignalDef {
  source: string;
  periods: string[];
}

/** A city to search around. */
export interface Center {
  /** Used in the page's address, so changing it breaks saved links. */
  id: string;
  label: string;
  lat: number;
  lon: number;
}

/** One state the site covers. Its files are in a folder named by its id. */
export interface StateInfo {
  /** Its postal code in lower case, such as "pa". */
  id: string;
  /** Its two-digit Census code, which every one of its district ids starts with. */
  fips: string;
  name: string;
  /** The cities offered, the starting one first. Any district can be a center too. */
  cities: Center[];
  /** The fixed region on region.html, for the state that has one. */
  regionLabel?: string;
  /** Something to know about every search in the state, shown under the view's summary. */
  note?: string;
}

/** What the page reads first, to know which state to load. The state it opens on comes first. */
export interface Site {
  built: string;
  displayName: string;
  /** Where feedback goes, if anywhere. */
  email?: string;
  /** Where visitors can get this site's source code, which the license requires. */
  sourceCode: string;
  states: StateInfo[];
  /** In miles, shortest first. */
  distances: number[];
  /** The distance shown first: one of the above. */
  miles: number;
}

/** Everything the site needs to know to render one state's data, whatever it holds. */
export interface Manifest {
  /** All dollar amounts are in this year's dollars. */
  dollarYear: number;
  sources: Omit<SourceInfo, "signals" | "derived">[];
  signals: ManifestSignal[];
  /** Every signal appears in exactly one group. */
  groups: SignalGroup[];
  presets: Preset[];
  markers: MarkerDef[];
  /** Each layer's dots are in "<id>.geojson", with name, date and district. */
  pointLayers: PointLayerDef[];
}
