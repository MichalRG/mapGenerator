# Fantasy Map Generator: features and where they live

This file records which features are activated, where they are activated, and which source files
implement them. Every later slice (S2, S3, S4, S5) keeps it up to date.

Run `npm start` and open http://localhost:4800. The editor uses a dark layout with flat catalog colours:

- **Page heading** (Fantasy Map Generator) as a slim row at the very top.
- **Menu bar** (dark, across the top): **Undo**, **Redo**, then at its right end **Zoom out**,
  **Zoom in**, **Reset view** and the zoom percentage (for example `100%`).
- **Tools strip** (left column): the **View** group (Pan), the **Terrain** group (Land, Water, Sea)
  and the **Biomes** group (the biome brushes).
- **Map canvas** in the dark centre, between the Tools strip and the Properties panel.
- **Properties panel** (right column): **Brush size**.
- **Status bar** across the bottom.

## Activated features (S1, S2a)

| Feature | Activated by | Implemented in |
| --- | --- | --- |
| Layout | Always visible: menu bar at the top, Tools strip on the left, Properties panel on the right, map in the centre, status bar at the bottom (all controls are rendered by the Toolbar component) | `src/app/editor/toolbar/toolbar.ts`, `src/app/editor/toolbar/toolbar.html`, `src/app/editor/toolbar/toolbar.scss`, `src/app/editor/map-editor/map-editor.scss`, `src/app/app.scss`, `src/app/editor/tools.ts` |
| Map canvas | Always visible; a new map is all Sea and fitted to the view | `src/app/editor/map-canvas/map-canvas.ts`, `src/app/editor/map-canvas/map-canvas.html`, `src/app/editor/map-canvas/map-canvas.scss`, `src/app/map/raster-renderer.ts`, `src/app/map/map-project.ts` |
| Pan | **Pan** button (Tools strip, View group) then drag; or middle-mouse drag; or hold Space and drag with any tool. Space+drag pans even when a menu-bar or tool button has focus and never paints; releasing Space after such a pan (primary or middle-button drag) does not press that button; a plain Space press (no drag) still presses a focused button; Space is ignored while typing in an input, textarea, select or editable text; releasing Space or leaving the window ends Space mode | `src/app/editor/space-pan.ts`, `src/app/editor/map-canvas/map-canvas.ts`, `src/app/editor/editor-store.ts` (`panBy`), `src/app/editor/tools.ts` |
| Zoom in / Zoom out | **Zoom in** / **Zoom out** buttons in the menu bar (around the view centre); mouse wheel (around the cursor) | `src/app/editor/toolbar/toolbar.html`, `src/app/editor/map-canvas/map-canvas.ts`, `src/app/editor/editor-store.ts` (`zoomIn`, `zoomOut`, `zoomAt`), `src/app/map/coordinates.ts` |
| Reset view | **Reset view** button in the menu bar; also applied when the canvas starts | `src/app/editor/toolbar/toolbar.html`, `src/app/editor/editor-store.ts` (`resetView`), `src/app/map/coordinates.ts` (`fitView`) |
| Zoom percentage | Shown at the right end of the menu bar: `Math.round(scale × 100)%`, i.e. screen pixels per map unit (`100%` = 1 screen pixel per map unit) | `src/app/editor/editor-store.ts` (`zoomText`), `src/app/editor/toolbar/toolbar.html` |
| Coordinate readout | Move the pointer over the map; shown on the right of the status bar (`—` outside the map) | `src/app/editor/map-editor/map-editor.html`, `src/app/editor/map-canvas/map-canvas.ts`, `src/app/editor/editor-store.ts` (`setPointer`, `coordinateText`), `src/app/map/coordinates.ts` |
| Land brush | **Land** button (Tools strip, Terrain group), then click or drag on the map; default tool | `src/app/editor/tools.ts`, `src/app/editor/editor-store.ts`, `src/app/map/brush.ts`, `src/app/map/history.ts` |
| Water brush | **Water** button (Tools strip, Terrain group), then click or drag | `src/app/editor/tools.ts`, `src/app/editor/editor-store.ts`, `src/app/map/brush.ts` |
| Sea brush | **Sea** button (Tools strip, Terrain group), then click or drag | `src/app/editor/tools.ts`, `src/app/editor/editor-store.ts`, `src/app/map/brush.ts` |
| Grass/Plains biome brush | **Grass/Plains** button (Tools strip, Biomes group), then click or drag over land | `src/app/editor/tools.ts`, `src/app/editor/editor-store.ts`, `src/app/map/brush.ts` |
| Sand/Desert biome brush | **Sand/Desert** button (Tools strip, Biomes group) | `src/app/editor/tools.ts`, `src/app/editor/editor-store.ts`, `src/app/map/brush.ts` |
| Rocks biome brush | **Rocks** button (Tools strip, Biomes group) | `src/app/editor/tools.ts`, `src/app/editor/editor-store.ts`, `src/app/map/brush.ts` |
| Forest biome brush | **Forest** button (Tools strip, Biomes group) | `src/app/editor/tools.ts`, `src/app/editor/editor-store.ts`, `src/app/map/brush.ts` |
| Snow biome brush | **Snow** button (Tools strip, Biomes group) | `src/app/editor/tools.ts`, `src/app/editor/editor-store.ts`, `src/app/map/brush.ts` |
| Swamp biome brush | **Swamp** button (Tools strip, Biomes group) | `src/app/editor/tools.ts`, `src/app/editor/editor-store.ts`, `src/app/map/brush.ts` |
| Hills biome brush | **Hills** button (Tools strip, Biomes group) | `src/app/editor/tools.ts`, `src/app/editor/editor-store.ts`, `src/app/map/brush.ts` |
| Brush size | **Brush size** number input in the Properties panel (4–256 map units, default 32; invalid values are rejected) | `src/app/editor/toolbar/toolbar.ts`, `src/app/editor/toolbar/toolbar.html`, `src/app/editor/editor-store.ts` (`setBrushRadius`), `src/app/map/brush.ts` (`normalizeBrushRadius`) |
| Undo / Redo | **Undo** / **Redo** buttons in the menu bar (disabled when there is nothing to undo or redo) | `src/app/editor/toolbar/toolbar.html`, `src/app/editor/editor-store.ts` (`undo`, `redo`), `src/app/map/history.ts` |
| Undo/redo keyboard shortcuts | Ctrl/Cmd+Z undo; Ctrl/Cmd+Shift+Z or Ctrl+Y redo; ignored while typing in an input, textarea, select or editable text | `src/app/editor/map-editor/map-editor.ts`, `src/app/editor/shortcuts.ts` |
| Status bar | Always visible at the bottom, below the map; shows the active tool, terrain/biome and brush size (for example `Terrain brush: Land · Size 32`) | `src/app/editor/map-editor/map-editor.ts`, `src/app/editor/map-editor/map-editor.html`, `src/app/editor/map-editor/map-editor.scss`, `src/app/editor/editor-store.ts` (`statusText`) |

Exactly one tool is active at a time. Its button in the Tools strip is highlighted and has `aria-pressed="true"`.
The editor is mounted in the App shell (`src/app/app.html`, `src/app/app.ts`).

## Core modules

These modules are pure TypeScript with no Angular, Konva or DOM dependency. All were added in S1a
except `space-pan.ts` (S2a).

| Path | What it does | Status |
| --- | --- | --- |
| `src/app/map/catalog.ts` | Terrain codes (Sea, Water, Land) and biome codes (None, Grass/Plains, Sand/Desert, Rocks, Forest, Snow, Swamp, Hills), with ids, labels and colours. | active (used by `tools.ts`, the toolbar colour swatches and the renderer) |
| `src/app/map/map-project.ts` | Versioned map project model: terrain and biome rasters plus empty symbols/paths/labels/settings slots; `createMapProject`, `CellRect`, `unionRect`. | active (used by `editor-store.ts`) |
| `src/app/map/coordinates.ts` | Map coordinate system (top-left origin) and pan/zoom math: screen↔map conversion, zoom clamping, zoom at cursor, fit to view, cell index, coordinate readout text. | active (used by `editor-store.ts` and `map-canvas.ts`) |
| `src/app/map/brush.ts` | Brush types, brush radius normalization, paint rules and gap-free stroke rasterization clipped to the map. | active (used by `editor-store.ts`) |
| `src/app/map/history.ts` | Per-stroke diff recording and bounded undo/redo history. | active (used by `editor-store.ts`) |
| `src/app/map/raster-renderer.ts` | Raster colour renderer that writes cell colours into a pixel buffer, with dirty-region updates. | active (used by `map-canvas.ts`) |
| `src/app/editor/shortcuts.ts` | Undo/redo keyboard shortcut mapping that ignores keys typed into form fields. | active (used by `map-editor.ts` and `space-pan.ts`) |
| `src/app/editor/space-pan.ts` | Space-as-pan-modifier state: decides pan or paint on pointer down, and whether to cancel the Space key default so a focused button is not pressed after a Space+drag. | active (used by `map-canvas.ts`) |

Key constants:

- `CELL_SIZE` = 4 map units per raster cell, so a 2048 × 2048 map is a 512 × 512 grid.
- Default map size 2048 × 2048; maximum dimension 8192.
- `MAX_HISTORY` = 100 undo steps.
- Brush radius 4–256 map units, default 32.
- Zoom 0.05–16, step 1.25.

Paint rules:

- A new map is all Sea with no biome.
- Water is inland water (lakes); Sea is ocean.
- Painting Land on Water or Sea gives Land with Grass/Plains.
- Painting Land on existing Land leaves it unchanged.
- Painting Water or Sea removes land and resets the biome to None.
- Biome brushes affect only Land cells.
- Each completed stroke (press, drag, release) is one undo step. A stroke that changes nothing adds no step.
- Only the changed region of the map is redrawn after each paint step, undo or redo.

## Reference look roadmap

The layout follows the owner's reference arrangement (S2a). The finished look is planned like this:

- **Parchment look** (textured land and sea, smooth ink-outlined coastlines with ripple lines, a
  decorative border frame and a compass rose) comes after the P0 slices as the P1 **Themes** work,
  built on top of the S5 coastline rendering. Until then the map uses flat catalog colours.
- **Symbols** arrive in S3 as original hand-drawn-style SVG symbols built into the app.
- **Importing the owner's own PNG/SVG asset packs** is the P1 **Asset packs** work.
- No third-party artwork, textures or other assets are copied into the app.

## Not yet activated

| Slice | Feature | Status |
| --- | --- | --- |
| S2b | JSON project save/load (**Open** / **Save** in the menu bar) | not yet activated |
| S2b | **New** map | not yet activated |
| S2b | PNG export (**Export PNG**) | not yet activated |
| S3 | Symbols (mountains, trees, cities, castles and more) | not yet activated |
| S4 | Rivers | not yet activated |
| S4 | Roads | not yet activated |
| S4 | Labels | not yet activated |
| S5 | Landmass generation (continents and islands) | not yet activated |
| S5 | Coastline rendering | not yet activated |
