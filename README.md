# power-plant-lens
Data visualizations and dashboards supporting consultancy on transitioning fossil fuel power plants to renewable energy.

**Power Plant Lens** is an interactive dashboard for an energy-transition advisor who advises one national government at a time. It has three linked views:

1. **World overview**: a rotatable globe. Click a country to make it the country being advised.
2. **Country search**: type a country name, ISO code or common alias (e.g. "USA", "UK", "Holland") and press Enter.
3. **Country view**: every power plant of the selected country, coloured by fuel and sized by capacity, with insets for detached territories.

Course: TU/e JBI100 Visualization. All visual rendering is done with D3 v7; React only handles layout and state.

---

## Install and run (from a clean machine)

You only need **Node.js**. Python is not required.

1. **Install Node.js 20 LTS or newer** (Node 18.18 is the minimum) from <https://nodejs.org/>. Check it in a terminal:
   ```bash
   node --version   # should print v20.x or higher
   ```
2. **Get the code** (skip this step if you already have the folder):
   ```bash
   git clone <repository-url> power-plant-lens
   cd power-plant-lens
   git checkout feature/globe-country-view   # until this branch is merged into main
   ```
3. **Install the dependencies**. This downloads them into `node_modules/` and takes about a minute:
   ```bash
   npm install
   ```
4. **Start the dashboard**:
   ```bash
   npm run dev
   ```
   This first converts the raw CSV into the JSON files the browser needs, which takes about a second, and prints a short data report. It then starts a local server and opens the dashboard in your browser. If the browser doesn't open, go to the address it prints, usually <http://localhost:5173/>.
5. Stop the server with `Ctrl + C`.

**Production build (optional):** `npm run build` writes a static site to `dist/`. Preview it with `npm run preview`. Because the data is loaded with `fetch`, open it through a web server, not by double-clicking `index.html`.

**Sharing a view:** the selected country is kept in the URL, e.g. `http://localhost:5173/#NLD`. Reloading or sharing that link opens the same country.

### Troubleshooting
| Problem | Fix |
|---|---|
| "The data files could not be loaded" | Start with `npm run dev` (not by opening `index.html` directly). That command generates `public/data/`. |
| `npm` is not found | Node.js isn't installed or not on your PATH. Repeat step 1 and open a new terminal. |
| Port 5173 is in use | Vite picks the next free port automatically. Use the address it prints. |

---

## How to use it

| Where | Mouse / touch | Keyboard |
|---|---|---|
| Anywhere | | `/` jumps to the search field |
| Search | click a result | `↑` `↓` move, `Enter` selects, `Esc` closes (press again to clear), `Home` / `End` |
| Globe | drag to rotate, scroll or pinch to zoom, hover for details, click to select | `Tab` to the globe, then arrows rotate (`Shift` for bigger steps), `+` / `−` zoom, `Enter` selects the country at the centre |
| Country map | scroll to zoom, drag to pan, hover a plant for details, click an inset to show it in the main map | arrows pan, `+` / `−` zoom, `0` resets, `N` / `P` step through plants from largest to smallest |

---

## Project structure

```
data/                                  raw datasets (unchanged, as provided)
scripts/build-data.mjs                 preprocessing: CSV → public/data/*.json (runs automatically)
public/data/                           GENERATED, git-ignored (never edit by hand)
src/
  main.jsx, App.jsx                    entry point and page layout
  app.css                              global layout (responsive grid)
  design/tokens.css                    design tokens: the only place UI colours, type and spacing are defined
  data/fuel.js                         fuel grouping + colours, shared by the pipeline AND the UI
  state/data.jsx                       loads shared data once; usePlants(iso3) loads one country on demand
  state/selection.jsx                  shared selection state + URL hash sync (the "linking")
  components/Globe/                    globe (React shell + pure-D3 renderer)
  components/CountrySearch/            ARIA combobox, matching logic, aliases
  components/CountryView/              country map: parts (insets), encodings, canvas plant layer, legends
  components/Tooltip/                  shared tooltip
```

### Data pipeline
`scripts/build-data.mjs` reads `data/globalpowerplantdatabasev130/global_power_plant_database.csv` and the Natural Earth 1:50m country boundaries (from the `world-atlas` package), and writes:

| File | Contents |
|---|---|
| `world.topo.json` | country geometry with **ISO 3166-1 alpha-3** ids (world-atlas uses ISO numeric codes) |
| `countries.json` | one summary per country: plant count, total MW, MW and count per fuel group, data completeness |
| `plants/<ISO3>.json` | one record per plant with only the fields the UI needs; loaded on demand when a country is selected |
| `meta.json` | dataset facts used in legends and notes |
| `match-report.json` | every country that didn't match cleanly between the two sources |

The generated files are **not committed**. The CSV is the single source of truth, so the JSON can never be out of date, and teammates won't get merge conflicts on large generated files.

### Country matching report
Generated on every run; current result:

- 236 map units matched directly by ISO numeric → alpha-3 code.
- **Kosovo**: no ISO code. The database uses the non-standard `KOS`; matched by name.
- **Ashmore and Cartier Islands**: has the same ISO code as Australia (036), so it was merged into `AUS`.
- **French Guiana (`GUF`)**: Natural Earth draws it as part of France, and the database itself lists plants there under both `GUF` (6) and `FRA` (9). Nothing is re-coded. On the globe it remains part of France, and the `GUF` country view still gets its own outline. `GUF` is reachable through search.
- **Map units without an ISO code**: Somaliland, N. Cyprus, Indian Ocean Ter., Siachen Glacier. They are shown as "no data".
- **74 map units have no plants in the database** (e.g. Greenland, Chad, Somalia, many small islands). They are hatched on the globe and say "no data". The full list is in `public/data/match-report.json`.

---

## Design decisions (What / Why / How)

**Data (What):** the WRI Global Power Plant Database v1.3.0 has 34,936 plants in 167 countries. Each plant has a location (lat/lon), a quantitative attribute (capacity in MW, 1–22,500) and a categorical attribute (primary fuel, 15 values). Commissioning year is missing for 50% of plants and owner for 40%. The tooltip shows those gaps as "unknown" and never fills them in.

**Tasks (Why):** the advisor first *locates* and *selects* one country (overview → selection). They then *explore* its plants: where the fossil capacity is, how large, of what age, and who owns it. Comparison of countries is the next milestone; the state model already holds a separate `comparison` set for it.

**Encodings (How):**
| Channel | Encodes | Why |
|---|---|---|
| position (equal-area map) | plant location | Spatial data. An azimuthal equal-area projection centred on each area keeps plant density truthful, unlike Web Mercator's inflated high latitudes. |
| circle **area** (`d3.scaleSqrt`) | capacity | We judge circles by area, so radius ∝ value would exaggerate large plants. The domain is global (0–22,500 MW), so a circle means the same MW in every country. Plants under ≈ 90 MW are drawn at a 1.75 px minimum so they stay visible (stated in the legend). |
| hue | fuel group (9) | Hue is the strongest channel for categories. Okabe–Ito colours are colour-blind safe. Fossil fuels are dark or warm, nuclear has its own hue, and renewables are cool, yellow or green. |
| one accent colour | selection | Colour is reserved for data. The indigo accent is not a fuel hue, so "selected" can't be read as a fuel. |
| hatching + paler tone | "no data" | Two channels, so no data is never mistaken for low capacity. |

**Fuel groups** (defined in `src/data/fuel.js`):
| Group | Raw `primary_fuel` values |
|---|---|
| Coal | Coal, Petcoke |
| Oil | Oil |
| Gas | Gas |
| Nuclear | Nuclear |
| Hydro | Hydro |
| Wind | Wind |
| Solar | Solar |
| Other renewables | Biomass, Geothermal, Wave and Tidal, Waste |
| Other / storage | Storage, Cogeneration, Other |

*Waste* is grouped as renewable by team decision. Note that the IEA and the EU count only the biodegradable part of municipal waste (about half) as renewable. Changing this is a one-line edit in `fuel.js`.

**Other choices:**
- **Insets for detached areas** (`parts.js`): fitting the whole USA or France into one box makes the mainland tiny. Polygons more than 400 km apart become separate boxes, each fitted with its own projection, and any box can be swapped into the main map. Plants whose coordinates fall *outside* the country outline are shown in their own box labelled "Outside the outline". These are either territories that Natural Earth maps separately (Puerto Rico and Guam for the USA) or coordinate errors in the source data (e.g. a Dutch plant located in Indiana, Spanish plants with swapped lat/lon). We show them as recorded rather than silently dropping them.
- **Canvas for plants and the globe**: the USA has 9,833 plants and the globe has about 240 detailed shapes, both redrawn every frame while zooming or rotating. Canvas keeps this at about 2 ms per frame (measured: 9,833 US plants on a retina screen). Hit-testing uses a `d3.quadtree` for plants and `projection.invert` + `d3.geoContains` for countries. Static map context and legends stay in SVG.
- **Semantic zoom**: zooming moves plants apart but keeps circle sizes, so overlapping plants separate and the size legend stays valid.
- **Draw order**: plants are drawn largest first, so small plants on top are never hidden. Hover picks the top-most circle.
- **Globe rotation**: versor (quaternion) dragging keeps the grabbed point under the cursor and behaves at the poles. Selecting a country animates along a great circle (`d3.geoInterpolate`). With `prefers-reduced-motion` it jumps instead.

**Accessibility:**
- Everything works by keyboard (see the table above), with visible focus rings.
- The search follows the WAI-ARIA combobox pattern.
- Live regions announce search results and keyboard-stepped plants.
- Text colours meet WCAG AA (contrast ratios are listed in `tokens.css`).

### Adding a view later
Write a self-contained component that reads `useSelection()` and `useData()` and place it in `App.jsx`. No existing view needs to change. For comparisons, call `actions.toggleComparison(iso3)` (e.g. on shift-click in `Globe.jsx`, where the hook point is marked) and read `state.comparison`. It is already kept in the URL (`#NLD;compare=DEU,BEL`).

---

## Sources and AI assistance

### Datasets
| Dataset | Use | Licence |
|---|---|---|
| [Global Power Plant Database v1.3.0](https://datasets.wri.org/dataset/globalpowerplantdatabase), World Resources Institute (2021) | all plant data | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [Natural Earth](https://www.naturalearthdata.com/) Admin 0 countries, 1:50m (v4.1.0), via [world-atlas](https://github.com/topojson/world-atlas) 2.0.2 | country boundaries | Natural Earth: public domain; world-atlas: ISC |

Citation: Global Energy Observatory, Google, KTH Royal Institute of Technology in Stockholm, Enipedia, World Resources Institute. 2019. *Global Power Plant Database*. Published on Resource Watch and Google Earth Engine.

The other files in `data/` (World Energy Consumption, climate change dataset) are not used in this milestone.

### Libraries
| Library | Version | Use | Licence |
|---|---|---|---|
| [D3](https://d3js.org/) | 7.9.0 | all rendering: projections, scales, paths, zoom, transitions, quadtree | ISC |
| [React](https://react.dev/) + react-dom | 18.3.1 | layout, state, search UI | MIT |
| [topojson-client](https://github.com/topojson/topojson-client) | 3.1.0 | TopoJSON → GeoJSON in the browser | ISC |
| [versor](https://github.com/d3/versor) | 1.0.1 | quaternion maths for globe dragging | ISC |
| [Vite](https://vite.dev/) + @vitejs/plugin-react | 6.4.6 / 4.7.0 | dev server and build (dev only) | MIT |
| [topojson-server](https://github.com/topojson/topojson-server) | 3.0.1 | re-encode geometry with ISO3 ids (build only) | ISC |
| [i18n-iso-countries](https://github.com/michaelwittig/node-i18n-iso-countries) | 7.14.0 | ISO numeric ↔ alpha-3 table (build only) | MIT |
| [d3-dsv](https://github.com/d3/d3-dsv) | 3.0.1 | CSV parsing (build only) | ISC |

Techniques and references:
- Okabe, M. & Ito, K. (2008), *Color Universal Design* (colour palette).
- Versor dragging after Jason Davies and Mike Bostock.
- WAI-ARIA Authoring Practices 1.2, combobox pattern.

### AI assistance
This milestone was built with **Claude Code (Anthropic, model Claude Opus 5.5)**, used as a coding assistant under the team's direction:

- **Generated with AI support:**
  - nearly all code in this milestone: `scripts/build-data.mjs` and everything in `src/`
  - the code comments
  - this README
  - the inspection of the CSV's actual columns and values
  - the country-matching analysis
- **Decided by the team:**
  - the task and requirements: D3 for rendering, the three linked views, the encodings asked for
  - grouping *Waste* under renewables
  - showing detached territories as separate inset boxes
  - generating the data at build time instead of committing it
- The AI found the data issues reported above (the Kosovo code, French Guiana coded under two countries, Australia's duplicate ISO code, and plants with coordinates outside their country). They were checked against the raw data.

The team is responsible for reviewing the code and the design rationale before submission.
