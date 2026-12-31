# Architecture

New data sources must be able to plug in without changes to the core or the site. That requirement drives the design.

```
pipeline/plugins/<id>/  ->  pipeline/core/  ->  data/out/  ->  site/
  one per source            derive metrics      static files         reads the manifest
                 shared/: the contract and the query code, used by both sides
```

- **Plugins** fetch and parse one source and return observations: place, signal, period, value, margin of error. They describe their signals (label, unit, explanation, how change is measured) and do nothing else.
- **Core** finds plugins by folder, checks their output against the contract, and then runs the same steps on all of them: convert places to districts, restate dollars in one year (`dollarYear`), add up multi-year totals, compute ratios between signals, then change, change vs. the state, uncertainty and standardized values.
- **Geography** (`pipeline/core/geography.ts`) is the only place other geographies become districts. `district`, `municipality` and `zip` work today; the core refuses other levels with a clear error. A district is left empty when too much of it didn't report.
- **Manifest** (`data/out/<state>/manifest.json`) lists every source, signal, heading and preset for one state. The site builds its map colors, filters and detail panel from it and never names a signal in code.
- **Query** (`shared/types.ts`) is the one search format. Scoring runs in `shared/query.ts`, so it works in the browser.

## States
Each state in `config.json` → `states` is built on its own, into its own folder in `data/out/`, so ranks, cutoffs and scores never mix states: their tests differ. `data/out/site.json` lists the states and their cities. The page reads it first, picks the state from the center in its address (a city, or a district whose id starts with the state's code), and loads only that state. Choosing a city in another state loads the page again.

To add a state: give it an entry with its cities, and the states around it for `census-jobs`; write a plugin for its test scores, with `states: ["<code>"]` and the same signal ids as the others (`pct_grade_level`, `pct_high_school_proficient`), so the presets work; and check that each national source covers it well. A source without `states` is used everywhere. If the state lacks a signal a preset uses, the build stops: replace those parts of the preset under the state's own `presets`. Pennsylvania does this the other way round: its "Could be next" adds building permits, which the other states don't have. West Virginia's Metro Score has no minimum test score, because a search there finds only a few districts. A state's `note` is shown under the summary of every view there. Where some towns have separate elementary districts, `elementary` maps those too, each paired with the regional high school district around it. `sending` names a file listing towns that pay another district to teach their older students. The same file lists elementary districts that lie in two high school districts, so they aren't paired with either. `signals` rewords a measure that's worked out differently in one state.

## Adding a source
1. Create `pipeline/plugins/<id>/index.ts` with a default export that satisfies `SourcePlugin`; `id` must match the folder. Use `census-acs` as the example.
2. Return a `STATE` observation for each signal and period if its change should be compared with the state.
3. If it doesn't report by district, return amounts that can be added up (counts, dollars), not medians or shares. Declare ratios under `derived`; they can use signals from other plugins. Mark building blocks `hidden`.
   Set `average` to "mean" or "median" if the value is one, and the site marks it with * or **.
4. Put any options under `plugins.<id>` in `config.json`, or under the state's own `plugins` if they differ by state.
5. Run `npm run pipeline`. The signal is now on the site, under "Other" until `groups` in `config.json` puts it under a heading. It affects scores only once a preset in `config.json` gives it a weight.
6. Record the source in `docs/data-sources.md`. The site credits it on `data.html` by itself. If its terms ask for a prominent notice, set `noticeOnMap`.

Sources that share a publisher's file format can share code in a folder beside `plugins/`, such as `pipeline/pennsylvania/`.

## Outside services
The page loads its street map from OpenFreeMap (no key). If that fails, districts still draw on a plain background. The font, Lato, is served with the site. `site/licenses.ts` fills `licenses.html` with the license of every package the site ships; a new one goes in its `SHIPPED` list, and the build stops if a license is missing.

## The look
The map fills the screen and panels float over it; on narrow screens everything stacks. Every color is set once in `site/src/style.css`, for light and dark, and `main.ts` reads the map's colors from there, including the street map's. A preset's `summary` shows under its name, and its `description` is under "How this works". `requirements` adds bullets for what a district needs to be included. Keep these short: the page doesn't say that a figure from a survey (such as homes added in the 2010s) can fall on either side of a cutoff, or that missing permit data doesn't rule a district out in "Could be next". The large numbers for a chosen district are whatever the presets score or filter by, and each row in the list names the one with the most weight in that view.

Scores show as 0 to 100 (`outOf100` in `shared/query.ts`): the weighted average of where a district ranks in the state on each signal, so 50 is the middle. This is exact only for weights on levels, which are ranks; a weight on a change is not.

`site/images` has the tab icon, the phone home-screen icon and `preview.png`, the picture for shared links. The picture is a snapshot of the map, so it needs remaking if scores change a lot.

## Two ways to choose an area
The same data, scores and code (`site/src/main.ts`), on two separate pages. Each links to the other at the top.
- **By region** (`region.html`): the fixed counties in a state's `region` in `config.json`, or that whole state. Only one state has one. `filters.regionOnly` in a query, `inRegion` on a district.
- **Around a place** (`index.html`, the main page): a distance from a center.

`filters.near` in a query keeps districts within some miles of a point. A district's location (`lat`, `lon`) is the average spot where its people live, from the same blocks as `ctx.homes()`. The cities are in each state's `cities` in `config.json`, and the distances in `distances` and `miles`. The page opens on the first city of the first state. The page adds the filter to whichever preset is showing, so presets don't mention an area. `shared/distance.ts` has the math.

## The page's address
`site/src/address.ts` keeps the view, center and distance (or, on the region page, whether the whole state is shown) in the address, such as `?view=could-be-next&center=harrisburg&miles=20`. Other filters aren't kept. Renaming a preset's `id` makes old links open the starting view.

## Amounts nearby
`amountNearby` in `pipeline/core/geography.ts` adds up anything with coordinates within a distance of home, averaged over where each district's people live. Any source of places can use it, with `ctx.homes()` for where people live (`pipeline/core/homes.ts`). Distances are off by up to half a mile, so don't go below about 3 miles.

## Zip codes
A source with `geoLevel: "zip"` is split between districts by where people live, not by area. Up to 30% of a district's homes can be in zips the source doesn't list, so use zip amounts only for ratios and averages.

## Dots
A plugin can list named places instead of, or as well as, numbers: `points` holds a layer description and its own `collect`. The core finds each place's district, drops any outside the state, and writes `<layer id>.geojson`. The site draws every layer in the manifest with its own on/off box. Dots never reach a score, and the page works if their file is missing.

## Markers
A marker (`markers` in `config.json`) labels districts in the top share of the state on one signal, such as "Growing". It sits beside the score and never feeds it. A district is left out if its value might not beat the state's once its margin of error counts. A preset with `hideMarkers` leaves them off. `upperHalf` in a query keeps only districts in the upper half of the state on the listed signals, `anyUpperHalf` needs only one of them (with `scoreBy: "best"`, the score is also whichever is best), `lowerHalf` keeps only the lower half of the *area being searched* (the circle, the region or the whole state), so a home price is judged against its surroundings, and `notAllUpperHalf` leaves out districts already in the upper half on all of them.
