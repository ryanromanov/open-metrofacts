/** Picks likely housing projects out of construction stormwater permits, by project name. */
import type { MapPoint } from "../../shared/types.ts";
import { shownName } from "./names.ts";

/** One line of comma-separated text with optional quotes. */
export function parseLine(line: string): string[] {
  const out: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quoted && c === '"' && line[i + 1] === '"') { field += c; i++; }
    else if (c === '"') quoted = !quoted;
    else if (c === "," && !quoted) { out.push(field); field = ""; }
    else field += c;
  }
  return [...out, field];
}

/** Means homes whatever else is in the name, such as "Oak Elementary Residential Development" on an old school site. */
const CERTAIN = /\bRESIDENTIAL (LAND )?(DEVELOPMENT|SUBDIVISION)\b/;
/** Usually means homes, unless another word says otherwise. Allows for misspellings. */
const LIKELY = /\b(TOWN ?HO(ME|USE)S?|APP?ART[A-Z]*|APTS?|PLAN OF LOTS|PRD|CONDO(MINIUM)?S?|(MULTI|SINGLE)[- ]FAMILY|RESIDENTIAL|DWELLINGS|HOUSING|MOBILE HOMES?|SU(BD|DB)IV[A-Z]*|HOMES(?!,? (INC|LLC|LP|CO)\b)|VILLAS?|(?<!REAL )ESTATES?|MANOR|RESIDENCES? (AT|OF)|(SENIOR|THE) RESIDENCES|LOFTS|COTTAGES)\b/;
/** Not homes, or homes people don't buy or rent on the open market. */
const OTHER = /\b(PIPE ?LINES?|SEWERS?|SEWAGE|WATER ?LINES?|WATER MAIN|MAINS?|GAS|WELL|PUMP|TANK|INTERCEPTOR|SCHOOL|SCH|ELEMENTARY|ACADEMY|COLLEGE|UNIVERSITY|CAMPUS|STUDENT|DORMITORY|CHURCH|TEMPLE|CEMETERY|MALL|STORE|RETAIL|SHOPPING|PLAZA|OFFICE|HOTEL|INN|RESTAURANT|BANK|COMMERCIAL|INDUSTRIAL|BUSINESS|COMMERCE|CORPORATE|WAREHOUSE|STORAGE|DISTRIBUTION|LOGISTICS|SOLAR|SUBSTATION|TRANSMISSION|FILL|BORROW|BRIDGE|TRAIL|FIELD|STADIUM|PLAYGROUND|CARE|NURSING|ASSISTED|HOSPITAL|MEDICAL|HEALTH|REHAB(ILITATION)?|DEMOLITION|DEMO|FARM OPERATION|POULTRY|BARNS?|DAIRY|AGRICULTURAL|GOLF|FUNERAL|LANDSLIDE|SLOPE|STORMWATER|BASIN|POND|STREAM|RESTORATION|WWTP|MARRIOTT|HANGAR|SIDEWALK|PARKING|PAVING|ROOF|MAINTENANCE|DOLLAR GENERAL|SHEETZ|WAWA|LANDFILL|CORRECTIONAL|GROUP HOME|SANI SEW|SEW|DRIVE-THRU|LAYDOWN|CAMP|WINERY|VINEYARDS?)\b/;
/** One household's house. Never shown: these names often identify private people. */
const ONE_HOUSE = /^RESIDENTIAL HOME$|\bRES\b|\bRESIDENCE\b(?! AT\b)|\bHOME ?SITE\b|\bSINGLE[- ]FAMILY (RESIDEN(CE|TIAL)|HOME|HOUSE|DWELLING|LOT)\b(?!.*\b(SUBDIV|DEVELOPMENT|PLAN|LOTS|HOMES|PRD))|\b(PRIVATE|NEW|PROPOSED) (HOME|HOUSE|DWELLING|RESIDENCE)\b|\b(DRIVEWAY|GARAGE|POOL|ADDITION)\b/;

/** A person's name as a project name, or a split of one owner's land. The first names are common ones; the check can't be complete. */
const PERSON = new RegExp([
  "\\bLANDS? OF\\b", "\\bMINOR\\b", "\\bLOT #?\\d+\\b", "\\bRESIDENTIAL (LOTS?|DWELLING|IMPROVEMENTS?|CONSTRUCTION)\\b", "\\bSINGLE[- ]FAMILY DETACHED (HOME|DWELLING)\\b",
  "^[A-Z]+ [A-Z]\\.? [A-Z]+\\b", "^[A-Z]+ [A-Z]+ APT$",
  "^(AARON|ABRAM|ADAM|ALAN|ALLEN|AMOS|ANDREW|ANTHONY|BENJAMIN|BRIAN|CARL|CHARLES|CHRIS|CHRISTOPHER|DANIEL|DAVID|DENISE|DENNIS|DONALD|EDWARD|ELAM|ELI|EPHRAIM|ERIC|FRANK|GARY|GEORGE|GREGORY|HAROLD|HENRY|HIRAM|ISAAC|ISRAEL|IVAN|JACOB|JAMES|JANE|JASON|JEFFREY|JOE|JOHN|JONAS|JONATHAN|JOSEPH|JOSHUA|JUSTIN|KAREN|KENNETH|KEVIN|LARRY|LEON|LEROY|LEVI|LINDA|LUKE|MARK|MARTIN|MARY|MATTHEW|MELVIN|MERVIN|MICHAEL|NATHAN|NELSON|PATRICIA|PAUL|PETER|PHILIP|RALPH|RAYMOND|RICHARD|ROBERT|ROGER|RONALD|SAMUEL|SCOTT|STEPHEN|STEVEN|SUSAN|THOMAS|TIMOTHY|VERNON|WILLIAM) (?!STREET|ST|ROAD|RD|AVENUE|AVE|DRIVE|LANE|WAY|SUBDIV|PLAN|ESTATES?|FARMS?)[A-Z']{3,}.*\\b(SUBDIV[A-Z]*|APTS?|RESIDENTIAL|DWELLINGS?|HOMES|ESTATES?|APARTMENT BUILDING)\\b",
].join("|"));

export function isHousing(name: string): boolean {
  const n = name.toUpperCase();
  if (ONE_HOUSE.test(n) || PERSON.test(n)) return false;
  return CERTAIN.test(n) || (LIKELY.test(n) && !OTHER.test(n));
}

const KEEP_UPPER = new Set(["PRD", "LLC", "LP", "II", "III", "IV", "VI", "VII", "VIII", "IX", "XI", "XII", "SR", "PA", "TND", "PUD", "LD", "HOA", "NW", "NE", "SW", "SE"]);
const SMALL = new Set(["AT", "OF", "THE", "AND", "IN", "ON", "FOR", "TO", "BY"]);

/** The files are in capitals. */
export function tidyName(name: string): string {
  return name.trim().replace(/\s+/g, " ").replace(/\s*\(?\bRENEWAL\b\)?\s*$/i, "").replace(/[\s,-]+$/, "").toUpperCase()
    .replace(/[A-Z][A-Z']*/g, (w, at: number) => (KEEP_UPPER.has(w) ? w : at > 0 && SMALL.has(w) ? w.toLowerCase() : w[0] + w.slice(1).toLowerCase()))
    .replace(/\d(St|Nd|Rd|Th)\b/g, (n) => n.toLowerCase());
}

export interface Permit { id: string; version: number; status: string; /** YYYY-MM-DD */ issued: string }
export interface Facility { id: string; name: string; lat: number; lon: number }

/** Closed, never granted, or unknown. Expired permits stay: expiry follows renewal paperwork, not construction. */
const KEEP_STATUS = new Set(["EFF", "ADC", "EXP"]);

export const isoDate = (us: string): string => (/^\d\d\/\d\d\/\d{4}$/.test(us) ? `${us.slice(6)}-${us.slice(0, 2)}-${us.slice(3, 5)}` : "");

/** Likely housing projects first permitted in the last few years of the file, oldest first. `places` adds words that names may show. */
export function housingProjects(permits: Permit[], facilities: Facility[], years: number, places?: Set<string>): MapPoint[] {
  const latest = new Map<string, Permit>();
  for (const p of permits) if (p.version >= (latest.get(p.id)?.version ?? -1)) latest.set(p.id, p);
  const newest = permits.reduce((a, p) => (p.issued > a ? p.issued : a), "");
  const from = `${Number(newest.slice(0, 4)) - years}${newest.slice(4)}`;
  const found = facilities.flatMap((f) => {
    const p = latest.get(f.id);
    if (!p || !p.issued || !KEEP_STATUS.has(p.status) || !Number.isFinite(f.lat) || !Number.isFinite(f.lon) || !f.lat || !isHousing(f.name)) return [];
    return [{ name: tidyName(f.name), date: p.issued, lat: f.lat, lon: f.lon }];
  }).sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  // A renewed project can come back under a new number, so the same name nearby is one project, dated by its first permit.
  const kept = new Map<string, MapPoint[]>();
  for (const p of found) {
    const same = kept.get(p.name) ?? [];
    if (!same.some((s) => Math.abs(s.lat - p.lat) < 0.02 && Math.abs(s.lon - p.lon) < 0.02)) kept.set(p.name, [...same, p]);
  }
  // Names are swapped last, so two projects that end up with the same plain label both stay.
  return [...kept.values()].flat().filter((p) => p.date >= from).map((p) => ({ ...p, name: shownName(p.name, places) })).sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}
