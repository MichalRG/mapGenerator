# Fantasy Map Generator: features and where they live

This file records which features are activated, where they are activated, and which source files
implement them. Every later slice (S1b, S2, S3, S4, S5) keeps it up to date.

## Implemented core modules (S1a)

These modules are pure TypeScript with no Angular, Konva or DOM dependency.

| Path | What it does | Status |
| --- | --- | --- |
| `src/app/map/catalog.ts` | Terrain codes (Sea, Water, Land) and biome codes (None, Grass/Plains, Sand/Desert, Rocks, Forest, Snow, Swamp, Hills), with ids, labels and colours. | implemented, not yet activated in the UI (S1b activates them) |
| `src/app/map/map-project.ts` | Versioned map project model: terrain and biome rasters plus empty symbols/paths/labels/settings slots; `createMapProject`, `CellRect`, `unionRect`. | implemented, not yet activated in the UI (S1b activates them) |
| `src/app/map/coordinates.ts` | Map coordinate system (top-left origin) and pan/zoom math: screen↔map conversion, zoom clamping, zoom at cursor, fit to view, cell index, coordinate readout text. | implemented, not yet activated in the UI (S1b activates them) |
| `src/app/map/brush.ts` | Brush types, brush radius normalization, paint rules and gap-free stroke rasterization clipped to the map. | implemented, not yet activated in the UI (S1b activates them) |
| `src/app/map/history.ts` | Per-stroke diff recording and bounded undo/redo history. | implemented, not yet activated in the UI (S1b activates them) |
| `src/app/map/raster-renderer.ts` | Raster colour renderer that writes cell colours into a pixel buffer, with dirty-region updates. | implemented, not yet activated in the UI (S1b activates them) |
| `src/app/editor/shortcuts.ts` | Undo/redo keyboard shortcut mapping that ignores keys typed into form fields. | implemented, not yet activated in the UI (S1b activates them) |

Key constants:

- `CELL_SIZE` = 4 map units per raster cell, so a 2048 × 2048 map is a 512 × 512 grid.
- Default map size 2048 × 2048; maximum dimension 8192.
- `MAX_HISTORY` = 100 undo steps.
- Brush radius 4–256 map units, default 32.
- Zoom 0.05–16, step 1.25.

Paint rules:

- A new map is all Sea with no biome.
- Painting Land on Water or Sea gives Land with Grass/Plains.
- Painting Land on existing Land leaves it unchanged.
- Painting Water or Sea removes land and resets the biome to None.
- Biome brushes affect only Land cells.

## Not yet activated

| Slice | Feature | Status |
| --- | --- | --- |
| S1b | Toolbar | not yet activated |
| S1b | Map canvas | not yet activated |
| S1b | Pan | not yet activated |
| S1b | Zoom in / zoom out / reset | not yet activated |
| S1b | Coordinate readout | not yet activated |
| S1b | Land brush | not yet activated |
| S1b | Water brush | not yet activated |
| S1b | Sea brush | not yet activated |
| S1b | Biome brushes: None, Grass/Plains, Sand/Desert, Rocks, Forest, Snow, Swamp, Hills | not yet activated |
| S1b | Brush size | not yet activated |
| S1b | Undo/redo buttons | not yet activated |
| S1b | Undo/redo keyboard shortcuts (Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl+Y) | not yet activated |
| S2 | JSON project save/load | not yet activated |
| S2 | PNG export | not yet activated |
| S3 | Symbols (mountains, trees, cities, castles and more) | not yet activated |
| S4 | Rivers | not yet activated |
| S4 | Roads | not yet activated |
| S4 | Labels | not yet activated |
| S5 | Landmass generation (continents and islands) | not yet activated |
| S5 | Coastline rendering | not yet activated |
