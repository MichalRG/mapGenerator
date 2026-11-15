# Fantasy Map Generator: features and where they live

This file records which features are activated, where they are activated, and which source files
implement them. Every later slice (S2, S3, S4, S5) keeps it up to date.

Run `npm start` and open http://localhost:4800. The editor sits under the page heading: the toolbar
is at the top, the map canvas fills the middle, and the status area is at the bottom.

## Activated features (S1)

| Feature | Activated by | Implemented in |
| --- | --- | --- |
| Toolbar | Always visible above the map | `src/app/editor/toolbar/toolbar.ts`, `src/app/editor/toolbar/toolbar.html`, `src/app/editor/toolbar/toolbar.scss`, `src/app/editor/tools.ts` |
| Map canvas | Always visible; a new map is all Sea and fitted to the view | `src/app/editor/map-canvas/map-canvas.ts`, `src/app/editor/map-canvas/map-canvas.html`, `src/app/editor/map-canvas/map-canvas.scss`, `src/app/map/raster-renderer.ts`, `src/app/map/map-project.ts` |
| Pan | **Pan** button then drag; or middle-mouse drag; or hold Space and drag (with any tool) | `src/app/editor/map-canvas/map-canvas.ts`, `src/app/editor/editor-store.ts` (`panBy`), `src/app/editor/tools.ts` |
| Zoom in / Zoom out | **Zoom in** / **Zoom out** buttons (around the view centre); mouse wheel (around the cursor) | `src/app/editor/toolbar/toolbar.html`, `src/app/editor/map-canvas/map-canvas.ts`, `src/app/editor/editor-store.ts` (`zoomIn`, `zoomOut`, `zoomAt`), `src/app/map/coordinates.ts` |
| Reset view | **Reset view** button; also applied when the canvas starts | `src/app/editor/toolbar/toolbar.html`, `src/app/editor/editor-store.ts` (`resetView`), `src/app/map/coordinates.ts` (`fitView`) |
| Coordinate readout | Move the pointer over the map; shown on the right of the status area (`—` outside the map) | `src/app/editor/map-editor/map-editor.html`, `src/app/editor/map-canvas/map-canvas.ts`, `src/app/editor/editor-store.ts` (`setPointer`, `coordinateText`), `src/app/map/coordinates.ts` |
| Land brush | **Land** button (Terrain group), then click or drag on the map; default tool | `src/app/editor/tools.ts`, `src/app/editor/editor-store.ts`, `src/app/map/brush.ts`, `src/app/map/history.ts` |
| Water brush | **Water** button (Terrain group), then click or drag | `src/app/editor/tools.ts`, `src/app/editor/editor-store.ts`, `src/app/map/brush.ts` |
| Sea brush | **Sea** button (Terrain group), then click or drag | `src/app/editor/tools.ts`, `src/app/editor/editor-store.ts`, `src/app/map/brush.ts` |
| Grass/Plains biome brush | **Grass/Plains** button (Biomes group), then click or drag over land | `src/app/editor/tools.ts`, `src/app/editor/editor-store.ts`, `src/app/map/brush.ts` |
| Sand/Desert biome brush | **Sand/Desert** button (Biomes group) | `src/app/editor/tools.ts`, `src/app/editor/editor-store.ts`, `src/app/map/brush.ts` |
| Rocks biome brush | **Rocks** button (Biomes group) | `src/app/editor/tools.ts`, `src/app/editor/editor-store.ts`, `src/app/map/brush.ts` |
| Forest biome brush | **Forest** button (Biomes group) | `src/app/editor/tools.ts`, `src/app/editor/editor-store.ts`, `src/app/map/brush.ts` |
| Snow biome brush | **Snow** button (Biomes group) | `src/app/editor/tools.ts`, `src/app/editor/editor-store.ts`, `src/app/map/brush.ts` |
| Swamp biome brush | **Swamp** button (Biomes group) | `src/app/editor/tools.ts`, `src/app/editor/editor-store.ts`, `src/app/map/brush.ts` |
| Hills biome brush | **Hills** button (Biomes group) | `src/app/editor/tools.ts`, `src/app/editor/editor-store.ts`, `src/app/map/brush.ts` |
| Brush size | **Brush size** number input in the toolbar (4–256 map units, default 32; invalid values are rejected) | `src/app/editor/toolbar/toolbar.ts`, `src/app/editor/toolbar/toolbar.html`, `src/app/editor/editor-store.ts` (`setBrushRadius`), `src/app/map/brush.ts` (`normalizeBrushRadius`) |
| Undo / Redo | **Undo** / **Redo** buttons (disabled when there is nothing to undo or redo) | `src/app/editor/toolbar/toolbar.html`, `src/app/editor/editor-store.ts` (`undo`, `redo`), `src/app/map/history.ts` |
| Undo/redo keyboard shortcuts | Ctrl/Cmd+Z undo; Ctrl/Cmd+Shift+Z or Ctrl+Y redo; ignored while typing in an input, textarea, select or editable text | `src/app/editor/map-editor/map-editor.ts`, `src/app/editor/shortcuts.ts` |
| Status area | Always visible below the map; shows the active tool, terrain/biome and brush size (for example `Terrain brush: Land · Size 32`) | `src/app/editor/map-editor/map-editor.ts`, `src/app/editor/map-editor/map-editor.html`, `src/app/editor/map-editor/map-editor.scss`, `src/app/editor/editor-store.ts` (`statusText`) |

Exactly one tool is active at a time. Its toolbar button is highlighted and has `aria-pressed="true"`.
The editor is mounted in the App shell (`src/app/app.html`, `src/app/app.ts`).

## Core modules (S1a)

These modules are pure TypeScript with no Angular, Konva or DOM dependency.

| Path | What it does | Status |
| --- | --- | --- |
| `src/app/map/catalog.ts` | Terrain codes (Sea, Water, Land) and biome codes (None, Grass/Plains, Sand/Desert, Rocks, Forest, Snow, Swamp, Hills), with ids, labels and colours. | active (used by `tools.ts`, the toolbar colour swatches and the renderer) |
| `src/app/map/map-project.ts` | Versioned map project model: terrain and biome rasters plus empty symbols/paths/labels/settings slots; `createMapProject`, `CellRect`, `unionRect`. | active (used by `editor-store.ts`) |
| `src/app/map/coordinates.ts` | Map coordinate system (top-left origin) and pan/zoom math: screen↔map conversion, zoom clamping, zoom at cursor, fit to view, cell index, coordinate readout text. | active (used by `editor-store.ts` and `map-canvas.ts`) |
| `src/app/map/brush.ts` | Brush types, brush radius normalization, paint rules and gap-free stroke rasterization clipped to the map. | active (used by `editor-store.ts`) |
| `src/app/map/history.ts` | Per-stroke diff recording and bounded undo/redo history. | active (used by `editor-store.ts`) |
| `src/app/map/raster-renderer.ts` | Raster colour renderer that writes cell colours into a pixel buffer, with dirty-region updates. | active (used by `map-canvas.ts`) |
| `src/app/editor/shortcuts.ts` | Undo/redo keyboard shortcut mapping that ignores keys typed into form fields. | active (used by `map-editor.ts` and `map-canvas.ts`) |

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

## Not yet activated

| Slice | Feature | Status |
| --- | --- | --- |
| S2 | JSON project save/load | not yet activated |
| S2 | PNG export | not yet activated |
| S3 | Symbols (mountains, trees, cities, castles and more) | not yet activated |
| S4 | Rivers | not yet activated |
| S4 | Roads | not yet activated |
| S4 | Labels | not yet activated |
| S5 | Landmass generation (continents and islands) | not yet activated |
| S5 | Coastline rendering | not yet activated |
