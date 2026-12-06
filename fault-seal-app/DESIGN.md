# Design System: FaultSeal Pro

This file is the design spec for the app. It follows the `taste-design` /
`design-md` format from [google-labs-code/stitch-skills](https://github.com/google-labs-code/stitch-skills).
It is the source of truth for colours, type and components. You can also paste
it into Google Stitch to generate new screens in the same style.

## 1. Visual Theme & Atmosphere
A calm, cockpit-dense geoscience workstation: an interpretation package, not a
consumer app. The data figures carry the colour; the interface around them is
quiet neutral zinc with a single petrol-teal accent.
- Density 7, "Daily App Balanced" to "Cockpit Dense": many inputs, each easy to scan.
- Variance 3, "Predictable Symmetric": a left input rail and a results canvas, always in the same place.
- Motion 3, "Static Restrained": short transitions on hover and focus only, nothing that pulls the eye from a plot.

## 2. Color Palette & Roles
Light
- **Rock Flour Canvas** (#F6F6F7): app background.
- **Core Tray White** (#FFFFFF): cards, toolbars, figure surfaces.
- **Sample Bag Grey** (#F1F1F3): inputs, secondary surfaces, the inactive track of a slider.
- **Hairline Zinc** (#E4E4E7): 1 px structural borders and dividers.
- **Charcoal Ink** (#18181B): primary text. Never pure black.
- **Muted Steel** (#71717A): secondary text, units, hints.
- **Petrol Teal** (#0F766E): the only accent. Used for primary buttons, the active tab, focus rings and the slider thumb.
  Hover state is Deep Petrol (#115E59); the tint is Teal Wash (#E6F2F1).

Dark
- Canvas #0E0E10 · Surface #161619 · Surface-2 #1E1E22 · Border #2B2B31 · Ink #F4F4F5 · Muted #A1A1AA · Accent #2DA89A.

Semantic colours (status only, never decoration)
- **Seal Green** (#15803D): sealing.
- **Capacity Amber** (#B45309): at capacity or limited.
- **Leak Red** (#B91C1C): leaking.

Figure colours (lithology, juxtaposition, SGR palettes) live in `js/plots.js`.
They are tuned for the data, not the chrome.

## 3. Typography Rules
- **Display and body:** Geist (variable, self-hosted in `fonts/` so it works offline and inside the mobile app). Headings are weight 600 with slight negative tracking, never larger than 20 px in the app.
- **Mono:** Geist Mono, for every number a geologist reads: KPI values, the throw read-out, depths in tables. Tabular figures throughout.
- **Banned:** Inter, serif faces in the UI, all-caps paragraphs.

## 4. Component Stylings
* **Buttons:** 8 px radius, 36 px tall (44 px on touch). Primary buttons are a solid Petrol Teal fill with white text. Secondary buttons are a hairline outline. On press they move down 1 px. No glows and no gradients.
* **Icons:** Lucide line icons (1.75 px stroke, 16–18 px), from an inline SVG sprite. No emoji anywhere.
* **Cards (input rail):** 10 px radius, hairline border, no shadow. A numbered step chip becomes a line icon.
* **Figure panels:** white surface, hairline border, 10 px radius. Toolbars sit directly above, in the same card.
* **Inputs:** label above, 8 px radius, Sample Bag Grey fill, a 2 px teal focus ring.
* **Sliders:** a 4 px track with the filled part in teal, and an 18 px white thumb with a teal ring. A mono read-out sits next to the slider.
* **Status pills:** a small line icon plus text, on a tinted background (10 % of the status colour).
* **Empty state:** a composed three-step guide with one primary action.

## 5. Layout Principles
- Desktop: a 340 px input rail and a fluid results area, contained at 1600 px.
- Tabs are a segmented control with icon and label. On phones only the icon shows, with the label below 11 px.
- Under 860 px the rail becomes a slide-over drawer and every multi-column grid collapses to one column. There is no horizontal page scroll.
- All touch targets are at least 44 px on touch devices.

## 6. Motion & Interaction
- Transitions of 120–180 ms, ease-out, on colour, transform and opacity only.
- Throw explorer: dragging the hanging-wall column or the triangle cursor updates the figure on every animation frame. There is no debounce on the drawing; the full model only recalculates when you press *Apply*.

## 7. Anti-Patterns (Banned)
- Emoji in the UI. Inter. Pure black (#000000). Neon glows or purple/blue AI gradients.
- Gradient top bars.
- Invented numbers. Every value shown comes from the user's well or the labelled synthetic demo.
- Filler copy ("Seamless", "Unleash", "Next-gen").
- Overlapping labels on figures.
