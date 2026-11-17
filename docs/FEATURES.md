# Fantasy Map Generator: features and where they live

This file records which features are activated, where they are activated, and which source files
implement them. Every later slice (S2, S3, S4, S5) keeps it up to date.

Run `npm start` and open http://localhost:4800. The editor uses a dark layout with flat catalog colours:

- **Page heading** (Fantasy Map Generator) as a slim row at the very top.
- **Menu bar** (dark, across the top): **New**, **Open**, **Save**, **Export PNG**, **Generate…**, **Undo**, **Redo**,
  then at its right end **Zoom out**, **Zoom in**, **Reset view** and the zoom percentage (for example
  `100%`). File errors appear as a message in the menu bar.
- **Tools strip** (left column): the **View** group (Pan), the **Terrain** group (Land, Water, Sea),
  the **Biomes** group (the biome brushes), the **Symbols** group (Place symbol, Select symbol,
  Erase symbol), the **Paths** group (Draw path, Select path, Erase path) and the **Labels** group
  (Add label, Select label, Erase label).
- **Map canvas** in the dark centre, between the Tools strip and the Properties panel.
- **Properties panel** (right column): **Brush size** while a terrain or biome brush is active;
  **Symbol scale** (slider and number box) and the **Symbol palette** while Place symbol is active;
  **Path kind** and **Path width** while any path tool is active; the **label controls** (Label text,
  Size, Font, Bold, Italic, Colour, Halo, Letter spacing and a status line) while any label tool is
  active; nothing for Pan, Select symbol and Erase symbol.
- **Status bar** across the bottom.
- **Generate map dialog** (S5b): a small modal window over the whole editor, opened with **Generate…**
  in the menu bar and rendered only while it is open.

## Activated features (S1, S2a, S2b, S3, S4a, S4b, S5b)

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
| Brush size | **Brush size** number input in the Properties panel, shown only while a terrain or biome brush is active (4–256 map units, default 32; invalid values are rejected) | `src/app/editor/toolbar/toolbar.ts`, `src/app/editor/toolbar/toolbar.html`, `src/app/editor/editor-store.ts` (`setBrushRadius`), `src/app/map/brush.ts` (`normalizeBrushRadius`) |
| New | **New** button in the menu bar (first button). Replaces the map at once, without confirmation, with a fresh 2048 × 2048 all-Sea map; starts a fresh undo history, fits the view, clears any error message and cancels a pending Open. If replacing the map fails, the current map is kept and the error message `Could not start a new map: …` is shown instead (S3a) | `src/app/editor/toolbar/toolbar.ts` (`newMap`), `src/app/editor/toolbar/toolbar.html`, `src/app/editor/editor-store.ts` (`newProject`, `projectReplaced`), `src/app/editor/map-canvas/map-canvas.ts` |
| Open | **Open** button in the menu bar; opens the browser file picker (a hidden file input accepting `.json`). A valid project file replaces the map (including its symbols, S3a), is fitted to the view and starts a fresh undo history. An invalid file is rejected and leaves the map, history and view unchanged. Choosing the same file again opens it again; only the latest choice is applied | `src/app/editor/toolbar/toolbar.ts` (`openPicker`, `onFileChosen`, `openFile`), `src/app/editor/toolbar/toolbar.html`, `src/app/map/project-file.ts` (`parseProjectFile`), `src/app/editor/editor-store.ts` (`loadProject`, `projectReplaced`), `src/app/editor/map-canvas/map-canvas.ts` |
| Save | **Save** button in the menu bar; downloads the map, including its symbols (S3a), as a JSON project file named after the map (`untitled-map.json` by default). No keyboard shortcut | `src/app/editor/toolbar/toolbar.ts` (`save`), `src/app/editor/toolbar/toolbar.html`, `src/app/map/project-file.ts` (`serializeProject`, `projectFileName`), `src/app/editor/file-download.ts` |
| Export PNG | **Export PNG** button in the menu bar; downloads the map as a PNG at 1 pixel per map unit (2048 × 2048 for the default map), each 4 × 4 cell as a sharp block (`untitled-map.png` by default), with the project's symbols drawn on top in placement order (S3a) | `src/app/editor/toolbar/toolbar.ts` (`exportPng`), `src/app/editor/toolbar/toolbar.html`, `src/app/editor/png-export.ts`, `src/app/map/raster-renderer.ts` (`renderMapImage`), `src/app/map/symbol-render.ts` (`drawSymbols`), `src/app/map/project-file.ts` (`projectFileName`), `src/app/editor/file-download.ts` |
| New/Open/Save/Export error message | Shown in the menu bar, between the file and undo buttons and the view controls, as a `role="alert"` message starting `Could not start a new map: ` (New, when replacing the map fails), `Could not open file: `, `Could not save file: ` or `Could not export PNG: ` (for example `Could not export PNG: the symbols could not be drawn.`). Removed by New and by a successful Open | `src/app/editor/toolbar/toolbar.ts` (`message`), `src/app/editor/toolbar/toolbar.html`, `src/app/editor/toolbar/toolbar.scss` |
| Undo / Redo | **Undo** / **Redo** buttons in the menu bar (disabled when there is nothing to undo or redo). Strokes, symbol edits, path edits and label edits share one history (see below) | `src/app/editor/toolbar/toolbar.html`, `src/app/editor/editor-store.ts` (`undo`, `redo`), `src/app/map/project-history.ts`, `src/app/map/history.ts` |
| Undo/redo keyboard shortcuts | Ctrl/Cmd+Z undo; Ctrl/Cmd+Shift+Z or Ctrl+Y redo; ignored while typing in an input, textarea, select or editable text | `src/app/editor/map-editor/map-editor.ts`, `src/app/editor/shortcuts.ts` |
| Status bar | Always visible at the bottom, below the map; shows the active tool, terrain/biome and brush size (for example `Terrain brush: Land · Size 32`); for the symbol tools `Place symbol: Mountain · Scale 1`, `Select symbol` or `Erase symbol`; for the path tools `Draw path: River · Width 4`, `Select path` or `Erase path`; for the label tools `Add label: Serif · Size 32` (font and size), `Select label` or `Erase label` | `src/app/editor/map-editor/map-editor.ts`, `src/app/editor/map-editor/map-editor.html`, `src/app/editor/map-editor/map-editor.scss`, `src/app/editor/editor-store.ts` (`statusText`) |
| Place symbol | **Place symbol** button (Tools strip, Symbols group), then click on the map: one symbol of the palette's kind at the current Symbol scale per press, centred on the pointer. Presses outside the map, and presses once the map holds 10000 symbols, place nothing. Each placement is one undo step | `src/app/editor/tools.ts` (`SYMBOL_TOOLS`), `src/app/editor/editor-store.ts` (`placeSymbol`), `src/app/editor/map-canvas/map-canvas.ts`, `src/app/map/symbols.ts` (`isInsideMap`, `MAX_SYMBOLS`) |
| Select symbol | **Select symbol** button (Tools strip, Symbols group), then press on a symbol to select the topmost one there (a dashed outline marks it on screen only); press on empty map to deselect. Drag to move it: it keeps the grab offset and its centre is clamped to the map. A move is one undo step, and only if the position changed. Switching tools, undo, redo, New and Open clear the selection | `src/app/editor/editor-store.ts` (`selectSymbolAt`, `dragSymbol`, `endSymbolDrag`, `selectedSymbolIndex`), `src/app/editor/map-canvas/map-canvas.ts`, `src/app/map/symbols.ts` (`hitTestSymbol`, `clampToMap`) |
| Erase symbol | **Erase symbol** button (Tools strip, Symbols group), then press on a symbol: removes the topmost one under the pointer, one per press, one undo step each (undo puts it back at its place in the drawing order) | `src/app/editor/editor-store.ts` (`eraseSymbolAt`), `src/app/editor/map-canvas/map-canvas.ts` |
| Symbol layer | The map canvas draws the project's symbols above the terrain in placement order, following pan and zoom; it is redrawn on every symbol change and on New/Open. Space+drag and middle-drag still pan with every symbol tool | `src/app/editor/map-canvas/map-canvas.ts` (Konva symbol layer), `src/app/map/symbol-render.ts` (`drawSymbols`) |
| Symbol palette | Properties panel while Place symbol is active: a `role="radiogroup"` **Symbol palette** with one thumbnail button per catalog kind (see the catalog below); click one to choose the kind to place (default Mountain) | `src/app/editor/toolbar/toolbar.ts` (`palette`), `src/app/editor/toolbar/toolbar.html`, `src/app/editor/toolbar/toolbar.scss`, `src/app/editor/editor-store.ts` (`selectSymbolKind`, `activeSymbolKind`), `src/app/map/symbol-render.ts` (`symbolThumbnail`) |
| Symbol scale | Properties panel while Place symbol is active: the **Symbol scale** slider and the **Symbol scale value** number box (0.25–4, step 0.05, default 1; invalid values are rejected). It applies to new placements only; placed symbols keep their scale. The kind and scale are kept across New and Open and are not saved in files | `src/app/editor/toolbar/toolbar.ts` (`onSymbolScale`), `src/app/editor/toolbar/toolbar.html`, `src/app/editor/editor-store.ts` (`setSymbolScale`, `symbolScale`), `src/app/map/symbols.ts` (`normalizeSymbolScale`) |
| Delete / Backspace | With Select symbol active and a symbol selected, Delete or Backspace deletes it as one undo step. Ignored with Ctrl, Meta or Alt held and while typing in an input, textarea, select or editable text | `src/app/editor/map-editor/map-editor.ts` (`onKeydown`), `src/app/editor/shortcuts.ts` (`isSymbolDeleteKey`), `src/app/editor/editor-store.ts` (`deleteSelectedSymbol`) |
| Symbol undo/redo | Placing, moving, erasing and deleting symbols share one undo/redo history with the terrain and biome strokes, undone and redone in strict order and capped together at 100 steps (the oldest is dropped) | `src/app/map/project-history.ts` (`ProjectHistory`), `src/app/editor/editor-store.ts` |
| Symbols in project files | Save writes the placed symbols; Open loads them (see the file format below) | `src/app/map/project-file.ts`, `src/app/editor/toolbar/toolbar.ts` |
| Symbols in PNG export | Export PNG draws the symbols on top of the terrain in placement order; the selection outline is never exported | `src/app/editor/png-export.ts`, `src/app/map/symbol-render.ts` (`drawSymbols`) |
| Draw path | **Draw path** button (Tools strip, Paths group), then click on the map: each press adds a control point to the draft (presses outside the map, presses within 4 screen pixels of the previous point and points beyond 500 are ignored; no draft starts once the map holds 2000 paths). Finish with a **double-click** (primary button, Space not held) or **Enter**; cancel with **Escape**. A finished draft of 2 or more points becomes one path with the Path kind and Path width current at that moment, as one undo step; a 1-point draft is discarded. Finishing never selects the new path. Choosing another tool finishes the draft; choosing Draw path again keeps it. Undo and Redo finish a valid draft first, so Undo right after drawing removes the just-finished path | `src/app/editor/tools.ts` (`PATH_TOOLS`), `src/app/editor/editor-store.ts` (`addPathPoint`, `finishPath`, `cancelPath`, `draftPath`), `src/app/editor/map-canvas/map-canvas.ts` (`onPointerDown`, `onDoubleClick`), `src/app/editor/map-editor/map-editor.ts` (`onKeydown`), `src/app/editor/shortcuts.ts` (`isPathFinishKey`, `isPathCancelKey`) |
| Select path | **Select path** button (Tools strip, Paths group), then press on a path to select the topmost one within half its width plus 6 screen pixels; press on empty map to deselect. Selecting loads the path's kind and (rounded) width into the Path kind and Path width controls. Drag to move the whole path (clamped so every point stays inside the map), or, once selected, press within 8 screen pixels of a control-point handle to drag that point (clamped to the map; the selected path's handles win over other paths). Each drag that changes points is one undo step. Switching tools, undo, redo, New and Open clear the path selection | `src/app/editor/editor-store.ts` (`selectPathAt`, `dragPath`, `endPathDrag`, `selectedPathIndex`), `src/app/editor/map-canvas/map-canvas.ts`, `src/app/map/path-geometry.ts` (`hitTestPath`, `hitTestHandle`) |
| Erase path | **Erase path** button (Tools strip, Paths group), then press on a path: removes the topmost one under the pointer as one undo step (undo puts it back at its place in the drawing order) | `src/app/editor/editor-store.ts` (`erasePathAt`), `src/app/editor/map-canvas/map-canvas.ts` |
| Delete / Backspace for paths | With Select path active and a path selected, Delete or Backspace deletes it as one undo step (a selected symbol is tried first). Ignored with Ctrl, Meta or Alt held and while typing | `src/app/editor/map-editor/map-editor.ts` (`onKeydown`), `src/app/editor/shortcuts.ts` (`isSymbolDeleteKey`), `src/app/editor/editor-store.ts` (`deleteSelectedPath`) |
| Path kind / Path width | Properties panel while any of the three path tools is active: the **Path kind** select (River, Road, Sea route; default River) and the **Path width** number input (1–32, step 1, default 4; invalid entries revert, out-of-range values are clamped and rounded). Under Draw path they set the style of the draft preview and of the path produced by the next finish. Under Select path with a path selected, a change restyles that path as one undo step and also becomes the default for the next drawn path (a value equal to the path's style adds no step). Under Erase path, or with nothing selected, they only set the defaults | `src/app/editor/toolbar/toolbar.ts` (`pathToolActive`, `onPathKind`, `onPathWidth`), `src/app/editor/toolbar/toolbar.html`, `src/app/editor/toolbar/toolbar.scss`, `src/app/editor/editor-store.ts` (`selectPathKind`, `setPathWidth`, `activePathKind`, `pathWidth`) |
| Path layer | The map canvas draws the project's paths between the terrain and the symbols, following pan and zoom; it also draws the draft preview in the current style (2 or more points) with dots at the draft points, and, for the selected path, a highlight line and control-point handles sized in screen pixels. The highlight, handles and draft are on screen only. Redrawn on every path change and on New/Open | `src/app/editor/map-canvas/map-canvas.ts` (Konva path layer, `drawPathLayer`), `src/app/map/path-render.ts` (`drawPaths`), `src/app/map/path-geometry.ts` (`samplePath`) |
| Path undo/redo | Drawing, moving, restyling, erasing and deleting paths share the one undo/redo history with strokes and symbol edits, in strict order, capped together at 100 steps | `src/app/map/project-history.ts` (`ProjectHistory`), `src/app/editor/editor-store.ts` (`undo`, `redo`, `pathsChanged`) |
| Paths in project files | Save writes the project's rivers, roads and sea routes and Open loads them (see the file format below). An unfinished draft is never saved | `src/app/map/project-file.ts`, `src/app/editor/toolbar/toolbar.ts` |
| Paths in PNG export | Export PNG draws the project's paths after the terrain and below the symbols, in array order, in flat colours (rivers blue and tapering, roads dark ink, sea routes dashed). The draft, the highlight and the handles are never exported | `src/app/editor/png-export.ts`, `src/app/map/path-render.ts` (`drawPaths`) |
| Labels tool group | **Add label**, **Select label** and **Erase label** buttons in the Tools strip's **Labels** group, after Paths. Choosing a label tool shows the label controls in the Properties panel; every other tool hides them | `src/app/editor/tools.ts` (`LABEL_TOOLS`), `src/app/editor/toolbar/toolbar.ts` (`groups`, `labelToolActive`), `src/app/editor/toolbar/toolbar.html` |
| Add label | **Add label**, then press on the map: one label with the current Label text and style, centred on the press, as one undo step. Presses outside the map place nothing; placing never selects the new label. With an empty text, or once the map holds 2000 labels, nothing is placed and the status line says why | `src/app/editor/map-canvas/map-canvas.ts` (`onPointerDown`), `src/app/editor/editor-store.ts` (`placeLabel`) |
| Select label | **Select label**, then press on a label to select the topmost one (within 4 screen pixels); its text and style load into the label controls and also become the defaults for the next Add label. Drag to move it (clamped to the map), one undo step per drag that moved; a press on empty map deselects. The drag also ends on pointer cancel, leaving the canvas, leaving the window, New and Open (dropped silently for New and Open) | `src/app/editor/map-canvas/map-canvas.ts` (`onPointerDown`, `onPointerMove`, `stopInteraction`), `src/app/editor/editor-store.ts` (`selectLabelAt`, `dragLabel`, `endLabelDrag`) |
| Erase label | **Erase label**, then press on a label: removes the topmost one under the pointer as one undo step | `src/app/editor/map-canvas/map-canvas.ts`, `src/app/editor/editor-store.ts` (`eraseLabelAt`) |
| Label text | Properties panel, label tools only: the **Label text** field (at most 100 characters). Enter or leaving the field (blur) commits it, typing alone does not; Escape reverts the field to the stored text. An Enter or Escape that belongs to an IME composition (CJK input and similar) is left to the composition and neither commits nor reverts. Switching away from the browser window (for example alt-tab) does not commit: the edit stays pending in the field, which gets focus back with the window. Surrounding spaces are trimmed. With a label selected under Select label a commit edits that label as one undo step and an empty text is rejected (the field shows the label's text again); without a selection it sets the text for new labels, and an empty text leaves the field empty so Add label places nothing. Text is typed only here: there is no in-canvas or double-click text editing (owner decision) | `src/app/editor/label-properties/label-properties.ts`, `src/app/editor/label-properties/label-properties.html`, `src/app/editor/label-properties/label-properties.scss`, `src/app/editor/editor-store.ts` (`setLabelText`, `labelText`) |
| Label style controls | Properties panel, label tools only: **Size** (8–256, step 1), **Font** select (Serif, Sans-serif), **Bold**, **Italic**, **Colour** select (Ink, Sepia, Red, Blue, Green, White), **Halo** and **Letter spacing** (0–64, step 1). Numbers are rounded and clamped; unusable entries revert. Each change edits the selected label as one undo step (a value equal to the label's adds no step), or else sets the style for new labels. Resizing a label is done with Size (no canvas resize handles) | `src/app/editor/label-properties/label-properties.ts`, `src/app/editor/label-properties/label-properties.html`, `src/app/editor/label-properties/label-properties.scss`, `src/app/editor/editor-store.ts` (`setLabelSize`, `setLabelFont`, `setLabelBold`, `setLabelItalic`, `setLabelColor`, `setLabelHalo`, `setLabelLetterSpacing`), `src/app/map/labels.ts` |
| Label status line | Properties panel, label tools only: a `role="status"` line (`data-testid="label-message"`) reading `Label not placed: enter a label text first.` or `Label not placed: the map already has 2000 labels.`; cleared by a successful placement, any tool change, New and Open | `src/app/editor/label-properties/label-properties.html`, `src/app/editor/editor-store.ts` (`labelMessage`) |
| Label layer | The map canvas draws the project's labels above the symbols in array order, following pan and zoom, through the same `drawLabels` as Export PNG; the selected label gets a dashed outline of its box whose line keeps its screen size. The outline is on screen only. Redrawn on every label change and on New/Open, so labels from an opened file appear on the canvas | `src/app/editor/map-canvas/map-canvas.ts` (Konva label layer, `drawLabelLayer`), `src/app/map/label-render.ts` (`drawLabels`), `src/app/map/label-geometry.ts` (`labelBounds`) |
| Blur-before-press | Before the canvas acts on a press (any press that paints, places, selects, erases or pans), it blurs a focused text, number, select or checkbox field, so a pending edit commits first: typed text is never lost, Add label uses the text just typed, and with Select label the pending text goes to the previously selected label before the new selection or drag starts. Presses that are ignored (right button, a second pointer) do not blur. Clicking **Undo** with an uncommitted edit also commits it first (the field loses focus), so that Undo then reverts it | `src/app/editor/map-canvas/map-canvas.ts` (`blurTypingFocus`), `src/app/editor/shortcuts.ts` (`isTypingTarget`) |
| Delete / Backspace for labels | With Select label active and a label selected, Delete or Backspace deletes it as one undo step (a selected symbol, then a selected path, is tried first). Ignored with Ctrl, Meta or Alt held and while focus is in a text or number field, select or checkbox (also for undo and redo) | `src/app/editor/map-editor/map-editor.ts` (`onKeydown`), `src/app/editor/shortcuts.ts`, `src/app/editor/editor-store.ts` (`deleteSelectedLabel`) |
| Label undo/redo | Placing, moving, restyling, erasing and deleting labels share the one undo/redo history with strokes, symbols and paths, capped together at 100 steps; undo and redo end an open label drag first and clear the label selection | `src/app/map/project-history.ts`, `src/app/editor/editor-store.ts` (`undo`, `redo`, `labelsChanged`) |
| Labels in project files and PNG export | Save writes the labels, Open loads them (now also shown on the canvas), and Export PNG draws them on top of the symbols; the selection outline is never exported | `src/app/map/project-file.ts`, `src/app/editor/png-export.ts`, `src/app/map/label-render.ts` |
| Generate… | **Generate…** button in the menu bar, the fifth button: after **Export PNG** and before **Undo**. Always enabled, also while a generation runs. Opens the **Generate map** dialog; pressing it again while the dialog is open does nothing more (S5b) | `src/app/editor/toolbar/toolbar.html`, `src/app/editor/toolbar/toolbar.ts` (`onGenerateClosed`), `src/app/editor/editor-store.ts` (`openGenerateDialog`, `generateDialogOpen`) |
| Generate map dialog | A modal `role="dialog"` (`aria-modal="true"`, labelled by its **Generate map** heading) with a full-viewport backdrop (`data-testid="generate-backdrop"`, fixed positioning, above the map canvas). It is rendered by the Toolbar after the Properties panel, only while it is open, outside the menu bar, the Tools strip, the Properties panel and the map canvas. Clicking the backdrop does not close it. It has no `<form>` and no `<dialog>` element (S5b) | `src/app/editor/generate-dialog/generate-dialog.ts`, `src/app/editor/generate-dialog/generate-dialog.html`, `src/app/editor/generate-dialog/generate-dialog.scss`, `src/app/editor/toolbar/toolbar.html` |
| Generate: Style | **Style** select in the dialog: Continents (default), Islands, Archipelago, Pangaea, in `LANDMASS_STYLE_CATALOG` order. Kept while the editor is open (also across Close, New and Open); not saved in files (S5b) | `src/app/editor/generate-dialog/generate-dialog.html`, `src/app/editor/editor-store.ts` (`generationStyle`, `setGenerationStyle`), `src/app/map/generation-options.ts` |
| Generate: Land amount | **Land amount** slider plus the **Land amount value** number box, kept in sync: the share of the map that becomes non-Sea, 0.1–0.7, step 0.05, default 0.4. The slider commits while dragging, the number box on change (and at the Generate press); values are snapped to the step and clamped through `normalizeLandAmount`, blank or non-numeric entries revert. Kept while the editor is open; not saved in files (S5b) | `src/app/editor/generate-dialog/generate-dialog.ts` (`onLandAmount`), `src/app/editor/editor-store.ts` (`generationLandAmount`, `setGenerationLandAmount`), `src/app/map/generation-options.ts` (`normalizeLandAmount`) |
| Generate: Seed | **Seed** number field (an integer 0–4294967295, step 1) and the **New seed** button. Every opening of the dialog shows a fresh random seed, also while a generation is pending; **New seed** picks another. Typed values are rounded and clamped through `normalizeSeed` on change and at the Generate press; blank or non-numeric entries revert. After a generation the field still shows the seed that was used. The seed is not saved in the project file (S5b) | `src/app/editor/generate-dialog/generate-dialog.ts` (`seed`, `newSeed`), `src/app/editor/seed-source.ts` (`SeedSource`, `randomSeed`), `src/app/map/generation-options.ts` (`normalizeSeed`) |
| Generate: Decorations | **Decorations** checkbox, on by default, with the hint *Auto-place mountain and tree symbols*: when on, the generation also places spaced mountain and tree symbols (up to the 10000-symbol limit). Kept while the editor is open (S5b) | `src/app/editor/generate-dialog/generate-dialog.html`, `src/app/editor/editor-store.ts` (`generationDecorate`, `setGenerationDecorate`), `src/app/map/landmass.ts` |
| Generate: Generate button | **Generate** generates a landmass with the values the dialog shows, in the Web Worker, and applies it as one undo step: terrain and biomes are replaced, existing symbols, paths and labels are kept. While it runs the button reads **Generating…** and is disabled, Style, both Land amount inputs, Seed, New seed and Decorations are disabled too, and focus moves to **Close**; a second press cannot start a second request. After the result the dialog stays open (so another seed can be tried), the controls are enabled again and focus stays in the dialog (S5b) | `src/app/editor/generate-dialog/generate-dialog.ts` (`generate`), `src/app/editor/editor-store.ts` (`generateMapFromDialog`, `generating`) |
| Generate: confirmation | When the map's terrain is not all Sea or its biomes are not all None (checked at each press), **Generate** first shows, inside the dialog, *Replace the terrain and biomes of this map? Symbols, paths and labels are kept. Undo restores the previous terrain.* with **Replace terrain** (generates with the values shown at the press) and **Back** (hides it, changes nothing and focuses Generate); Escape closes the dialog without generating. A map that is all Sea and None, even with symbols, paths or labels, generates at once. The confirmation is skipped while the top undo step is a generation made from the dialog (`dialogGenerationOnTop`), so trying several seeds in a row asks only once; any other undo step (stroke, symbol, path or label edit, or a generation not started from the dialog), Undo, Redo, New and Open bring it back. No `window.confirm` or alert is used (S5b) | `src/app/editor/generate-dialog/generate-dialog.ts` (`pendingConfirm`, `confirmReplace`, `back`), `src/app/map/map-content.ts` (`hasPaintedTerrain`), `src/app/editor/editor-store.ts` (`dialogGenerationOnTop`) |
| Generate: status line | One `role="status"` line in the dialog (never `role="alert"`): the store message when there is one (`Map not generated: the generator failed.`, `Map not generated: the generator returned an invalid result.`, `Map not generated: <reason>`, `Map generated without some decorations: the map already has 10000 symbols.`), otherwise **Map generated.** after a dialog generation was applied. The success note is cleared when the dialog opens, when a new request starts, and by New and Open (S5b) | `src/app/editor/generate-dialog/generate-dialog.html`, `src/app/editor/editor-store.ts` (`generationMessage`, `dialogGenerationApplied`) |
| Generate: Close, Escape and focus | **Close**, the mouse-only **×** button in the heading (*Close dialog*, `tabindex="-1"`, so it is outside the Tab order and never takes the initial focus) and **Escape** (wherever the focus is) close the dialog and return focus to **Generate…**. They also work while generating: the request keeps running and its result is still applied as one undo step; reopening while it is pending shows the disabled *Generating…* state. Opening focuses the Style select (or the first enabled control while a request is pending); Tab and Shift+Tab wrap inside the dialog and skip disabled controls. New and Open while the dialog is open keep it open and make a pending request stale (S5b) | `src/app/editor/generate-dialog/generate-dialog.ts` (`onKeydown`, `close`), `src/app/editor/toolbar/toolbar.ts` (`onGenerateClosed`), `src/app/editor/editor-store.ts` (`closeGenerateDialog`) |
| Modal guard | While the Generate dialog is open no editor shortcut acts, wherever the focus is: Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl+Y, Delete, Backspace, Enter (finish path) and Escape (cancel path; it only closes the dialog). The canvas ignores presses, wheel zoom and Space-pan while it is open, and the backdrop covers it (S5b) | `src/app/editor/map-editor/map-editor.ts` (`onKeydown`), `src/app/editor/map-canvas/map-canvas.ts` (`onKeydown`, `onPointerDown`, `onWheel`), `src/app/editor/generate-dialog/generate-dialog.scss` |
| Generation on the canvas | An applied generation reaches the canvas through the existing streams: `regionChanged` once with the whole map and `symbolsChanged` once when decorations were added. Coastlines are still drawn as flat cells (smooth coastlines are S5c) (S5b) | `src/app/editor/editor-store.ts` (`applyGeneration`), `src/app/editor/map-canvas/map-canvas.ts` |

Exactly one tool is active at a time. Its button in the Tools strip is highlighted and has `aria-pressed="true"`.
The editor is mounted in the App shell (`src/app/app.html`, `src/app/app.ts`).

## Core modules

These modules are pure TypeScript with no Angular, Konva or DOM dependency. All were added in S1a
except `space-pan.ts` (S2a), `project-file.ts` (S2b), `symbols.ts`, `symbol-art.ts` and
`symbol-render.ts` (S3a), `project-history.ts` (S3b), and `paths.ts`, `path-geometry.ts` and
`path-render.ts` (S4a1), `labels.ts`, `label-geometry.ts` and
`label-render.ts` (S4b1), and `prng.ts`, `noise.ts`, `generation-options.ts` and
`landmass.ts` (S5a1).

| Path | What it does | Status |
| --- | --- | --- |
| `src/app/map/catalog.ts` | Terrain codes (Sea, Water, Land) and biome codes (None, Grass/Plains, Sand/Desert, Rocks, Forest, Snow, Swamp, Hills), with ids, labels and colours. | active (used by `tools.ts`, the toolbar colour swatches and the renderer) |
| `src/app/map/map-project.ts` | Versioned map project model: terrain and biome rasters, a typed `symbols` slot of `PlacedSymbol` `{kind, x, y, scale}` entries (empty in a new map), a typed `paths` slot of `PlacedPath` `{kind, width, points}` entries (empty in a new map), a typed `labels` slot of `PlacedLabel` `{text, x, y, size, font, bold, italic, color, halo, letterSpacing}` entries (S4b1; empty in a new map) and settings; `createMapProject`, `CellRect`, `unionRect`. | active (used by `editor-store.ts`; symbols and paths are edited in the UI) |
| `src/app/map/coordinates.ts` | Map coordinate system (top-left origin) and pan/zoom math: screen↔map conversion, zoom clamping, zoom at cursor, fit to view, cell index, coordinate readout text. | active (used by `editor-store.ts` and `map-canvas.ts`) |
| `src/app/map/brush.ts` | Brush types, brush radius normalization, paint rules and gap-free stroke rasterization clipped to the map. | active (used by `editor-store.ts`) |
| `src/app/map/history.ts` | Per-stroke diff recording (`StrokeRecorder`, `EditPatch`, `applyPatch`) and the stroke-only `EditHistory`. | active (`StrokeRecorder` used by `editor-store.ts`, `applyPatch` by `project-history.ts`) |
| `src/app/map/project-history.ts` | `ProjectHistory`: one bounded undo/redo history (`MAX_HISTORY` 100) for stroke entries, symbol add, move and delete entries, (S4a1) path add, delete and edit entries and (S4b1) label add, delete and edit entries (`HistoryEntry`), returning a `HistoryEffect` (a redrawn region, a symbols change, a paths change or a labels change). Entries hold deep copies; undoing or redoing a path or label edit replaces the element with a fresh copy. | active for strokes, symbols, paths and labels (used by `editor-store.ts`, which routes each effect to `regionChanged`, `symbolsChanged`, `pathsChanged` or (S4b1) `labelsChanged`, declared in the exported `LabelStreams` interface); label entries are active too (S4b2b) |
| `src/app/map/raster-renderer.ts` | Raster colour renderer that writes cell colours into a pixel buffer, with dirty-region updates; `renderMapImage` (S2b) renders the whole map at 1 pixel per map unit with sharp 4 × 4 cells for PNG export. | active (used by `map-canvas.ts` and `png-export.ts`) |
| `src/app/map/project-file.ts` | Strict, versioned JSON project files: `serializeProject`, `parseProjectFile` (validates untrusted files, including symbols, paths and (S4b1) labels, and never throws) and `projectFileName` (safe download names). | active (used by `toolbar.ts`; paths drawn in the editor are saved and opened) |
| `src/app/map/symbols.ts` | Symbol model and constants (`PlacedSymbol`, `SymbolKind`, `SYMBOL_DESIGN_SIZE` 64, scale 0.25–4 default 1 step 0.05, `MAX_SYMBOLS` 10000, `DEFAULT_SYMBOL_KIND` mountain), the `SYMBOL_CATALOG`, prototype-safe lookups (`symbolEntry`, `isSymbolKind`), `normalizeSymbolScale`, `hitTestSymbol` (topmost symbol under a point) and bounds helpers (`isInsideMap`, `clampToMap`). | active (used by `editor-store.ts`, `toolbar.ts`, `map-canvas.ts` and `project-file.ts`) |
| `src/app/map/symbol-art.ts` | Original ink-outline and flat-colour vector artwork for every catalog kind, as pure path data in a 64 × 64 design box (`PathCommand`, `SymbolShape`, `SymbolArt`, `INK`). | active (through `SYMBOL_CATALOG`) |
| `src/app/map/symbol-render.ts` | Shared canvas drawing (`drawSymbol`, `drawSymbols`, no Path2D or images) and palette thumbnail path data (`symbolThumbnail`, `SYMBOL_VIEWBOX`). | active (`drawSymbols` used by `map-canvas.ts` and `png-export.ts`, `symbolThumbnail` by `toolbar.ts`) |
| `src/app/map/numeric-input.ts` | `parseNumericInput`: the one rule for numeric editor input (a finite number or a non-blank numeric string, otherwise null so the previous value is kept), shared by `normalizeSymbolScale`, `normalizePathWidth`, `normalizeLabelSize` and `normalizeLabelLetterSpacing`. | active (used by `symbols.ts` and `paths.ts`; `labels.ts` uses it too) |
| `src/app/map/paths.ts` | Path model and constants (`PlacedPath` `{kind, width, points}`, `PathKind` and `PATH_KINDS` river, road, sea-route, `DEFAULT_PATH_KIND` river, width 1–32 default 4 step 1, 2–500 points per path, `MAX_PATHS` 2000, hit tolerance 6 px, handle radius 8 px, draft point spacing 4 px, `RIVER_SOURCE_WIDTH_RATIO` 0.4), the frozen `PATH_CATALOG` (River, Road, Sea route), prototype-safe `pathEntry` and `isPathKind`, and `normalizePathWidth`. | active (used by `editor-store.ts`, `toolbar.ts`, `project-file.ts`, `project-history.ts` and `path-render.ts`) |
| `src/app/map/path-geometry.ts` | Curve geometry: uniform Catmull-Rom through the control points as cubic Bezier segments (`pathSegments`, `CubicSegment`), sampling (`samplePath`, `PATH_SAMPLES_PER_SEGMENT` 16), `distanceToPath`, `hitTestPath` (topmost path within width / 2 plus 6 screen pixels) and `hitTestHandle` (nearest control point within 8 screen pixels, ties to the later point). | active (`hitTestPath` and `hitTestHandle` used by `editor-store.ts`, `samplePath` by `map-canvas.ts` and `path-render.ts`) |
| `src/app/map/path-render.ts` | Shared flat-colour path drawing (`drawPath`, `drawPaths`, `PathContext`, no Path2D): rivers in `RIVER_COLOR` blue, widening from 0.4 × width at the first point (the source) to the full width at the last; roads as solid `ROAD_COLOR` dark ink; sea routes dashed (`seaRouteDash`) in `SEA_ROUTE_COLOR`. | active (`drawPaths` used by `map-canvas.ts` and `png-export.ts`) |
| `src/app/map/labels.ts` | Label model and constants (S4b1): `PlacedLabel`, `LabelFont` and `LABEL_FONTS` (`serif`, `sans`), `LabelColor` and `LABEL_COLORS` (`ink`, `sepia`, `red`, `blue`, `green`, `white`), the frozen `LABEL_FONT_CATALOG` (system font stacks only) and `LABEL_COLOR_CATALOG` (fill and halo colours), prototype-safe `labelFontEntry`, `isLabelFont`, `labelColorEntry`, `isLabelColor`, `isLabelText`, `normalizeLabelText`, `normalizeLabelSize`, `normalizeLabelLetterSpacing` and `labelCssFont`. | active (used by `editor-store.ts`, the label controls, `project-file.ts` and the renderers) |
| `src/app/map/label-geometry.ts` | Approximate label boxes without DOM measuring (`labelBounds`, centred on the anchor, height = size × `LABEL_LINE_HEIGHT` 1.2, width estimated per character from size, font, bold and letter spacing) and `hitTestLabel` (topmost label whose box, grown by 4 screen pixels, contains the point). | active (used by `editor-store.ts` and the canvas selection outline) |
| `src/app/map/label-render.ts` | Shared label drawing (`drawLabel`, `drawLabels`, `LabelContext`): centred text with `fillText`, plus a round-joined `strokeText` halo (line width 0.16 × size, at least 1) when the halo is on, and canvas `letterSpacing` in pixels. | active (`drawLabels` used by the canvas label layer and `png-export.ts`) |
| `src/app/map/prng.ts` (S5a1) | Seeded integer PRNG (`createPrng(seed)` returning a `Prng` with `next()` in [0, 1) and `nextUint32()`, mulberry32) and `hash2(seed, x, y)`, a uint32 hash of an integer lattice point. Integer arithmetic only, so the same seed gives the same values in every engine. | active (S5b: used by the Generate dialog) |
| `src/app/map/noise.ts` (S5a1) | Seeded 2D value noise (`createNoise2D(seed)`, `Noise2D`, values in [0, 1], 0 for non-finite input) and `fractalNoise2D(noise, x, y, octaves, persistence)`; continuity constants `NOISE_CONTINUITY_DISTANCE` 0.001 and `NOISE_CONTINUITY_BOUND` 0.01. No sin, cos, exp, pow or log. | active (S5b: used by the Generate dialog) |
| `src/app/map/generation-options.ts` (S5a1) | Generation options: `LANDMASS_STYLES` and the frozen `LANDMASS_STYLE_CATALOG` (Continents, Islands, Archipelago, Pangaea), prototype-safe `isLandmassStyle` and `landmassStyleEntry`, the limits and defaults, `normalizeLandAmount`, `normalizeSeed` and strict `validateGenerationOptions` for untrusted options (`GenerationOptions`, `GenerationOptionsResult`). | active (S5b: used by the Generate dialog) |
| `src/app/map/landmass.ts` (S5a1) | Deterministic generator `generateLandmass(options, {width, height})` returning a `GeneratedLandmass` `{columns, rows, terrain, biome, symbols}`: fresh terrain (Sea, Water for enclosed lakes, Land) and biome rasters (Grass, Sand, Rocks, Forest, Snow, Swamp, Hills on Land; None elsewhere) and, when `decorate` is on, spaced `mountain` symbols on Rocks, Snow and Hills and `conifer`/`deciduous` symbols on Forest (`DECORATION_MIN_SPACING`, `MAX_DECORATIONS`). Invalid options or sizes throw a `RangeError`. | active (S5b: used by the Generate dialog) |
| `src/app/editor/generation-protocol.ts` (S5a2) | The worker message protocol, shared by the worker entry and the specs (no Angular, rxjs, Konva or DOM): `GenerationRequest` `{id, options, width, height}`, `GenerationResult`, `GenerationResponse` and `handleGenerationRequest(message, generate = generateLandmass)`, which never throws. It answers `{id, ok: true, columns, rows, terrain, biome, symbols}` with the generator's own fresh arrays, or `{id, ok: false, error}` for invalid options, a size outside 1–8192 or a generator throw (id -1 when the message has no usable non-negative integer id). | active (S5b: used by the Generate dialog) |
| `src/app/editor/generation.worker.ts` (S5a2) | The Web Worker entry: listens for `message` on `self`, answers with `handleGenerationRequest(event.data)` and transfers the terrain and biome buffers of a success response. It is bundled as a separate `worker-*.js` chunk through the `new Worker(new URL('./generation.worker', import.meta.url), {type: 'module'})` call in `generation-worker-factory.ts`, excluded from `tsconfig.app.json` and type-checked with `npx tsc -p tsconfig.worker.json --noEmit` (lib `es2022` + `webworker`). | active (S5b: used by the Generate dialog) |
| `src/app/editor/generation-client.ts` (S5a2) | `createWorkerGenerationClient(createWorker, timers?)` returning a `GenerationClient` `{generate(request), dispose()}`: the worker is created on the first `generate`, every request gets a unique increasing id, responses are matched by id (unknown or late ids are ignored), and an `ok: false` response, an `error` or `messageerror` event, a throwing `postMessage` or factory, or the `GENERATION_TIMEOUT_MS` (30000 ms) timeout reject with an `Error`. A timeout, error event, messageerror event or `dispose()` terminates the worker and rejects every request pending on it; the next `generate` starts a fresh worker. | active (S5b: used by the Generate dialog) |
| `src/app/editor/error-text.ts` (S5a2) | `errorText(value)`: short, non-empty text for a thrown value or an error field, never throwing; shared by the worker protocol and the worker client. | active (S5b: used by the Generate dialog) |
| `src/app/editor/generation-worker-factory.ts` (S5a2) | `createGenerationWorker()` (the only code that names `Worker`) and `createDefaultGenerationClient()`. Nothing runs at load; without a usable `Worker` the first generation fails with 'Map not generated: the generator failed.'. | active (S5b: used by the Generate dialog) |
| `src/app/editor/generation-result.ts` (S5a2) | `checkGenerationResult(value, project)`: the strict, never-throwing check of a worker result (matching columns and rows, `Uint8Array` rasters of columns × rows, terrain codes 0–2, biome codes 0–7 and None off Land, symbols with a catalog kind, finite in-map x and y and a scale of 0.25–4), returning the rasters and fresh `{kind, x, y, scale}` symbol copies, or null. | active (S5b: used by the Generate dialog) |
| `src/app/editor/editor-store.ts` (`MapGeneration`, S5a2) | The exported `MapGeneration` interface and `GenerationOutcome` (`applied`, `invalid`, `busy`, `failed`, `stale`), implemented by `EditorStore`: the signals `generating` and `generationMessage`, `setGenerationClient(client \| null)` and `generateMap(options)`, which never rejects. A call while one is pending resolves `busy`; invalid options resolve `invalid`; otherwise the result is checked, then the store ends open drafts, strokes and drags and clears selections as undo does, writes terrain and biome in place, appends the decorations that fit under `MAX_SYMBOLS` after the existing symbols (symbols, paths and labels are kept) and fires `regionChanged` once with the full map and `symbolsChanged` once when decorations were added. An identical result with no decoration added is a no-op. New and Open make a pending request stale. The default worker client is created on the first valid, non-busy call and lives as long as the store; disposing it when the editor is destroyed is follow-up work (the editor lives for the whole app session). | active (S5b: used by the Generate dialog) |
| `src/app/map/project-history.ts` (`generate` entry, S5a2) | `GenerateHistoryEntry` `{type: 'generate', before, after, insertIndex, symbols}`, `GenerateHistoryEffect` `{type: 'generate', rect, symbols}` and `packCells(terrain, biome)`: one generation, including its decorations, is one undo step in the shared history (`MAX_HISTORY` 100). Undo writes the packed before cells in place and removes the inserted decorations; redo writes the after cells and re-inserts fresh copies at the same index. | active (S5b: used by the Generate dialog) |
| `src/app/map/map-content.ts` (S5b) | `hasPaintedTerrain(project)`: true when any terrain cell is not Sea or any biome cell is not None (symbols, paths and labels are ignored); an early-exit scan with no allocation, called by the Generate dialog at each press. | active (S5b) |
| `src/app/editor/seed-source.ts` (S5b) | `randomSeed()` (global crypto and `Math.random`) or `randomSeed(cryptoLike, random?)` (an explicit `RandomValuesSource`; null or undefined means no crypto): an integer seed in 0–4294967295 from `crypto.getRandomValues`, falling back to `Math.random` when crypto is missing, has no usable `getRandomValues` or throws; never throws, every result goes through `normalizeSeed`. `SeedSource` (`providedIn: 'root'`, `next()`) is the injectable source the dialog uses, replaceable through providers. | active (S5b) |
| `src/app/editor/editor-store.ts` (`GenerateDialogState`, S5b) | The exported `GenerateDialogState` interface, implemented by `EditorStore`: `generateDialogOpen`, `openGenerateDialog()` (also clears the success note), `closeGenerateDialog()`; the remembered `generationStyle`, `generationLandAmount` and `generationDecorate` with their setters (unknown input; kept across New and Open); `dialogGenerationOnTop` (true exactly when the top undo step is a generation started from the dialog: every other history push, Undo, Redo, New and Open clear it; no-op, invalid, busy, failed and stale results leave it unchanged); `dialogGenerationApplied` (the **Map generated.** note); and `generateMapFromDialog(options)`, which behaves like `generateMap` (unchanged) but marks its applied entry. All pushes go through the private `pushHistory`. | active (S5b) |
| `src/app/editor/tools.ts` (`LABEL_TOOLS`, S4b2a) | The label tools `add-label` (**Add label**), `select-label` (**Select label**) and `erase-label` (**Erase label**) in a new `label` group, appended to `ALL_TOOLS` after `PATH_TOOLS`. | active (S4b2b) |
| `src/app/editor/editor-store.ts` (`LabelEditing`, S4b2a) | The exported `LabelEditing` interface (extends `LabelStreams`), implemented by `EditorStore`: the label controls `labelText` (default `New label`), `labelSize`, `labelFont`, `labelBold`, `labelItalic`, `labelColor`, `labelHalo` and `labelLetterSpacing`; `selectedLabelIndex` (-1 for none); and `labelMessage` ('' or exactly `Label not placed: enter a label text first.` / `Label not placed: the map already has 2000 labels.`). | active (S4b2b) |
| `src/app/editor/editor-store.ts` (label operations, S4b2a) | `placeLabel` (Add label: one label with the current text and style centred at a press inside the map, one undo step; presses outside the map, non-finite points and other tools are ignored and leave the message unchanged; the text check comes before the 2000-label limit; placing never selects and a success clears the message); `selectLabelAt` (Select label: topmost label within 4 screen pixels via `hitTestLabel` and the view scale, loads its text and style into the controls and starts a drag; an empty press deselects and keeps the controls); `dragLabel` / `endLabelDrag` (moves by the pointer delta from the press, clamped to the map; one undo step per drag that moved); `eraseLabelAt` (Erase label: removes the topmost label, one undo step); `deleteSelectedLabel` (Select label: ends the drag, deletes the selected label as one step and returns true). | active (S4b2b) |
| `src/app/editor/editor-store.ts` (label setters, S4b2a) | `setLabelText`, `setLabelSize` (8–256, rounded), `setLabelFont` (`serif`/`sans`), `setLabelBold`, `setLabelItalic`, `setLabelColor` (the six catalog ids), `setLabelHalo` (real booleans only) and `setLabelLetterSpacing` (0–64, rounded); unusable input changes nothing. Without a selection they set the defaults for the next Add label, and an unusable text sets the text to '' (owner Q1). With a label selected under Select label they first end an open drag, then edit that label as one undo step per changed value; an unusable text is rejected and the control keeps the label's text. After deselecting, new labels copy the last selected label. | active (S4b2b) |
| `src/app/editor/editor-store.ts` (label lifecycle, S4b2a) | A tool change ends an open label drag (as one undo step if it moved), clears the label message and clears the label selection unless Select label is chosen; undo and redo end the drag and clear the selection first; New and Open drop the drag, selection and message silently and keep the label controls. | active (S4b2b) |
| `src/app/editor/editor-store.ts` (`statusText`, S4b2a) | Status text `Add label: Serif · Size 32` (font label and label size) for Add label, and only the tool name for Select label and Erase label. | active (S4b2b) |
| `src/app/editor/shortcuts.ts` | Undo/redo keyboard shortcut mapping, `isSymbolDeleteKey` (Delete/Backspace without Ctrl, Meta or Alt) and (S4a2) `isPathFinishKey` (Enter) and `isPathCancelKey` (Escape), all ignoring keys typed into form fields. | active (used by `map-editor.ts` and `space-pan.ts`) |
| `src/app/editor/space-pan.ts` | Space-as-pan-modifier state: decides pan or paint on pointer down, and whether to cancel the Space key default so a focused button is not pressed after a Space+drag. | active (used by `map-canvas.ts`) |

Key constants:

- `CELL_SIZE` = 4 map units per raster cell, so a 2048 × 2048 map is a 512 × 512 grid.
- Default map size 2048 × 2048; maximum dimension 8192.
- `MAX_HISTORY` = 100 undo steps, shared by strokes, symbol edits, path edits and label edits.
- Brush radius 4–256 map units, default 32.
- Zoom 0.05–16, step 1.25.
- Symbol design box 64 map units at scale 1; symbol scale 0.25–4, default 1, step 0.05; at most 10000 symbols per project.
- Path width 1–32 map units, default 4, step 1; 2–500 control points per path; at most 2000 paths per project.
- Landmass generation (S5a1, active since S5b): styles `continents` (default), `islands`, `archipelago` and `pangaea`; land amount (the share of the map that becomes non-Sea) 0.1–0.7, default 0.4, step 0.05; seed an integer from 0 to 4294967295; decorations on by default; `DECORATION_MIN_SPACING` 24 map units; `MAX_DECORATIONS` 3000 per generation; the outermost ring of cells is always Sea and Water is used only for enclosed lakes; the same options and map size always give the same bytes.
- Landmass generation in the editor (S5a2, active since S5b): the worker timeout is 30000 ms; the messages are `Map not generated: <reason>` (invalid options, with the validator's reason), `Map not generated: the generator failed.`, `Map not generated: the generator returned an invalid result.` and `Map generated without some decorations: the map already has 10000 symbols.`; undo, redo and other edits leave the message as it is and New and Open clear it.
- Generation history memory: each `generate` entry stores one packed byte per cell ((terrain << 3) | biome) before and after the generation, 2 bytes per cell plus the decorations: 512 KiB per entry at 2048 × 2048 (about 50 MiB for 100 entries) and 8 MiB per entry for an opened 8192 × 8192 project (up to about 800 MiB).
- Labels (S4b1): text 1–100 characters on one line; size 8–256 map units, default 32, step 1; letter spacing 0–64 map units, default 0, step 1; at most 2000 labels per project; hit tolerance 4 screen pixels; defaults serif font, ink colour, halo on, not bold, not italic.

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
- `symbols` is an array of at most 10000 placed symbols, in placement order (later entries are drawn
  on top). Each entry is exactly `{ "kind", "x", "y", "scale" }`: `kind` is a shipped catalog kind (see
  the symbol catalog below), `x` is a number from 0 to `width`, `y` a number from 0 to `height` (the
  symbol centre in map units) and `scale` a number from 0.25 to 4. Files saved in S2 with an empty
  `symbols` array stay valid. Entries are checked in order and the first problem is reported:
  `symbols must be an array`, `symbols must have at most 10000 entries`, then for entry *i*
  `symbols[i] must be an object`, `symbols[i] has an unknown key "…"`,
  `symbols[i].kind must be a known symbol kind`, `symbols[i].x must be a number from 0 to <width>`,
  `symbols[i].y must be a number from 0 to <height>` and `symbols[i].scale must be a number from 0.25 to 4`.
  Save writes each symbol with exactly those four keys.
- `paths` (S4a1) is an array of at most 2000 paths, drawn in array order (later entries on top). Each
  entry is exactly `{ "kind", "width", "points" }` and each point exactly `{ "x", "y" }`: `kind` is
  `river`, `road` or `sea-route`; `width` is any finite number from 1 to 32 (kept exactly, also when
  not whole); `points` has from 2 to 500 control points in drawing order (a river's first point is its
  source), with `x` a number from 0 to `width` and `y` a number from 0 to `height`, bounds included.
  Files saved earlier with an empty `paths` array stay valid. Paths are checked after the symbols, in
  order, and the first problem is reported: `paths must be an array`,
  `paths must have at most 2000 entries`, then for path *i* `paths[i] must be an object`,
  `paths[i] has an unknown key "…"`, `paths[i].kind must be a known path kind`,
  `paths[i].width must be a number from 1 to 32`, `paths[i].points must be an array`,
  `paths[i].points must have from 2 to 500 entries`, and for point *j*
  `paths[i].points[j] must be an object`, `paths[i].points[j] has an unknown key "…"`,
  `paths[i].points[j].x must be a number from 0 to <width>` and
  `paths[i].points[j].y must be a number from 0 to <height>`. Save writes each path and point with
  exactly those keys. Note: projects near the limits (2000 paths × 500 points) can exceed the 16 MiB
  file limit; such a project would save but not reopen.
- Path editing defaults (S4a2): file points lie within 0..`width` and 0..`height`, and dragged points
  and dragged paths are clamped into the map; finishing a draft never selects the new path; Save and
  Export PNG ignore an unfinished draft.
- `labels` (S4b1) is an array of at most 2000 labels, drawn in array order (later entries on top).
  Each entry has exactly the keys `text`, `x`, `y`, `size`, `font`, `bold`, `italic`, `color` and
  `halo`, plus an optional `letterSpacing` (read as 0 when absent; Save always writes it). `text` is
  1–100 UTF-16 code units, not blank, with no control characters (U+0000–U+001F, U+007F–U+009F) and no
  line or paragraph separator (U+2028, U+2029), so it is a single line; `x` is a number from 0 to
  `width` and `y` from 0 to `height` (the text centre in map units); `size` is a number from 8 to 256
  (fractional values are kept exactly); `font` is `serif` or `sans`; `color` is one of `ink`
  (`#2b2118`), `sepia` (`#704214`), `red` (`#9b2226`), `blue` (`#1d3f6e`), `green` (`#2d5a27`) or
  `white` (`#ffffff`), stored by id; the dark colours have a parchment halo (`#f4ecd8`) and white an ink
  halo; `bold`, `italic` and `halo` are booleans; `letterSpacing` is a number from 0 to 64 (kept
  exactly). Labels are checked after the paths and before the settings, in order, and the first
  problem is reported: `labels must be an array`, `labels must have at most 2000 entries`, then for
  label *i* `labels[i] must be an object`, `labels[i] has an unknown key "…"`,
  `labels[i].text must be a non-blank single line of at most 100 characters`,
  `labels[i].x must be a number from 0 to <width>`, `labels[i].y must be a number from 0 to <height>`,
  `labels[i].size must be a number from 8 to 256`, `labels[i].font must be a known label font`,
  `labels[i].bold must be a boolean`, `labels[i].italic must be a boolean`,
  `labels[i].color must be a known label color`, `labels[i].halo must be a boolean` and
  `labels[i].letterSpacing must be a number from 0 to 64`. Save writes each label with exactly the ten
  keys in that order. Files saved earlier with an empty `labels` array stay valid and the file version
  stays 1; builds before S4b1 reject files that contain labels.
- `settings` is exactly `{ "name": ... }`, a string of at most 200 characters.
- Unknown top-level keys and unknown `settings` keys are rejected, and so are files larger than 16 MiB.
- Open validates everything before changing anything. A rejected file shows the error message and
  leaves the map, the undo history and the view unchanged.
- Download names come from `settings.name`: trimmed, lowercased, each run of characters other than
  `a–z`, `0–9`, `_` and `-` replaced by `-`, leading and trailing dashes removed, at most 100
  characters, `untitled-map` when nothing is left, then `.json` or `.png`.
- PNG export draws 1 pixel per map unit, each 4 × 4 cell as one sharp block; the last cell column and
  row are cropped when the size is not a multiple of 4. There is no size cap; if the browser cannot
  draw or encode the image, the error message is shown instead. The project's paths (S4a1) are drawn
  after the terrain and below the symbols, in array order at 1 pixel per map unit; if they cannot be
  drawn, the message ends with `the paths could not be drawn.` and no symbols are drawn. The symbols
  are then drawn on top in placement order; if they cannot be drawn, the message ends with
  `the symbols could not be drawn.` The labels (S4b1) are drawn last, on top of the paths and the
  symbols, in array order; if they cannot be drawn, the message ends with
  `the labels could not be drawn.`

## Symbols

S3a added the symbol model, the catalog, its artwork, drawing and the file format; S3b activated
them in the UI: the Symbols group in the Tools strip, the Symbol palette and Symbol scale in the
Properties panel, the symbol layer on the map canvas, the Delete/Backspace key and symbol undo/redo
in the shared history. Symbols have no rotation or flip, and placed symbols are not rescaled.

Symbol catalog (`SYMBOL_CATALOG` in `src/app/map/symbols.ts`; kind and label, in palette order):

| Kind | Label |
| --- | --- |
| `mountain` | Mountain |
| `mountain-range` | Mountain range |
| `conifer` | Conifer tree |
| `deciduous` | Deciduous tree |
| `castle` | Castle |
| `bastion` | Bastion |
| `tower` | Tower |
| `city` | City |
| `village` | Village |
| `camp` | Camp |
| `ruins` | Ancient ruins |
| `port` | Port |
| `temple` | Temple |
| `cave` | Cave entrance |
| `ship` | Ship |
| `bridge` | Bridge |

The artwork is original vector path data authored for this app in `src/app/map/symbol-art.ts`
(ink outlines in `#2b2118` with flat fills); no image, font, SVG or texture asset files are used.

## Reference look roadmap

The layout follows the owner's reference arrangement (S2a). The finished look is planned like this:

- **Parchment look** (textured land and sea, smooth ink-outlined coastlines with ripple lines, a
  decorative border frame and a compass rose) comes after the P0 slices as the P1 **Themes** work,
  built on top of the S5 coastline rendering. Until then the map uses flat catalog colours.
- **Symbols** (S3) are original hand-drawn-style vector path data built into the app, placed, moved
  and erased on the map canvas and drawn into PNG exports.
- **Importing the owner's own PNG/SVG asset packs** is the P1 **Asset packs** work.
- No third-party artwork, textures or other assets are copied into the app.

## Manual browser check for the path layer (S4a2)

The Konva path layer cannot be built under the jsdom unit tests, so check it by hand at
http://localhost:4800: the paths sit between the terrain and the symbols and follow pan and zoom;
the draft preview shows in the current style with dots at the draft points; the selected path shows
a highlight and handles that keep their screen size while zooming; an exported PNG contains the
paths but no highlight, handles or draft; a Space+double-click or middle-button double-click pans
and does not finish the draft.

## Manual browser check for the label layer (S4b2b)

The Konva label layer cannot be built under the jsdom unit tests, so check it by hand at
http://localhost:4800: labels sit above the symbols and follow pan and zoom; the selected label's
dashed outline keeps its screen size while zooming and follows a drag; restyling a selected label
redraws it; typing in Label text and then clicking the map commits the text first; labels from an
opened file appear; an exported PNG contains the labels but no outline.

## Manual browser check for the Generate dialog (S5b)

Under jsdom the canvas registers no pointer listeners and the Worker does not exist, so check by hand
at http://localhost:4800: with the dialog open, presses, drags, the mouse wheel and Space+drag over the
map paint, place and pan nothing; **Generate** shows *Generating…*, then the new landmass appears on
the canvas and **Map generated.** in the dialog; one **Undo** after closing restores the previous
terrain; Escape and **Close** return focus to **Generate…**; Tab stays inside the dialog.

## Not yet activated

| Slice | Feature | Status |
| --- | --- | --- |
| S4b | Labels | done: S4b1 (model, geometry, drawing, history entries, project files and PNG export), S4b2a (label tools and store editing) and S4b2b (Labels tool group, Properties controls, keyboard and the canvas label layer); all activated, see above |
| S5 | Landmass generation (continents and islands) | activated (S5b) through the **Generate…** menu button and the Generate map dialog, on top of the S5a1 generation core (`prng.ts`, `noise.ts`, `generation-options.ts`, `landmass.ts`) and S5a2 (the generation Web Worker, its client, `EditorStore.generateMap` and the `generate` undo step); see the activated features above. Still out: the seed and generation options are not saved in the project file; P1 heightmaps, erosion, climate, realistic rivers, themes and textures |
| S5 | Coastline rendering | not yet activated |
