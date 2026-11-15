# Fantasy Map Generator: features and where they live

This file records which features are activated, where they are activated, and which source files
implement them. Every later slice (S2, S3, S4, S5) keeps it up to date.

Run `npm start` and open http://localhost:4800. The editor uses a dark layout with flat catalog colours:

- **Page heading** (Fantasy Map Generator) as a slim row at the very top.
- **Menu bar** (dark, across the top): **New**, **Open**, **Save**, **Export PNG**, **Undo**, **Redo**,
  then at its right end **Zoom out**, **Zoom in**, **Reset view** and the zoom percentage (for example
  `100%`). File errors appear as a message in the menu bar.
- **Tools strip** (left column): the **View** group (Pan), the **Terrain** group (Land, Water, Sea)
  and the **Biomes** group (the biome brushes).
- **Map canvas** in the dark centre, between the Tools strip and the Properties panel.
- **Properties panel** (right column): **Brush size**.
- **Status bar** across the bottom.

## Activated features (S1, S2a, S2b)

| Feature | Activated by | Implemented in |
| --- | --- | --- |
| Layout | Always visible: menu bar at the top, Tools strip on the left, Properties panel on the right, map in the centre, status bar at the bottom (all controls are rendered by the Toolbar component) | `src/app/editor/toolbar/toolbar.ts`, `src/app/editor/toolbar/toolbar.html`, `src/app/editor/toolbar/toolbar.scss`, `src/app/editor/map-editor/map-editor.scss`, `src/app/app.scss`, `src/app/editor/tools.ts` |
| Map canvas | Always visible; a new map is all Sea and fitted to the view. The canvas follows a replaced project (New or Open): it resizes its raster to the new map, redraws it fully, fits it to the view and stops any stroke or pan in progress | `src/app/editor/map-canvas/map-canvas.ts`, `src/app/editor/map-canvas/map-canvas.html`, `src/app/editor/map-canvas/map-canvas.scss`, `src/app/map/raster-renderer.ts`, `src/app/map/map-project.ts` |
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
| New | **New** button in the menu bar (first button). Replaces the map at once, without confirmation, with a fresh 2048 × 2048 all-Sea map; starts a fresh undo history, fits the view, clears any error message and cancels a pending Open | `src/app/editor/toolbar/toolbar.ts` (`newMap`), `src/app/editor/toolbar/toolbar.html`, `src/app/editor/editor-store.ts` (`newProject`, `projectReplaced`), `src/app/editor/map-canvas/map-canvas.ts` |
| Open | **Open** button in the menu bar; opens the browser file picker (a hidden file input accepting `.json`). A valid project file replaces the map, is fitted to the view and starts a fresh undo history. An invalid file is rejected and leaves the map, history and view unchanged. Choosing the same file again opens it again; only the latest choice is applied | `src/app/editor/toolbar/toolbar.ts` (`openPicker`, `onFileChosen`, `openFile`), `src/app/editor/toolbar/toolbar.html`, `src/app/map/project-file.ts` (`parseProjectFile`), `src/app/editor/editor-store.ts` (`loadProject`, `projectReplaced`), `src/app/editor/map-canvas/map-canvas.ts` |
| Save | **Save** button in the menu bar; downloads the map as a JSON project file named after the map (`untitled-map.json` by default). No keyboard shortcut | `src/app/editor/toolbar/toolbar.ts` (`save`), `src/app/editor/toolbar/toolbar.html`, `src/app/map/project-file.ts` (`serializeProject`, `projectFileName`), `src/app/editor/file-download.ts` |
| Export PNG | **Export PNG** button in the menu bar; downloads the map as a PNG at 1 pixel per map unit (2048 × 2048 for the default map), each 4 × 4 cell as a sharp block (`untitled-map.png` by default) | `src/app/editor/toolbar/toolbar.ts` (`exportPng`), `src/app/editor/toolbar/toolbar.html`, `src/app/editor/png-export.ts`, `src/app/map/raster-renderer.ts` (`renderMapImage`), `src/app/map/project-file.ts` (`projectFileName`), `src/app/editor/file-download.ts` |
| Open/Save/Export error message | Shown in the menu bar, between the file and undo buttons and the view controls, as a `role="alert"` message starting `Could not open file: `, `Could not save file: ` or `Could not export PNG: `. Removed by New and by a successful Open | `src/app/editor/toolbar/toolbar.ts` (`message`), `src/app/editor/toolbar/toolbar.html`, `src/app/editor/toolbar/toolbar.scss` |
| Undo / Redo | **Undo** / **Redo** buttons in the menu bar (disabled when there is nothing to undo or redo) | `src/app/editor/toolbar/toolbar.html`, `src/app/editor/editor-store.ts` (`undo`, `redo`), `src/app/map/history.ts` |
| Undo/redo keyboard shortcuts | Ctrl/Cmd+Z undo; Ctrl/Cmd+Shift+Z or Ctrl+Y redo; ignored while typing in an input, textarea, select or editable text | `src/app/editor/map-editor/map-editor.ts`, `src/app/editor/shortcuts.ts` |
| Status bar | Always visible at the bottom, below the map; shows the active tool, terrain/biome and brush size (for example `Terrain brush: Land · Size 32`) | `src/app/editor/map-editor/map-editor.ts`, `src/app/editor/map-editor/map-editor.html`, `src/app/editor/map-editor/map-editor.scss`, `src/app/editor/editor-store.ts` (`statusText`) |

Exactly one tool is active at a time. Its button in the Tools strip is highlighted and has `aria-pressed="true"`.
The editor is mounted in the App shell (`src/app/app.html`, `src/app/app.ts`).

## Core modules

These modules are pure TypeScript with no Angular, Konva or DOM dependency. All were added in S1a
except `space-pan.ts` (S2a) and `project-file.ts` (S2b).

| Path | What it does | Status |
| --- | --- | --- |
| `src/app/map/catalog.ts` | Terrain codes (Sea, Water, Land) and biome codes (None, Grass/Plains, Sand/Desert, Rocks, Forest, Snow, Swamp, Hills), with ids, labels and colours. | active (used by `tools.ts`, the toolbar colour swatches and the renderer) |
| `src/app/map/map-project.ts` | Versioned map project model: terrain and biome rasters plus empty symbols/paths/labels/settings slots; `createMapProject`, `CellRect`, `unionRect`. | active (used by `editor-store.ts`) |
| `src/app/map/coordinates.ts` | Map coordinate system (top-left origin) and pan/zoom math: screen↔map conversion, zoom clamping, zoom at cursor, fit to view, cell index, coordinate readout text. | active (used by `editor-store.ts` and `map-canvas.ts`) |
| `src/app/map/brush.ts` | Brush types, brush radius normalization, paint rules and gap-free stroke rasterization clipped to the map. | active (used by `editor-store.ts`) |
| `src/app/map/history.ts` | Per-stroke diff recording and bounded undo/redo history. | active (used by `editor-store.ts`) |
| `src/app/map/raster-renderer.ts` | Raster colour renderer that writes cell colours into a pixel buffer, with dirty-region updates; `renderMapImage` (S2b) renders the whole map at 1 pixel per map unit with sharp 4 × 4 cells for PNG export. | active (used by `map-canvas.ts` and `png-export.ts`) |
| `src/app/map/project-file.ts` | Strict, versioned JSON project files: `serializeProject`, `parseProjectFile` (validates untrusted files and never throws) and `projectFileName` (safe download names). | active (used by `toolbar.ts`) |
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

## Project file format

Save writes, and Open reads, a JSON object with exactly these keys in this order:
`format`, `version`, `width`, `height`, `cellSize`, `columns`, `rows`, `terrain`, `biome`, `symbols`,
`paths`, `labels`, `settings`.

- `format` is `fantasy-map-generator/project` and `version` is `1`.
- `cellSize` is `4`. `width` and `height` are integers from 1 to 8192.
  `columns` = ceil(width / 4) and `rows` = ceil(height / 4).
- `terrain` and `biome` are canonical base64 (RFC 4648, `=` padding, no whitespace) of one byte per cell,
  `columns × rows` bytes each, row by row from the top-left. Terrain codes are 0–2 (Sea, Water, Land)
  and biome codes 0–7 (None, Grass/Plains, Sand/Desert, Rocks, Forest, Snow, Swamp, Hills).
  Cells whose terrain is not Land must have the biome None.
- `symbols`, `paths` and `labels` are arrays and must be empty in this version (S3 and S4 will define
  their contents; files saved now stay valid).
- `settings` is exactly `{ "name": ... }`, a string of at most 200 characters.
- Unknown top-level keys and unknown `settings` keys are rejected, and so are files larger than 16 MiB.
- Open validates everything before changing anything. A rejected file shows the error message and
  leaves the map, the undo history and the view unchanged.
- Download names come from `settings.name`: trimmed, lowercased, each run of characters other than
  `a–z`, `0–9`, `_` and `-` replaced by `-`, leading and trailing dashes removed, at most 100
  characters, `untitled-map` when nothing is left, then `.json` or `.png`.
- PNG export draws 1 pixel per map unit, each 4 × 4 cell as one sharp block; the last cell column and
  row are cropped when the size is not a multiple of 4. There is no size cap; if the browser cannot
  draw or encode the image, the error message is shown instead.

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
| S3 | Symbols (mountains, trees, cities, castles and more) | not yet activated |
| S4 | Rivers | not yet activated |
| S4 | Roads | not yet activated |
| S4 | Labels | not yet activated |
| S5 | Landmass generation (continents and islands) | not yet activated |
| S5 | Coastline rendering | not yet activated |
