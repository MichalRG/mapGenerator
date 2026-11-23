# Fantasy Map Generator: user guide

This guide describes every feature of the editor by what you do with it. For the exact controls, limits,
file format details and the source files behind each feature, see [FEATURES.md](FEATURES.md).

The editor runs in the browser (`npm start`, then http://localhost:4800) or as a macOS desktop app
(`npm run desktop`). Everything works locally: there is no account, server or cloud storage.

## The editor at a glance

- **Menu bar** (top): New, Open, Save, Export PNG, Export…, Generate…, Theme, Border frame, Compass rose,
  Map details…, Places…, Detail map…, Undo, Redo, Zoom out, Zoom in, Reset view and the zoom percentage.
- **Layers list** (top left): Labels, Symbols, Paths, Regions, Land and Water, each with show/hide and lock;
  the four item layers can also be moved up and down.
- **Tools strip** (left): View, Terrain, Biomes, Symbols, Paths, Regions and Labels tools.
- **Map canvas** (centre) with pan and zoom.
- **Properties panel** (right): the settings of the active tool or the selected item, including place notes.
- **Status bar** (bottom): the active tool and its settings, and the pointer's map coordinates.
- Errors appear in a banner under the menu bar with a **Dismiss message** (×) button.

## Creating a map

### Start or generate

- **New** starts an empty 2048 × 2048 all-Sea map (there is no confirmation; save first).
- **Generate…** creates land automatically: choose a **Style** (Continents, Islands, Archipelago or
  Pangaea), the **Land amount** and a **Seed**. **Decorations** (on by default) also places mountain and
  tree symbols. **Keep existing symbols, paths, labels and regions** keeps your items; without it they are
  removed in the same undo step. Generation runs in the background.

### Paint terrain and biomes

- Terrain brushes: **Land**, **Water** (lakes) and **Sea**. Painting land on water gives Grass/Plains;
  painting water removes land and its biome.
- Biome brushes (only on land): **Grass/Plains**, **Sand/Desert**, **Rocks**, **Forest**, **Snow**,
  **Swamp** and **Hills**.
- **Brush size** (4–256 map units) is in the Properties panel.
- Coastlines and biome borders are drawn smooth with an ink outline at every zoom, on screen and in exports.

### Symbols

- **Place symbol**: choose a kind in the **Symbol palette** and click the map. Built-in, original hand-drawn
  style artwork: mountain, mountain range, conifer and deciduous trees, castle, bastion, tower, city, village,
  camp, ruins, port, temple, cave, ship and bridge. **Symbol scale** goes from 0.25 to 4.
- **Select symbol**: click to select, drag to move, Delete or Backspace to remove.
- **Erase symbol**: click a symbol to remove it.
- **Your own icons**: **Import icons…** adds PNG or SVG files to the palette's **Custom** section; they are
  saved inside the project file. **Remove icon** removes one.

### Rivers, roads and sea routes

- **Draw path**: choose River, Road or Sea route and a width (1–32), click points, then finish with a
  double-click or Enter (Escape cancels). Rivers taper towards their source; sea routes are dashed.
- **Select path**: drag control points to reshape a path; **Erase path** removes one.

### Labels

- **Add label**: click the map and type. Set the size, font (Serif or Sans-serif), bold, italic, colour
  swatches, halo and letter spacing.
- **Curve** bends a label along an arc (for example along a bay).
- **Select label** moves and edits a label; **Erase label** removes one.

### Regions and kingdoms

- **Draw region**: click control points around an area; press Enter or click the first point to close it.
- **Select region**: click inside or on the border to select, drag the handles to reshape, Delete to remove.
- Each region has a **Kind** (Kingdom, Province or Region), a **Colour** and a **Border style**. Regions
  are drawn as a light tint with a border, on their own **Regions** layer.

## Describing the world

- **Map details…** edits the map **Title** and a multi-line **Description**.
- **Place notes**: when a symbol, label or region is selected, the Properties panel shows its **Name** and
  **Description**. Notes are saved with the project but never drawn on the map or in exports.
- **Places…** opens a panel listing every named place (symbols, labels and regions), sorted by name, with
  search (name and description), a kind filter and the region each place lies in. Choosing a row centres the
  map on the place and selects it.
- With a select tool, hovering a named item shows its name in a tooltip.

## Look and layout

- **Theme**: **Coloured**, **Parchment** (paper texture, inner coast shading and sea ripples) or
  **Monochrome**.
- **Textures**: in Parchment and Monochrome, the Properties panel's **Textures** section imports your own
  PNG textures for Land and for Sea and water.
- **Border frame** adds a decorative double frame with a paper margin; **Compass rose** adds a compass in
  the bottom-right corner.
- **Layers**: hide or show any layer (eye button), lock a layer against edits (padlock), and reorder Labels,
  Symbols, Paths and Regions to change what is drawn on top. Hidden layers are left out of exports.

## Undo and redo

- **Undo** and **Redo** (Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z or Ctrl+Y) cover every edit: strokes, symbols,
  paths, labels, regions, notes, generation and layer settings, up to 100 steps.

## Navigation

- **Pan**: the Pan tool, middle-mouse drag, or hold Space and drag with any tool.
- **Zoom**: the mouse wheel (around the cursor) or Zoom in / Zoom out; **Reset view** fits the map.
- The status bar shows the map coordinates under the pointer.

## Saving and sharing

- **Save** writes a JSON project file with everything: terrain, biomes, items, notes, regions, imported
  icons and textures, theme and layer settings. **Open** loads a project file; files from all earlier
  versions of the editor still open.
- **Export PNG** saves the map as an image at 1 pixel per map unit.
- **Export…** offers **PNG** or **JPEG** (with quality), a **Scale** of 1x, 2x or 4x, **Tiles** (2048 or
  4096 px tiles in a ZIP, up to 8x, for very large prints) and **SVG** (vector paths, labels and symbols over
  the raster).
- Very large maps (up to 8192 × 8192 map units) are supported; on the largest maps some smooth rendering is
  replaced by the plain raster to keep editing fast.

## Detail maps

- **Detail map…** creates a new, separately editable map of part of the world at **2x** or **4x**
  resolution. Choose the visible area, enter the area, or **Fit to region**.
- The detail map follows the world's smooth coastline and biome borders (with optional extra coastline
  detail), and copies the symbols, paths, labels and regions inside the area, with their notes.
- It is saved as its own project file and can open straight away; **Map details** shows which world map
  and area it came from. The world map is not changed.

## Desktop app (macOS)

- `npm run desktop` opens the editor in its own window; `npm run desktop:dist` builds an unsigned Apple
  silicon app and zip in `release/`. On first launch, use right-click Open or **System Settings > Privacy &
  Security > Open Anyway**.
- In the desktop app, **Open** and **Save** use native file dialogs, **Save** writes back to the same file,
  and **File > Save As…** (Shift+Cmd+S) saves a copy. Exports and detail maps use a native save dialog.
- The native **File** menu has New (Cmd+N), Open (Cmd+O), Save (Cmd+S), Save As and Export.
- The window title shows a bullet when the map has unsaved changes; closing asks Save, Don't Save or Cancel.

## Not included

- Advanced generation (heightmaps, erosion, climate, realistic rivers).
- Asset packs as ZIP files or folders (single icons and textures can be imported).
- Cloud accounts, synchronisation and public maps.
- Windows and Linux desktop builds, code signing, auto-update, recent files and file associations.
- Frames of detail maps on the world map, and navigation between world and detail maps.
