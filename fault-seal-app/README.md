# FaultSeal Pro – Fault Seal Analysis App

A browser app for screening fault seal from a single well's Depth + Gamma-Ray log.
It has no dependencies (plain HTML/JS/canvas), runs offline, and is set up as a PWA
so it can be packaged as an Android/iOS app with Capacitor later.

## What it does
| Step | Inputs / outputs |
|---|---|
| **Data loading** | LAS 2.0 or CSV/TXT (auto-detects DEPT/DEPTH/MD/TVD and GR columns, drops null values), depth in m or ft |
| **Formation tops** | Editable table or CSV import (`name,depth`); choose the target reservoir |
| **Fault & fluids** | Throw, gas/oil/custom density, brine density, optional GWC/OWC/FWL, optional aquifer ΔP offset |
| **Lithology** | Optional RHOB, NPHI (limestone units), PEF and DT are read from the same file (units auto-normalised). Low-GR rock is split into sandstone / limestone / dolomite by PEF, density–neutron apparent matrix density, density–sonic, or an Auto vote. Carbonates count as reservoir always, never (tight) or only above a porosity cut-off. Density–neutron / PEF / sonic crossplot for QC |
| **Petrophysics** | GR clean/shale (auto P5/P95), Vsh by Linear, Larionov (Tertiary/older), Clavier or Stieber, sand cut-off |
| **Triangle plot** | SGR for every footwall depth × throw, with FW/HW tops, the contact and the current throw. colour by SGR or juxtaposition (Knipe-style triangle), 11 palettes (Viridis, Cividis, Magma, Leak→Seal, SGR classes, Greyscale…), reverse, SGR range, sand–sand-only mode |
| **Throw explorer** | On the triangle plot: a throw slider (with Play animation), stratigraphic columns (FW units, HW units shifted by the throw, juxtaposition strip, FW/HW Vshale). Drag the hanging-wall column up/down or drag on the triangle; the cursor, juxtaposition and live read-out (reservoir/reservoir %, min SGR, predicted HCCH/FWL, seal margin, status, change vs the model) update instantly. *Apply to model* reruns every tab with that throw |
| **Allan diagram** | Fault-plane view along strike (Allan 1989): throw profile (elliptical, linear, constant or custom table), footwall structure (dome, tilted, flat) with along-strike dip; coloured by juxtaposition, SGR or leak risk (ΔP vs AFPD); finds the controlling leak point anywhere on the fault and the resulting FWL / column height |
| **3-D block diagram** | Interactive footwall/hanging-wall block built from the well lithology and throw (constant or Allan profile). Fault plane coloured by juxtaposition, SGR, leak risk or lithology, with FW/HW horizon cut-offs, contact and leak point. Hanging wall in place, slid down-dip to expose the fault face, or hidden; adjustable dip, height and depth window; drag to rotate, pinch/scroll to zoom, presets (oblique, face-on, cross-section, map) |
| **ΔP & HCCH** | SGR profile, ΔP across the fault vs. fault-rock threshold pressure (AFPD), supported column at each point, leak point and seal margin |
| **Sensitivity** | Predicted HCCH and SGR vs throw |
| **Report** | Auto-written HTML report (summary, inputs, methods, 9 figures incl. Allan diagrams, discussion, uncertainties, conclusions, references) → Print / Save as PDF or download |
| **Projects** | Save/open `.json` project; autosaves in the browser; light/dark theme; m-bar or ft-psi |
| **Design** | Professional zinc + petrol-teal interface defined in [`DESIGN.md`](DESIGN.md) (written with the `taste-design` / `design-md` skills from [google-labs-code/stitch-skills](https://github.com/google-labs-code/stitch-skills)); Geist / Geist Mono fonts and Lucide line icons bundled offline |

## Equations
* **Shale Gouge Ratio** (Yielding, Freeman & Needham 1997): `SGR = Σ(Vsh·Δz) / throw × 100 %`
* **Fault-rock threshold pressure** (Yielding 2002; Bretan, Yielding & Jones 2003):
  `log10 AFPD[bar] = SGR/27 − C`, with C = 0.5 (< 3 km burial), 0.25 (3–3.5 km), 0 (> 3.5 km). `a` and `C` can be edited.
* **Buoyancy / cross-fault ΔP**: `ΔP(z) = (ρw − ρhc)·g·(z_FWL − z) + ΔP_aquifer`
* **Allan diagram**: at distance x along strike, throw T(x) and footwall relief d(x); a fault point at depth z has FW stratigraphic depth s = z − d(x) and HW depth s − T(x); SGR, AFPD and the leak point are computed on the whole plane
* **Column height**: `HCCH(z) = AFPD(z) / ((ρw − ρhc)·g)`; predicted FWL = min over sand–sand windows of `z + HCCH(z)`

## Run it
```bash
cd fault-seal-app
python3 -m http.server 8765        # or: npm start
# open http://localhost:8765  → press "⚡ Demo data"
```
You can also open `index.html` directly. Offline caching needs http(s).

## Tests
```bash
npm test                            # unit tests of the calculation engine
npm start & npm run e2e             # browser end-to-end test (Playwright)
```
Two **synthetic** demo wells are included: a clastic Nile Delta style gas well (`data/demo_well.*`) and a mixed carbonate–clastic Western Desert style oil well with GR, RHOB, NPHI, PEF and DT (`data/demo_carbonate_well.*`). It is
loosely styled on Nile Delta stratigraphy and is meant for testing only.

## Convert to a mobile app (next step)
The UI is responsive and touch-enabled (drawer menu, tap tooltips). The calculation engine
(`js/fsa-core.js`) has no DOM code. To package:
```bash
cd fault-seal-app
npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios
npm run cap:android                 # copies the app to www/, creates and opens the Android Studio project
npm run cap:ios                     # macOS + Xcode
```
To share files on a phone (e.g. the report), add `@capacitor/filesystem` and `@capacitor/share`
and hook them into `download()` in `js/app.js`.

## Files
```
index.html  css/styles.css  manifest.webmanifest  sw.js  icons/
js/fsa-core.js   calculations (UMD: browser + Node)
js/plots.js      canvas plotting & colour palettes
js/figures.js    figure definitions shared by screen and report
js/block3d.js    3-D block diagram (canvas renderer, no WebGL)
fonts/           Geist + Geist Mono (SIL OFL)
DESIGN.md        design system (colours, type, components)
js/report.js     report generator & interpretation text
js/app.js        UI controller
tests/           unit + end-to-end tests
```
