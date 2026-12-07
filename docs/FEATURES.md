# Fantasy Map Generator: features and where they live

This file records which features are activated, where they are activated, and which source files
implement them. Every later slice keeps it up to date.

For a shorter, user-facing description of every feature, see [USER-GUIDE.md](USER-GUIDE.md).

## Crests layer

Ten built-in crest kinds (`crest-lion`, `-eagle`, `-dragon`, `-tower`, `-crown`, `-swords`, `-stag`,
`-rose`, `-wolf`, `-anchor`; picker labels Lion … Anchor, catalogue labels *Lion crest* … because Tower,
Eagle and Wolf already name symbols) are built-in symbol kinds (`CREST_KINDS` in `symbol-categories.ts`,
in no Symbols category, so they never reach the Symbols palette, Scatter or the settlement export). Their
art (`crest-art.ts`) is a heater shield 40 × 48 units in the 64-unit box (`CREST_HALF_WIDTH` 20,
`CREST_HALF_HEIGHT` 24) with a field tincture, an optional division clipped to the shield (per pale,
per bend, wavy base), a charge, a solid ink depth edge, a lighter sheen, a light bevel and an ink
outline; every paint is opaque. Parchment maps crest colours to a wide sepia ramp by lightness
(`crestParchmentArt`), Parchment (tinted) mutes them, Monochrome greys them. A built-in crest's hit area
is its shield box.

- **Storage**: crests are `project.symbols` entries. An imported crest is `{kind: 'custom', asset, …,
  crest: true}` (file: `asset` plus `"crest": true`). Crests may carry `opacity` (0.1–1 on the 0.05 grid,
  written only below 1). Open rejects `crest` on a built-in kind or with any value but `true`, `opacity` on
  a non-crest, and an opacity out of range or off the grid; an explicit `opacity: 1` is dropped. The
  layer of an item is `symbolItemLayer` (crest kinds and `crest: true` items → `crests`). Maps without
  crests save, draw and export byte-identically.
- **Opacity**: `drawSymbol` multiplies the context alpha by the item's opacity (and sets it back
  explicitly before `restore`), so canvas, PNG/JPEG, tiles, SVG and detail maps fade the whole crest or
  imported image; opaque items make no extra calls.
- **Layer**: `crests` (label **Crests**) is a map layer and a movable item layer, directly above Resources
  by default (Labels, Crests, Resources, Symbols, Paths, Regions). Orders without it get Crests directly
  above Resources (after Resources is placed above Symbols); `compactLayerOrder` leaves Crests out while it
  sits directly above Resources, so older orders save unchanged. `itemDrawSteps` places the compass as if
  Resources and Crests were absent and draws each directly above its lower neighbour. Exports load the
  imported icons when a custom symbol or imported crest sits on a shown layer (`exportNeedsIcons`). Files
  of version 1 or 2 may not name `crests` in a layer list or order.
- **Crest tool** (`crest`, in the **Resources** group after Resource): `CrestProperties` shows the
  **Crests** radiogroup (ten shields, then every project icon), **Import crest…** (the `IconImporter`
  with target `crest`: same checks and messages as Import icons…, shown in the toolbar banner; the
  first icon becomes the Crest choice, the Symbols palette choice is untouched), **Size** and **Opacity**
  (10–100%, step 5). A click places one crest (`placeCrest`, one `symbol-add` step) unless the Crests
  layer is hidden or locked. With Select symbol, a selected editable crest shows **Opacity** in the
  Properties panel (`setSelectedCrestOpacity`, one `symbol-opacity` undo step).
- **Legend**: **New entry symbol** has a **Crests** group; legend files accept crest kinds; a crest's
  icon fills its row height.
- **Generate** (Extras → **Crests** select Off/Cities/Regions, `crests?: 'cities' | 'regions'`, dialog
  default Cities, sent for both generators; legacy `crests: true` validates to `'cities'` with
  byte-identical output, `false` to absent; other values are rejected).
  **Cities**: `placeCrests` in `generated-crests.ts`, own seed salt 96, World maps with settlements only. It ranks
  settlements by tier (capital, large, medium, small; cathedral cities, castle towns, cities and walled
  towns first within a tier), takes 3–6 of them, gives each a different shuffled crest at scale 0.7 and
  full opacity, offset to the upper right of the town (else upper left, right, left) avoiding the
  settlement name boxes and the map edge. Resources then keep clear of the crests. The worker returns
  them as `crests` (crest kinds only; regular symbols and resources may not hold crest kinds; rejected
  unless the request is World with settlements and `crests: true`); the store appends them after the
  resources within the symbol cap and the same undo step. A locked Crests layer blocks such a generation
  (*Map not generated: the Crests layer is locked.*). Absent or `false` gives byte-identical output.
  **Regions**: `placeRegionCrests` (salt 96, stream 1), for both generators. The store sends
  `regionAnchors` (`regionAnchors()` in `region-anchors.ts`: per region the point inside the region and
  the map farthest from its outline and the map frame, a 16 × 16 grid search refined twice; regions
  wholly off the map have none; each anchor `{x, y, r}` carries `r`, its distance to the outline or frame)
  with the request, like the settlement name bounds, only for a same-size
  generation that keeps the items; the worker checks them (`validRegionAnchors`: at most 500 plain
  anchors, finite x/y and a finite r ≥ 0) and passes them to `generateLandmass` as its fourth argument. One crest per anchor at
  scale 0.7, kinds from a seed-shuffled list cycling past ten; without anchors one per 4-connected Land
  area of at least 2% of the Land (largest first, at most 10) at its pole of inaccessibility on the
  raster (the cell farthest from non-Land and the frame, nearest the middle of the tied cells). Each crest
  tries the anchor, then one crest step up, down, right, left and diagonally, to avoid settlement name
  boxes, settlement drawings and earlier crests (landmass crests stay on their Land area; a region crest
  only takes an offset whose distance plus the crest's larger half-size is within `r`, so it stays inside
  its region), kept on the
  map. The result check accepts region crests with any generator; the lock intent counts them as adding
  crests.

Implementation: `src/app/map/crests.ts`, `src/app/map/crest-art.ts`, `src/app/map/parchment-symbol-art.ts`,
`src/app/map/symbol-render.ts`, `src/app/map/symbols.ts`, `src/app/map/resources.ts`, `src/app/map/layers.ts`,
`src/app/map/layer-order.ts`, `src/app/map/layer-locks.ts`, `src/app/map/project-file.ts`,
`src/app/map/project-history.ts`, `src/app/map/generated-crests.ts`, `src/app/map/landmass.ts`,
`src/app/map/legend-layout.ts`, `src/app/editor/tools.ts`, `src/app/editor/crest-properties/`,
`src/app/editor/icon-import.ts`, `src/app/editor/editor-store.ts`, `src/app/editor/toolbar/`,
`src/app/editor/map-canvas/map-canvas.ts`, `src/app/editor/png-export.ts`, `src/app/editor/generation-result.ts`,
`src/app/editor/generate-dialog/`.

## Resources layer

Fifteen resource kinds (`resource-wood`, `-stone`, `-iron`, `-gold`, `-coal`, `-diamond`, `-wheat`,
`-rice`, `-fish`, `-salt`, `-grapes`, `-horses`, `-pigs`, `-cattle`, `-sheep`; labels Wood … Horses, Pigs,
Cattle, Sheep) are built-in symbol kinds
(`RESOURCE_KINDS` in `symbol-categories.ts`, which also keeps them out of every Symbols category, so they
never reach the Symbols palette, Scatter or the settlement export). Their art is a round badge in the
64-unit design box: a light token (radius 12.4, ink ring 1.6) with a pictogram inside (log pile, stone
blocks, anvil, gold bars, coal lumps, cut diamond, wheat sheaf, rice bowl, fish, salt cubes, grapes,
horse head, pink pig, black-and-white cow with horns, woolly white sheep with a dark face), `RESOURCE_BADGE_RADIUS` 13 (about 26 map units at scale 1). Coloured draws the art as is;
Parchment, Parchment (tinted) and Monochrome map it like every other symbol. A resource's hit area is its
badge circle.

- **Storage**: resources are `project.symbols` entries (`{kind, x, y, scale}` plus the usual optional
  rotation, mirror, shade and notes), so selection, moving, deleting, notes, Undo, Places and every
  export reuse the symbol machinery. The layer of an item is derived from its kind
  (`symbolItemLayer` in `resources.ts`). No file format change besides accepting the kinds and the layer
  id; older editors reject files that use either. Maps without resources save, draw and export
  byte-identically.
- **Layer**: `resources` (label **Resources**) is a map layer (`MAP_LAYERS`) and a movable item layer
  (`ITEM_LAYERS`), directly above Symbols by default, with its own eye, padlock and move buttons. It is
  drawn in its own step (`itemDrawSteps`, the canvas `resources` group and `drawMapLayers` for PNG, JPEG,
  tiles and SVG; detail maps copy the resources with the other symbols); the Symbols step no longer draws
  resource kinds (`layerSymbols`). Legacy orders stay valid: an order without Resources (three or four
  ids) gets Resources directly above Symbols, and `compactLayerOrder` writes Resources only once it no
  longer sits there, so older orders save unchanged. The compass is placed under the topmost layer other
  than Resources and Resources is drawn directly above its lower neighbour, so a map without resources
  keeps every other step in place. Files written by version 1 or 2 may not name `resources` in a layer
  list or order, like `regions`.
- **Resource tool** (`resource`, group **Resources** after Symbols in the Tools strip): the Properties panel
  shows the **Resources** radiogroup (fifteen swatches with icon and name, arrow keys move) and **Size**
  (0.25–4, step 0.05, like Symbol scale) through `ResourceProperties`; a click places one resource
  (`placeResource`, one `symbol-add` undo step). Placement is blocked while the Resources layer is hidden or
  locked (status notes *Resources layer hidden* / *locked*). Select symbol and Erase symbol hit-test only
  items of shown (and unlocked) layers (`symbolIndexAt`), the layer drawn in front first; hiding or locking
  Resources or Symbols ends a symbol drag and clears the symbol selection.
- **Legend**: the legend's **New entry symbol** list has a **Resources** group and legend files accept
  resource kinds; a resource's legend icon fills most of its row box.
- **Generate** (Extras → **Resources**, `resources?: 'none' | 'few' | 'some' | 'many'`, dialog default
  Some): `placeResources` in `generated-resources.ts`, own seed salt 95, after every other output. Cells
  at least 5 cells from the frame are judged by the badge's footprint (the 7 × 7 cells around the cell,
  box sums over summed-area tables) and by the generated symbols already placed (counts per cell of
  mountain-type symbols — mountain, mountain-range, mountain-trio, snowy-peak, blended-peak/-range,
  shaded-peak, sketched-peak/-range/-ridge — and of hill/foothills within a radius, judged with 2 units of
  slack so each rule holds at the badge). *Mountain area*: 2+ mountain symbols within 56 units or ≥ 50%
  Rocks/Snow; *hill area*: a hill symbol within 48 or ≥ 50% Hills. Land kinds need a Land cell and
  < 30% water in the footprint. Gold: mountain area, no water, Swamp + Forest < 50% (weight 2). Diamond:
  mountain area and 3+ mountain symbols within 64, a snowy peak within 64 or Snow within 15 steps
  (weight 1). Iron: mountain or hill area. Stone: those or ≥ 50% Rocks/Hills. Coal: hill area, or no
  mountain symbol within 56 but one within 90; Snow < 50%. Wood: ≥ 70% Forest. Wheat: ≥ 70% Grass/None,
  Forest + Swamp ≤ 15%, not mountain area; cells with a river within 6 cells are listed 4 times. Cattle
  (weight 6): the wheat rule, river cells listed 4 times as well. Horses: ≥ 75% Grass/None, Forest ≤ 10%,
  no mountain symbol within 60. Sheep (weight 6): ≥ 70% Grass/None/Hills, no Swamp, not mountain area
  (hill area allowed). Pigs (weight 5): ≥ 50% Grass/None, Forest 15–50%, Swamp below the Forest share. Grapes: ≥ 70% Grass/None/Hills, no Swamp,
  Forest ≤ 15%, southern half, 12+ steps from Snow, not mountain area. Rice (water < 50%): ≥ 40% Swamp
  with < 30% water, or a Grass/None cell with ≥ 50% Grass/None and ≥ 15% water or river cells; 4+ steps
  from Snow and, with a cold north (`coldNorth` or the cold preset), not in the top third. Salt: ≥ 50% Sand
  with < 30% water, or ≥ 10% Sand with 15–50% water. Fish on Sea/Water 3–5 cells off Land. A kind with no
  suitable cell is not placed. Counts 4–7/8–14/15–24 for a
  1024 × 768 map with 40% land, scaled by the Land cell count (at least 1, at most 400); each placed kind
  halves its weight so maps get a mix. Spacing: 80 units between resources, 24 from other generated
  symbols, and half a settlement's or fortification's box plus 8 from those. The worker returns them as
  `resources` (checked: resource kinds only, inside the map; regular generated symbols may not be
  resources); the store appends them after the generated symbols within the symbol cap and the same undo
  step. A locked Resources layer blocks such a generation (*Map not generated: the Resources layer is
  locked.*); keep-off generations remove resources with the other symbols. Absent or `none` gives
  byte-identical output; presets and provenance record the key.
- **Resource placement** (Extras → **Resource placement** Whole map/Near settlements,
  `resourcePlacement?: 'map' | 'settlements'`, absent = `'map'` with byte-identical output; valid only
  with resources, `'map'` is dropped; the dialog sends it only for Near settlements with resources):
  `placeSettlementResources` (salt 95, stream 1) runs instead of `placeResources`. Settlements in site
  order (capital first) each get 1/1 (few, only the first *n* where *n* is the map's Few count), 1/2
  (some) or 2/3 (many) resources, the higher number for capital and large tiers, in the ring 40–150 units
  from the settlement centre on cells suiting the kind (same rules, spacing and clearances as above).
  Kinds are weighted picks among the kinds the ring offers, each kind once per settlement before any
  repeats. Without settlements (Classic, or World with settlements None) nothing is placed and the
  dialog hints *Needs the World generator with settlements*; the result check rejects such resources and
  the lock intent does not count them.

Implementation: `src/app/map/resources.ts`, `src/app/map/resource-art.ts`, `src/app/map/symbol-categories.ts`,
`src/app/map/symbols.ts`, `src/app/map/layers.ts`, `src/app/map/layer-order.ts`, `src/app/map/layer-locks.ts`,
`src/app/map/generated-resources.ts`, `src/app/map/landmass.ts`, `src/app/map/legend-layout.ts`,
`src/app/editor/tools.ts`, `src/app/editor/resource-properties/`, `src/app/editor/editor-store.ts`,
`src/app/editor/map-canvas/map-canvas.ts`, `src/app/editor/png-export.ts`, `src/app/editor/generation-result.ts`,
`src/app/editor/generate-dialog/`.

## Cliff paths

The **Path kind** select adds **Cliff** (`kind: 'cliff'`), drawn with Draw path (click points or
Freehand). New cliffs default to width 14 (the nominal face depth): switching kind while Path width still
equals the previous kind's default (4, or 14 for cliffs) moves it to the new kind's default. Cliffs
have no Line style; their Properties show a **Drop side** radio group (**Right** default, **Left**)
that sets the optional `cliffSide: 'left'` field. Changing it on a selected cliff is one `path-edit`
undo step. River continuation never applies to cliffs.

`cliff-render.ts` (pure, shared by canvas, PNG/JPEG, tiles and SVG through `drawPath(s)`; all variation
seeded from the first point and point count, no runtime randomness) resamples the path and builds: an
irregular top edge (smooth wobble up to ±0.2 × width plus occasional notches/steps up to ±0.12 × width),
stroked in theme ink at clamp(width × 0.2, 1.2, 3.2); a drop face on the drop side (right of the drawing
direction, mirrored for `cliffSide: 'left'`) whose depth varies 0.6–1.3 × width by smooth noise with
features about 3–6 widths long, shaded by three stacked fills (full depth, 0.6 and 0.28 of the depth) so
it is darkest at the edge; crag ticks at irregular 0.5–1.3 × width spacing, 0.4–1.0 × the local depth long
at varied angles, with a longer crag reaching near the foot every 3–5 teeth and occasional thin extra
ticks; and a broken foot line of dashes 0.5–2.5 × width long in the face colour. Face colours: Coloured
`#8a6f52`, Parchment `#6f5537`, Parchment (tinted) `#64584c` (muted), Monochrome `#6e6e6e`; a custom path
colour replaces the face colour (grey in Monochrome). `hitTestPath` hits the band from 0.35 × width
behind the centreline to 1.65 × width onto the drop side, plus 6 screen pixels.

Project files accept `kind: 'cliff'` from version 2 and `cliffSide: 'left'` only on cliffs; any other
`cliffSide` value, `cliffSide` on another kind, or `lineStyle` on a cliff rejects the file. Save writes
`cliffSide` after `color` only for left-facing cliffs, so existing files save byte-identically. Version
numbers are unchanged, so an older editor without cliff support rejects a file containing cliffs (unknown
path kind or `cliffSide` key).

## Path style options (P3 W3)

Draw path and Select path Properties add native **Line style** and **Colour** selects, without
buttons or checkboxes. Roads default to Solid and sea routes to Dashed (3 widths on, 2 off).
Both offer Solid, Dashed, Dotted, Slashes (standalone diagonal marks) and Double (parallel strokes).
The existing Path width scales thickness, spacing and the overall cross-path span. Rivers expose
only width and colour, preserving the W2 taper, mouth and theme-ink banks.

Colour offers Theme colour (inherited) and Custom, which reveals a labelled native colour picker.
Revealing alone is not an edit; changes commit on change, not input. Theme colour clears the
override; an exact palette RGB also clears it in the three legacy themes, but stays explicitly
custom in Parchment (tinted). Monochrome uses the T2 greyscale conversion at paint time without
changing saved RGB. Selecting a path loads its values without history; edits are independently
undoable, preserve fractional widths and obey the Paths lock. Erase path is unchanged.
Click drafts use current preferences; freehand strokes capture them at press.

`paths.ts` defines optional `lineStyle` and six-digit `color` overrides, shared by history and detail
fragments. `path-render.ts` and `path-geometry.ts` share map-coordinate geometry for canvas, PNG,
PNG tiles and vector SVG; patterns do not restart at tile seams. Save omits kind-default styles
and exact current-theme RGB matches without mutating live paths. Open validates indexed fields,
rejects river line styles, and normalizes redundant defaults. Version 1-4 inputs need no migration;
ordinary smooth output stays v3 and linear/detail output v4. Files containing W3 override keys
require a W3-capable reader despite the unchanged version numbers.

Run `npm start` and open http://localhost:4800. The editor uses a dark layout with flat catalog colours:

- **Page heading** (Fantasy Map Generator) as a slim row at the very top.
- **Menu bar** (dark, across the top): **New**, **Open**, **Save**, **Export PNG**, **Export…** (X1), **Generate…**, **Theme**, **Map details…** (M1), **Undo**, **Redo**,
  then **Zoom out**, **Zoom in**, **Reset view**, the zoom percentage (for example `100%`),
  **Touchpad navigation** and **Zoom speed**. The bar wraps as needed at desktop widths.
  File and navigation-storage errors appear in a dismissible banner below the menu bar.
- **Layers list** (top of the left column, above the Tools strip, L1): **Labels**, **Crests**, **Resources**, **Symbols**, **Paths**, **Regions**,
  **Land** and **Water**, each on one compact row with an eye button that hides or shows the layer and,
  at the row end, a padlock button that locks or unlocks it (L2). The Labels, Crests, Resources, Symbols, Paths and Regions rows
  also hold **Move <Layer> up** / **Move <Layer> down** buttons between the name and the padlock (L3);
  their order is the drawing order.
- **Tools strip** (left column, under the Layers list; it scrolls when the window is short): the **View** group (Pan), the **Terrain** group (Land, Water, Sea),
  the **Biomes** group (the biome brushes, then **Wilds**), the **Symbols** group (Place symbol, Select symbol,
  Erase symbol), the **Resources** group (Resource, Crest), the **Paths** group (Draw path, Select path, Erase path), **Regions** (Draw region, Select region) and the **Labels** group
  (Add label, Select label, Erase label).
- **Map canvas** in the dark centre, between the Tools strip and the Properties panel.
- **Properties panel** (right column): **Paint mode**, **Brush size** and **Brush shape** while a terrain or biome brush is active
  (Wilds show the **Wilds** fieldset, Mode and Style, with Brush size and shape but no Paint mode);
  **Symbol scale** (slider and number box), the category-first **Symbol palette** (with its **Custom** category of imported
  icons), **Import icons…** and, while the map has imported icons, **Remove icon** while Place symbol is active;
  **Path kind** and **Path width** while any path tool is active; the **label controls** (Label text,
  Size, Font, Bold, Italic, Colour swatches, Background, Letter spacing, Curve and a status line) while any label tool is
  active; **Kind**, **Colour** and **Border style** for a selected region; **Place notes** (M1/M2) when Select symbol, Select label or Select region has an item selected;
  nothing for Pan or Erase symbol. In **Parchment** and **Monochrome** the panel also
  ends, under every tool, with a collapsed **Textures** section (A2) for importing a Land and a Sea and water texture.
- **Status bar** across the bottom.
- **New map dialog** (Z1): a modal size picker opened with **New** in the toolbar or native File menu.
- **Generate map dialog** (S5b, Z1): a small modal window over the whole editor, opened with **Generate…**
  in the menu bar and rendered only while it is open.
- **Export map dialog** (X1): a small modal window over the whole editor, opened with **Export…** in the
  menu bar and rendered only while it is open (a lazy chunk). Only one modal dialog is open at a time.
  X2 adds **Layout** (Single image or Tiles), **Tile size**, an **8x** scale in Tiles and **Cancel** during a
  tiled export. X3 adds **SVG** as a third **Format**.
- **Map details dialog** (M1): **Title** and multi-line **Description**, opened with **Map details…**,
  plus a read-only generation seed line for generated maps;
  loaded lazily, with editor input blocked until it closes.

## World generation (G2 GN1/GN2/GN2b/GN3/GN3b/GN3c/GN4)

Generate opens with **World** selected in the native **Generator** select; **Classic** retains the
previous algorithm and seed output. Style remains the initially focused control. Both generators
keep the four landmass styles, Mountain style, dimensions, Land amount, Seed, New seed, Decorations
and Keep existing, with the existing locks, confirmation, capacity, undo and replacement rules.

World adds native **Mountains** (None/Few/Normal/Many, default Normal), **Mountain passes**
(None/Some/Many, default Some) and **Coastline** (Smooth/Normal/Rugged, default Normal).
Classic hides these controls and sends no World-only fields. Choices are session preferences,
remembered across reopening, New and Open without history. Submission snapshots all applicable
choices; confirmation and generation disable the controls.

### Generation presets and provenance

Every applied generation (dialog same-size or resized, and `generateMap`) stores
`settings.generation = { generatorVersion, options }` in the project: `MAP_GENERATOR_VERSION`
(`src/app/map/generation-provenance.ts`, bump it whenever the same seed and options would produce
different terrain) and the options exactly as validated, seed included. It is part of the
generation's undo step, survives later edits, is written after the other settings keys, accepted
in file versions 2 and later and validated with `validateGenerationOptions` (bad values reject the
file). A result identical to the current map is still a no-op. Detail maps do not inherit it.
**Map details** shows "Generated with seed S (generator vN)". The Generate dialog's **Presets** row
(select, **Apply**, **Save as…** with an inline 1–40 character name, **Delete**) keeps up to 20 named
option sets, seed included, in `localStorage` key `fmg.generation.presets`
(`src/app/editor/generation-presets.ts`), never in map files; invalid stored entries are skipped.
**Use this map's settings** appears for maps with provenance. Applying a preset or provenance sets
every remembered control and the Seed field, never the size, and notes a different generator version.

World classifies the coastline independently using seeded style layouts, coastal noise and the
existing nearest non-Sea target and ring-connectivity classifier. Land amount counts Land plus
enclosed Water; closing a bay can cause a discrete jump in the closest attainable share.
Coastal noise amplitude and frequency increase with Coastline; Soft coast is unchanged.
Relief uses independently seeded Land anchors, directions and lengths, winding tapered ridge crests,
independently varying ridge widths, and domain-warped multi-octave hills.
Ridge bends use independent seeded noise at multiple scales, without a fixed alternating bend period.
Climate fields and four-connected biome growth also use seeded domain warping at scales tied to the shorter map side.
This shapes the final inland biome raster, including relief-derived boundaries, at small and
maximum map sizes; it is not a rendering mask. Ridge-top Snow and Rocks follow the displaced
high ground rather than straight constant-width corridors. Few/Normal/Many request two/four/eight ridges, with longer ranges
above Few. Rocks and Hills retain their original ranked relief reservations. Default Temperate
without Cold north restricts Snow to ridge-eligible heights; Mountains None then has no Snow or
Rocks. Mountains None retains Hills and its decoration policy, including occasional
Mountain artwork. Some/Many request one/three low crossings per ridge, skipping intersections and
places without raised Land flanks; None cuts none. Passes never change terrain or create paths.
All existing G1/S4/S7 decoration mappings, spacing and limits apply.

**Rivers** offers None/Few/Some/Many, default Some, only in World. Some is omitted from
normalized requests; None emits no new rivers. With Settlements also None, no settlement roads
or names are generated. The same request retains its terrain output, but regenerating an old World
seed can produce different biomes and dependent decorations, rivers, settlements, roads and names.
Opening an existing project preserves its saved rasters and objects without regeneration or migration.
Classic output is unchanged.
Seeded headwaters prefer high, wet or cold hills and ridges; these are preferences, not
requirements. Few targets 2-4 main systems, Some 4-8 and Many 8-14 per map, independent
of map dimensions and climate, including Arid. A main system ends at its own Sea or lake
Water mouth; direct and nested tributaries do not increase that count. A bounded,
eight-neighbour priority flood routes downhill through passes, flats and depressions to Sea or
existing Water lakes without modifying terrain or creating lakes. Tributaries join exact vertices
on downstream-first paths; shared downstream reaches are stored once. Diagonal moves account for
their longer distance and require both Land flanks; water outlets remain face-adjacent. Small
seeded routing variation never changes downhill eligibility. Rounded routes carry seeded
alternating meanders, growing downstream and damped in mountains. Shaping can use connected
Land outside the original cell corridor, but every saved segment remains dry until its
assigned mouth. Each reach must be at least 8% of the actual shorter map side.
Longer reaches require length at least 1.15 times their endpoint distance, bends in both
directions, and no accumulated near-straight run (turns below 5 degrees) longer than 4%
of the shorter side. Invalid shapes are omitted, not replaced with straight stubs.
Sources, junctions, the final dry mouth centre and wet outlets remain exact. Tributaries split
an existing receiver segment without reshaping it. Crossings and overlaps are rejected except
at declared confluences. Distinct final centrelines, including segment interiors, stay at least
**3% of the shorter side or six cells (24 map units), whichever is greater** apart.
The only clearance exception is where both courses are within twice that distance, measured
along each course from their shared declared junction. Each system has at most three
tributaries, or four when its main centreline is at least half the shorter side.
Limited terrain can yield fewer systems; courses exceeding the safe point budget are omitted intact.
Widths grow with physical route length and contributing headwaters, capped at 32. Ordinary editable linear
river paths have 2-500 points and use the existing taper, confluence and estuary rendering in
canvas, PNG and SVG. Save/Open use the existing path format, with no migration.

Cells crossed by the finalized river segments make edge-adjacent Land effectively wetter, favouring Forest/Swamp over
inland Desert where climate shares permit; reserved beaches, Rocks, Hills, Snow rules and
exclusions remain unchanged. Newly generated decoration centres, including deferred Sand
decorations, avoid river cells. Decorations and Mountain style do not change the network.
Retained paths and symbols do not influence routing or climate.
Regenerating an old seed can change rivers, nearby biomes and generated decorations; existing saved
maps need no migration or regeneration. Manually drawn or retained paths are not rerouted.

Same-size Keep existing preserves path order, then appends generated rivers; Keep off replaces
paths. Resizing installs only generated paths in a fresh project. Same-size generation is one
undo step, including a path-only change, and refreshes Paths on Generate/Undo/Redo. Paths locks
block requested rivers or roads before dispatch and again at application; disabling both retains
the existing removal-lock rules. Rivers count as placed content for replacement confirmation.
The 2000-path project limit never removes retained paths: a deterministic downstream-connected
prefix fills remaining capacity, and the dialog reports omitted rivers even when none fit.
Capacity clipping does not recompute the already generated biomes or decoration placement.

### Generated settlements, roads and names (GN4/GN4b)

World adds four labelled native controls: **Settlements** None/Few/Some/Many (default Some),
**Settlement style** Illustrated/Markers/3D (default Illustrated), **Roads** None/Main/All
(default Main), and **Name settlements** (checked by default). Classic hides them and generates
none of these additions. Defaults are omitted from requests. Choices are remembered across
reopening, New, Open and Classic round trips without editing the project or adding history;
confirmation captures them and disables controls until confirmation or generation ends.

Seeded targets are Few **3-6**, Some **6-12**, Many **12-20** per map, independent of map size.
Small, fragmented or unsuitable land can yield fewer, including zero; this is a successful result.
None suppresses all new settlements, roads and names. Sites use actual Land cell centres,
including clipped edge cells, with minimum Euclidean spacing **max(32, 0.055 x shorter map side)**.
Rocks, Snow, Swamp and river-centreline cells are excluded. Hills require maximum cardinal
Land-neighbour elevation difference at most **6000**. Inland Sand requires wetness at least
**700** and inland Water or a generated river cell within **8 map units**; oasis eligibility is
independent of Decorations and the decorative oasis quota. Sand within **12 units** of Sea is
eligible coastal ground. Water access within **12 units**, confluences, mouths and sheltered
coasts improve scores; shelter uses two 45-degree Land flank probes at **24 units**.
The capital additionally favours the Land centroid or a mouth-ending river at least **4 units** wide.
Placement reconsideration scans viable cells when spatial-bucket winners do not fill the target.
Centres keep **4% of the shorter side** from each map edge, or **6%** for the capital.
Selection balances the four quadrants of the Land bounding box: suitable alternatives prevent
one region taking more than half the target (rounded up). Unsuitable regions are not forced
to accept settlements.

Exactly one admitted settlement is the visibly largest capital, inserted first. Illustrated
uses Cathedral city/Castle town for capital and large settlements, Market town/Walled town/Town
for medium, and Village/Hamlet/Manor for small; coastal noncapital sites use Harbour town/Port.
Markers uses Star circle for capital, Ringed dot for large, Big dot for medium and Dot for small.
3D draws the Illustrated choice as its 3D size class (`ISO_SETTLEMENT_OF` in `world-settlements.ts`):
Hamlet/Camp → 3D hamlet, Village → 3D village, Town/Market town/Walled town/Manor → 3D town,
City/Cathedral city/Castle town → 3D city, Castle/Bastion → 3D castle, Port/Harbour town → 3D port.
Tier scales are **1.6/1.3/1/0.75**. Changing style never changes sites, tiers, roads or names.
Only newly generated tree, mountain and hill decorations within **24 units** of settlements
are cleared. Surviving decorations retain their kinds, coordinates, scales and order.

Main connects the capital to every reachable large or medium new settlement with
ordinary Solid Road paths. All retains these and adds Dashed tracks from small settlements
to their nearest neighbour. If that neighbour is unreachable, choose the nearest reachable
settlement only within **twice** the original nearest straight-line distance, inclusive;
ties follow settlement order and unordered links are deduplicated. Disconnected links are omitted,
never drawn over water or left as partial stubs. Roads work with Rivers None.
Eight-neighbour land routing favours plains and gentle slopes, GN1 passes and narrower parts
of the final river footprint. Diagonal costs include both flank cells. Rounded, compacted
centrelines preserve endpoints and undergo strict Land supercover checks, including water corners.
Main width is **3 units**, track width **2**. Long courses split into consecutive ordinary
paths of at most **500 points**, with exact shared endpoints; a link is admitted in full or omitted.
Seeded low-amplitude bends shape the routed course. Nearby connections can share a single
trunk and exact junction rather than duplicate parallel strokes; tracks may reuse solid roads
without changing them. Complete links, not individual spans, determine capacity admission.
Generated collinear shared interiors are merged before capacity admission, including reversed
and differently subdivided trunks and legacy generation results. Crossings and distinct parallel
roads remain separate; Open and Keep never normalize existing saved roads.
The shaping search targets near-straight runs of at most **5% of the shorter side**, and
length at least **1.05 times** endpoint distance for links longer than **10%** of that side.
Narrow terrain can retain a complete legal connection with a local shape exception after
alternate corridors are checked; roads never cross non-Land to meet a visual target.

Names use independent seeded syllables in ordinary nearby straight labels. Disabling names
does not change symbols or roads. Same-size Keep retains all existing items in order, including
old capitals and decorations within new clearings; new items append. Replace removes old items
under the existing confirmation rules. A changed generation is one undo step for rasters,
symbols, roads and labels, with redraws on Generate/Undo/Redo. Resize installs a fresh project
with generated items and no source history; failure, invalid data or stale completion preserves
the source. Symbols locks block settlements even without Decorations; Paths locks block roads
even without Rivers; Labels locks block naming. Locks are checked before dispatch and again
before same-size application; inactive additions do not trigger locks on their own.
New names use measured Canvas and SVG ink bounds, including the halo, to fit the map and
avoid other new names and settlement artwork. Alternate nearby anchors and suitable sites
are tried before reducing the count, possibly to zero.
After reduction, sites are reselected with the reduced quadrant cap and retiered before fitting
their measured names again. Unlabelable or ineligible alternatives are not forced into the layout.
This layout also runs with naming off, so that toggle changes labels only.
Kept labels and decorations are not reflowed.

Retained items are never evicted at capacity: **10000 symbols**, **2000 paths**, **2000 labels**.
The capital and other settlements precede decorations; a downstream-connected river prefix
uses path room first, then complete main links, then tracks. A clipped settlement gets neither
its label nor any dependent road. Full path or label layers do not remove settlements.
The generation status reports omissions. Save/Open use ordinary existing symbols, paths and
labels with no per-item generator metadata or migration. Canvas, PNG and SVG use the existing shared
renderers, depth ordering, road styles and label placement.

World also offers **Climate preset**: Temperate (default), Arid, Lush, Cold, Swampy and Custom.
The target percentages, in Plains (Grass)/Forest/Sand (inland Desert)/Swamp/Snow order, are
55/31/7/3/4, 29/12/53/5/1, 24/61/5/8/2, 26/19/6/4/45 and 32/28/7/30/3.
Custom starts from Temperate and exposes five native integer sliders, 0–100 in steps of 1,
with their current values displayed. Raw Custom values persist when another preset is selected
but do not affect that preset.

**Desert areas** and **Swamp areas** independently select None/Few/Some/Many (default Some),
requesting zero/one/three/six separate four-neighbour patches. None takes precedence over a
positive share; a zero share never forces a patch. Coastal beach Sand is protected and is not
counted as inland Desert. The share denominator excludes beaches and Rocks/Hills reservations.
Remaining weights are normalized, quotas rounded down, and remaining cells assigned by descending
fractional remainder, ties in the published biome order. If all allowed weights are zero, the
allowed Temperate mix is used. Targets are approximate: on sufficiently connected feasible ground
each share is within five percentage points; limited or fragmented ground may support fewer
patches or smaller shares. Each patch starts with four connected cells. Unplaceable quota is
reused by the same biome where possible, otherwise left as Plains rather than scattered speckle.

**Cold north** defaults on for Cold and off for other presets; selecting a preset resets it,
then the owner can override it independently. Temperature decreases with height and, when
enabled, toward the top of the map. Cold and other non-Temperate climates can form broad snowfields
below ridge height; Temperate can do so with Cold north enabled. Desert favours warm, dry interiors
and the lee of west-to-east ridges. Swamp favours low wet ground near water, and Forest favours
generated wetness and inland Water proximity. Retained user rivers do not affect generation.
Climate patches use seeded smooth noise and bounded four-neighbour growth; climate never changes
terrain, relief, protected cells, water biome codes or decoration policy. All climate choices are
session-only preferences, survive reopening/New/Open and Classic round trips, and add no history
entry or saved field. Confirmation captures an independent copy of active Custom values.

`generateLandmass` without a generator remains Classic; explicit Classic normalizes to the same
legacy options. Explicit World resolves omitted relief and climate controls, without adding
omitted climate fields to the normalized request. Direct, editor and worker
boundaries share strict own-field validation: invalid enums, unknown keys and World-only fields
without an own World selection fail with a reason. Inherited optional fields cannot override
defaults. Relief, drainage and river generation stay in the generation worker chunk. Results
optionally carry rivers; malformed present path data fails before any editor mutation. The project format
is unchanged; canvas, PNG and SVG consume the same final rasters and items, including
partial-edge cells and existing coastline caps. No migration is required.

The maximum-size budget is **10 seconds per 8192 x 8192 World run** from Generate/final confirmation
to visible applied status; the **30-second worker timeout** is unchanged.
GN2b candidate measurements on 2026-11-30, Apple M4 Pro, Node 20.19.4 and HeadlessChrome 158
under `ng serve` at `127.0.0.1:4802`, seed 541923, 8192 x 8192, Decorations on:
World defaults took **3.402 s fresh / 3.573 s repeat**; Pangaea, 70% Land, Many mountains,
passes, rivers and settlements, and All roads took **6.946 s fresh / 6.809 s repeat**.
Times run from dispatch/final confirmation to new applied success and two painted frames.
The candidate production build reports **683.63 kB Initial total** and a **96.85 kB lazy generation
worker**; the unchanged 600 kB warning budget is exceeded. The seed-42 maximum-size geometry
fixture has 173662 biome-border cells, above the unchanged 131072 smoothing cap, so it uses the
existing raster fallback. Aligned canvas, PNG and rasterized SVG coverage was checked separately
on the 1024-unit seed-20261116 ridge fixture. These are candidate observations, not guarantees
for other seeds, hardware or workloads.

On 2026-11-28, Apple M4 Pro
and HeadlessChrome 158.0.0.0 against `ng serve` (port 4801; configured port 4800 was occupied), seed 42,
Decorations on and Classic Mountain style measured **0.973 s fresh / 1.148 s repeat** at World defaults
(Continents, 40% Land, Normal/Some/Normal), and **1.877 s fresh / 1.999 s repeat** for Archipelago,
70% Land, Many mountains, Many passes and Rugged coastline. These historical GN1 measurements
do not establish GN2b performance. They include result
application and the visible success frame, not just core generation. Other hardware and load can vary.

GN2 candidate measurements on the same Apple M4 Pro and HeadlessChrome 158 under `ng serve`
(port 4803), 8192 x 8192, seed 42, Decorations on and Classic Mountain style:
defaults completed in **2.065 s fresh / 2.298 s repeat**; Pangaea, 70% Land, Many mountains
and passes, Rugged coast, Custom 18/18/23/20/21, Many Desert/Swamp areas and Cold north on
completed in **2.681 s fresh / 2.865 s repeat**. Each fresh profile began with a fresh worker;
repeat timings started at final confirmation and required a new Generating-to-applied transition
and rendered frame. Equivalent production builds measured 668.13 kB before GN2 and 670.90 kB
after (+2.77 kB); the existing 600 kB warning and budgets remain unchanged.

GN3 candidate measurements on Apple M4 Pro and HeadlessChrome 158 under `ng serve`
(port 4817), 8192 x 8192, seed 42, Decorations on and Classic Mountain style:
World defaults with Rivers Some completed in **2.142 s fresh / 2.425 s repeat**;
Archipelago, 70% Land, Many mountains/passes, Rugged coast and Rivers Many completed in
**3.448 s fresh / 3.625 s repeat**. Each measurement required a fresh Generating-to-applied
transition and two animation frames with painted canvas pixels. The unchanged worker timeout
remains 30 seconds. The production initial bundle is 673.05 kB and retains the 600 kB warning;
an equivalent pinned-baseline comparison was blocked by execution permissions.

GN3b candidate measurements on Apple M4 Pro and HeadlessChrome 158 under `ng serve`
(port 4897), 8192 x 8192, seed 42, Decorations on and Classic Mountain style:
World defaults with Rivers Some completed in **2.431 s fresh / 2.615 s repeat**;
Archipelago, 70% Land, Many mountains/passes, Rugged coast and Rivers Many completed in
**3.681 s fresh / 3.764 s repeat**. Fresh runs began on a new page; repeat timings started
at final confirmation, required the previous applied status to clear, and ended after a
new visible applied status and two animation frames. These GN3b measurements are separate
from the historical GN1/GN2/GN3 figures. The candidate production build reports an
**Initial total of 673.05 kB**, with the unchanged 600 kB warning and 1 MB error budgets.
Generation-only geometry remains in the lazy worker; the 30-second timeout is unchanged.

## Label backgrounds (P3 K1)

The keyboard-accessible native **Background** select replaces the Halo checkbox, in the order None,
Halo, Ribbon, Scroll, Plaque. Halo remains the placement default. Selection reads the effective choice
without editing; a real change is one undoable edit, and repeating the effective choice is a no-op.
Locked labels cannot be restyled. Ribbon has a lightly arched panel and folded forked tails, Scroll
has rolled ends, and Plaque has rounded corners and two ink borders. Text stays straight without a
halo on banners. The theme supplies parchment fill and ink, or grey paints in Monochrome; text and
legacy halo colours are unchanged.

Banners require an exactly zero stored curve. Curved labels retain all five visible options with
the banners disabled and an accessible reason. Applying either sign of nonzero Curve clears a banner
and falls back through its retained halo; straightening does not restore it. One Undo/Redo restores
both parts of an existing-label edit while retaining historical deselection. In Add label mode the
transition changes placement style only.

`label-geometry.ts` shares a measured panel and full outer envelope between bounds, hit testing,
selection and `label-banner-render.ts`. System-font banners and pending bundled faces use current
Canvas run measurements, including overhang and spacing; bundled readiness refits drawing and
interaction bounds automatically. Legacy None/Halo geometry stays unchanged. Ends outside the text
can select or erase the topmost label, with the existing screen-space tolerance and layer restrictions.
The shared renderer supplies identical map-space art to canvas, PNG/JPEG, tiles and SVG; tile clipping
does not add borders, SVG art remains vector, and exports omit hidden labels and selection outlines.

`PlacedLabel` retains required `halo` and adds optional `background`: `none`, `halo`, `ribbon`,
`scroll`, `plaque`. An explicit choice takes precedence; absent means Halo for true, None for false.
None/Halo edits set the boolean and clear the override; banners preserve it as fallback. The canonical
copier retains overrides only when different from that fallback, including through history and detail
maps. Open validates the ID and rejects nonzero-curve banners through the indexed label error path
without replacing the project. File versions are unchanged; old files retain their appearance.
Saved overrides require a K1-capable reader because older editors reject unknown label fields.

## Fantasy label fonts (P3 N1)

The labelled native Font select keeps Serif and Sans-serif first, with their original stacks and
default, then adds Uncial Antiqua, MedievalSharp, IM FELL DW Pica, Cinzel Decorative, Pirata One and
Almendra. Options preview their family where the platform supports native option styling; names stay
readable and keyboard-selectable elsewhere. Choosing a font edits the selected unlocked label as one
undo step or sets the next label's font. Undo and Redo retain their existing selection behavior.

The nine SIL OFL TTF faces and licenses live in `public/fonts/`, outside the initial JavaScript and
CSS payloads. The lazy `editor/label-font-loader.ts` fetches and decodes fixed local assets under the
app base, registering app-scoped families through FontFace. No external font provider or system font
installation is needed: the local development server supplies browser assets, and Electron ships
the same assets for offline use. This does not add offline app-shell caching or replace a local server.

Cinzel Decorative and Almendra have real bold faces; Almendra also has a real italic face. Other
styles are synthesized. Bold+italic uses Almendra italic with synthetic bold, Cinzel Decorative bold
with synthetic italic, or regular with both synthesized for the other four families.

Visible labels redraw automatically when their needed face is ready. Ready Canvas measurements drive
fantasy-label straight bounds, curved advances, selection and halo; legacy system-font geometry stays
unchanged. PNG, JPEG and tiles wait for the captured export-start map's visible faces. Required font
failures report errors rather than downloading fallback lettering; hidden labels need no font loads.

SVG embeds each distinct matched visible bundled face once as base64 `@font-face` data, with measured
Canvas baseline offsets. This is a narrow font-only exception to the no-style SVG description below:
CSS comes only from the fixed catalog and shipped font bytes, never project text, URLs or filenames.
Existing image/reference restrictions remain unchanged. Font CSS and bytes count toward the existing
16 MiB SVG limit. Standalone rendering needs a viewer that supports embedded SVG fonts; viewers that
ignore them can fall back. Normal Canvas/SVG rasterization differences remain.

The stable IDs are `uncial-antiqua`, `medieval-sharp`, `im-fell-dw-pica`, `cinzel-decorative`,
`pirata-one` and `almendra`. Save/Open use existing label fields, style flags and file versions, with
no migration. Open validates IDs through the existing allowlist. Older editors can reject files saved
with these new IDs; projects using only the original IDs retain their previous compatibility.

## Bucket fill (P3 F1)

Select a Terrain or Biome material and use the labelled native **Paint mode** selector in Properties:
**Brush** (the fresh-editor default) or **Bucket fill**. The Tools strip and selected material do not
change. Bucket status names the material; size and shape stay visible but disabled with their values
retained, and the footprint preview is hidden. Brush restores ordinary click-and-drag painting.
Mode is session-only, survives tool switches, New, Open and Generate, and changes no document state,
history or file fields.

A primary map press fills exactly one four-connected region of raw cells, including partial edge
cells under pan and zoom. Terrain fill matches the seed's original terrain, ignoring biome variation;
Sea and Water are distinct. New Land gets Grass/Plains, Water and Sea clear the biome, and selecting
Land on existing Land preserves its biome. Biome fill matches connected Land with the seed's original
biome, including None, without crossing other biomes or water. Diagonal and row-wrap contacts never
connect. An enclosed Sea region can therefore be turned into Land without changing the exterior.

Both current and resulting terrain areas must be unlocked: Sea and Water belong to Water; biome
edits belong to Land. Visibility is not a lock. Matching, locked, invalid or non-Land biome clicks
publish nothing and preserve revision, dirty state, Undo and Redo. Successful fill publishes one final
raster rectangle and creates one reversible history entry. Preparation failures use the editor error
banner without committing partial bytes. Space and middle-button panning remain available.

`src/app/map/bucket-fill.ts` prepares an iterative, read-only typed-array patch.
`editor-store.ts` commits it synchronously through the existing history; `toolbar/toolbar.html` and
`map-canvas/map-canvas.ts` provide mode controls and press routing. Canvas and exports consume the
same committed raster. Existing Soft coast, biome-border, once-per-frame coastline scheduling and
the separate coastal-cell raster-only fallback remain unchanged. No file migration is needed.

## Per-biome looks (P3 T2/T3)

Each Biome brush has rounded **Built-in 1**, **Built-in 2**, **Built-in 3**, **Manual colour** (brush icon), and **+** PNG-import
swatches in Properties. Native radios show one selected check and support keyboard navigation.
Manual colour starts from the current theme's flat biome colour; commit the colour picker to update
all existing and future areas of that biome, even with Biome textures off. Imported PNGs repeat at
one image pixel per map unit with their original alpha when Biome textures is on. Off uses the
normal theme flat for PNG and Built-in. Land, Water, Sea and non-Biome tools have no look picker or
Randomise texture control; terrain brushes keep their ordinary painting controls and behavior.
Built-in 1 is the unchanged T1 texture and the default in every theme.
The other two choices use distinct procedural motifs for all eight land classes, without image assets.

**Randomise texture**, off by default, reduces short repeating patterns for built-in and imported PNG
looks using deterministic, map-anchored, staggered copies at native pixel spacing. Copies keep their
orientation and blend internal and outer repeat transitions only in narrow joins, without stretching,
shearing or downsampling their detail. Short axes keep row phases continuous where two joins would
leave too little native detail.
The result still repeats, preserves PNG transparency and theme conversion, and is shared by canvas,
PNG, joined tiles and SVG. It is unavailable for Manual colour. Texture generators remain lazy.
Variant and randomisation can be set with
Biome textures off; switching modes, replacing or removing PNGs, and toggling textures retain both.

**Shade** (Built-in looks of paintable biomes only) keeps the biome's hue and changes only its
lightness (snow at −50 % becomes grey-white): a slider from −50 % (Darker) to +50 % (Lighter) in
5 % steps with the value shown and a **Reset** button; it commits on release as one Undo step. Each
channel mixes toward 255 by the shade (`c + (255 − c)·shade`) or toward 0 (`c·(1 + shade)`). It
applies to the flat raster colour, the built-in texture tiles (all variants, randomised too),
coastline fringe fills, biome borders, every export and detail maps; Monochrome shades its grey.
An imported global Land texture covers built-in biomes, shaded or not, unless the biome's override
land texture is set. Manual colour and PNG looks ignore but retain it; switching a shaded look to
Manual colour seeds the shaded colour.

Biome look record keys (`settings.biomeLooks.<code>`): `mode`, `color`, `png`, `builtInVariant`,
`randomiseTexture`, `overrideLandTexture` and `shade`. `shade` is optional; when present it must be
a finite number from −0.5 to 0.5 with at most two decimals and not 0, and it is rejected on None
(code 0). Any other value rejects the file. Files without a shade are unchanged.

One PNG is retained per biome when switching away; importing replaces it, and Remove deletes it.
Removing the selected PNG selects the remembered built-in variant; removing an inactive PNG preserves the current choice.
PNG validation reuses A2's file types, signature, normalized filename, 256 KiB and decoded 1–1024
pixel dimensions. Failed or cancelled imports do not edit the document. Picker results belong to
the captured project and biome. Each committed choice, colour, import and removal is one Undo step.
New and successful Generate reset looks; same-size Generate restores them with Undo.

Explicit Manual and enabled PNG looks draw above drawable A2 Land in paper themes. An effective
built-in variant edit, switch to built-in, or built-in randomisation edit also gives that biome
precedence over global Land when Biome textures is on, including edits made with textures off.
Existing areas update without repainting and future paint matches. Returning to Built-in 1 with
randomisation off retains this explicit choice; reselecting a checked value creates no intent.
Undoing the first explicit edit restores global Land precedence; Redo reapplies the choice.
Unedited and legacy built-in preferences retain T1 precedence. PNG randomisation and automatic
PNG-removal fallback do not create built-in precedence. Monochrome greys looks without altering saved originals.
Canvas, PNG, tiles and self-contained SVG share the same clipped drawing and map-origin phase.
Exports own snapshots; preparation and pattern failures are reported rather than silently flattened.

Optional sparse `settings.biomeLooks` records save the mode, Manual colour only while selected,
any retained PNG, `builtInVariant` when not 1, `randomiseTexture` only when true, and optional
`overrideLandTexture: true` for explicitly chosen built-ins. The marker survives mode switches and
PNG removal, but only affects active built-ins with textures on. Marked default entries are retained.
Open validates the optional boolean marker and rejects it on None. Each other preference
is omitted independently; unmarked default-only entries and the empty setting are omitted. Open validates active
and inactive assets before replacing the project. Detail maps inherit independent records.
File versions and the 16 MiB ceiling are unchanged. Files containing this setting can require a
T2-aware reader; non-default T3 preferences require a T3-aware reader. Override-bearing saves require
a TX1-capable reader. Old files, including legacy Land+None cells and preferences, need no migration
and keep their appearance.
Variant and randomisation edits each support one-step Undo/Redo; reselecting a value adds no history.

## Biome textures (P3 T1)

The native **Biome textures** checkbox (`#biome-textures`) sits in the Properties panel while a
biome brush is active: a **Biome settings** fieldset, then a separator, then the **Biome look**
fieldset of the active biome. It is map-wide, works in every theme and is disabled while a
generation runs. It is off at startup, after New and after resized Generate; same-size Generate retains
it, and detail maps inherit it. A toggle marks the document dirty once without changing Undo, Redo,
selection or view. Files save only `settings.biomeTextures: true`; missing or false opens off, and
other types are rejected before replacing the document. Existing versions 1–4 need no migration,
and file-version selection is unchanged. Pre-T1 readers can reject enabled saves: disable before
saving to omit this key (other compatibility requirements still apply).

All land classes have deterministic procedural tiles: Grass speckle, Sand dunes and grains, Rocks
cracks and flecks, Forest canopy dabs, Snow soft blue-white shading in Coloured, Swamp mottling and
reeds, Hills contour hatching, and None faint grain over the theme's Land colour. Paper themes use
their established palettes; Monochrome stays grey. There are no bundled biome images or per-map
seeds. The generator and fallback classifier load on demand, with preparation shared per theme.
Patterns repeat from map coordinate (0,0), independently of pan, zoom, reopening and export tiles.
Drawable global Land takes priority over unedited built-ins in paper themes; explicit biome choices
use the per-biome precedence described above. Disabling textures restores the off-state appearance
without discarding those choices.

Drawing order is the existing raster, outside fringe and visibility corrections, then textured
inside fringe and smooth biome fills (current raster classes when smooth geometry is absent or
capped), clipped to visible land and exact map bounds. Existing paper grain or imported A2 surface,
inner shading, ripples, Soft coast and coast ink follow; item layers and frame keep their order.
Where a paper theme actually draws imported A2 land over drawable land rings, unedited biomes keep its
flat base and 0.4 opacity instead of built-in biome patterns. Explicitly chosen built-ins draw
selectively after that surface, like enabled biome PNGs. Stored but inapplicable A2 land does
not suppress built-ins, including coastless or coastal-capped maps; Coloured never activates A2.
Sea, inland Water, imported sea textures and frame-margin treatments are unchanged.

Canvas, PNG, joined tiles and self-contained SVG share coverage and tile sources. SVG embeds PNG
pattern tiles and compact nearest-neighbour cell masks for raster fallback. Failed required texture
preparation, drawing or embedding is an export error, not a successful flat export. Live failures
use the canvas message without changing the saved setting. Turning off restores the flat rendering.
Above the coastal-cell cap, enabled textures remain raster-aligned, without restoring disabled
coastline or paper effects. During deferred large-grid strokes, each rendered update clears obsolete
coverage only in the cells actually changed, exposing their current raster colour without replaying
whole-map textures. View redraws retain that cell mask; the scheduled stroke-end rebuild restores
settled texture coverage and smooth biome and inward-fringe assignments.
Elsewhere in this guide, "raster-only" describes the default textures-off cap fallback.

## Water textures

The Properties panel shows a **Sea texture** fieldset while the Sea brush is active and a **Lake
texture** fieldset while the Water brush is active (no other tool shows them). Each holds five radio
swatches in the Biome look style, labelled `Sea texture: Waves`, `Lake texture: None` and so on:
**None** and the four built-in procedural variants. Variant previews are the real tile for the
current theme (redrawn on a theme switch), falling back to the plain terrain colour without a
canvas; the fieldset is disabled while a generation runs. The variants are **Waves** (staggered rows of small scalloped crests), **Ripples** (fine,
slightly wavy horizontal lines), **Currents** (long gentle diagonal swirl strokes with soft mottling)
and **Stipple** (irregular dots, denser in a soft pattern). Sea and lakes are independent: None
removes only that area's texture, and an untextured lake keeps its flat colour even under a sea
texture. A change marks the document dirty without adding an Undo step.

Tiles are seamless, deterministic 96 x 96 images coloured from the theme's Sea or Water terrain
colour, with a darker and a lighter shade at low contrast so labels and symbols stay readable; every
theme is supported and a theme switch redraws them. They repeat from map coordinate (0,0). The sea
texture covers the water area clipped to the smoothed coastline (the same clip as an A2 sea texture);
the lake texture covers that area within every Water cell grown by one cell. They are drawn after the
coastline fringe fills and before paper grain, ripples, Soft coast and the coast ink, in the editor,
PNG/JPEG, tiles and SVG alike. An imported A2 sea texture (drawn in Parchment, Parchment (tinted) and Monochrome) takes their
place on all water, and hiding
the Water layer hides them.

Files save `settings.waterTextures: { sea?, water? }` with at least one key, and drop the key when
both are None; without it every output is unchanged. File versions 2 and later accept the key;
files with both keys open unchanged. An empty object, an unknown key or an unknown variant (for
example `settings.waterTextures.sea must be one of waves, ripples, currents, stipple`) rejects the file.

**Randomise texture.** Under the swatches of each fieldset, a **Randomise texture** checkbox
(`Randomise sea texture` / `Randomise lake texture`) switches that area to a non-repeating texture;
it is disabled while the area is None. Instead of the 96 x 96 tile, one tile as large as the map (at
most 2048 x 2048, larger maps repeat it) is built by `buildRandomisedWaterTile`
(`src/app/map/water-texture-randomisation.ts`): the variant's motifs get per-motif jitter, size,
arc span and strength (Waves), line phases warped by low-frequency noise and broken into faded
segments (Ripples), swirl strokes bent by large-scale noise and segmented (Currents), or a
non-repeating dot hash (Stipple), all modulated by a domain-warped low-frequency density field for
calmer and busier patches. Every term wraps at the tile size and motifs near an edge are drawn
wrapped onto the opposite edge, so the tile stays seamless and no motif is cut. The seed is a fixed
hash of the map width, height and terrain (no runtime RNG), so the editor, PNG/JPEG, tiles, SVG and
detail maps (seeded from their own size) all draw the same pixels. The built tile is cached (the
four most recent) like the plain tiles, so redraws do not rebuild it. Toggling is an Undo step
(`water-texture-randomise` history entry) and marks the document dirty. Files save
`settings.waterTextureRandomise: { sea?: true, water?: true }` only while some area is randomised (the
flag is kept while the area is None); without it every output is unchanged. `false` values are
dropped on Open; a non-boolean value (`settings.waterTextureRandomise.sea must be a boolean`) or an
unknown key rejects the file.

**Sea and Lake colours.** Above the swatches, the Sea brush panel has a **Sea colour** row
(`#sea-water-color`) and the Water brush panel a **Lake colour** row (`#water-water-color`), laid out
like the Coast colour rows: label, native colour input showing the effective colour (the custom one,
else the theme's Sea or Water terrain colour) and **Reset** (enabled only while a custom colour is
set). Colours commit on `change`. A custom colour is used as-is in every theme and replaces the
theme's Sea or Water colour everywhere that colour is used: the terrain raster, the coastline fringe
fills, the built-in water texture tiles (and their swatch previews) and the colour a river mouth
blends into. Only the Lake (Water) colour drives the default soft coast Water glow (still lightened
halfway to white from the effective Water colour unless a custom Water glow is set); the Sea colour
does not affect the glow. Land and biome colours, river colours and the paint brush
swatches of the tool palette are unchanged. A change marks the document dirty, is not an Undo step,
redraws the terrain and coastline and applies to every export (PNG/JPEG, tiles, SVG). Files save
`settings.waterColors: { sea?, water? }` (lowercase `#rrggbb`, at least one key) and drop the key when
both are reset; without it every output and the saved file are unchanged. File versions 2 and later
accept the key; an empty object, an unknown key or a value other than `#rrggbb` (for example
`settings.waterColors.sea must be a six-digit RGB colour`) rejects the file. Detail maps inherit the
colours, New resets them and Open loads them.

## Soft coast (P3 B2)

The native **Soft coast** checkbox (`#map-soft-coast`) sits in the **Coast** fieldset of the Properties
panel, shown while the Land, Water or Sea brush is active (not in the menu bar).
It works with the keyboard in Coloured, Parchment and Monochrome. It is off by default; changing it
redraws immediately and marks the document unsaved without adding an undo step or clearing redo.
Theme changes keep its state. New and resized Generate reset it; same-size Generate preserves it.
Open replaces its state, and detail maps inherit it, including their first worker-prebuilt view.

When enabled, the existing Land/non-Land coastline gains small deterministic variations, a thin
theme-ink outline, a short inland shadow and a lighter, fading shallow-water glow. This includes
islands, lake holes and painted-Water shores, but not Sea–Water or biome boundaries. The outline,
fills and texture clips follow the same edge; frame intersections stay open, with no frame outline.
Parchment and Monochrome use this one inland shadow instead of the legacy paper shadow; their
ripples, grain and imported textures remain. Hiding Land hides the outline and inland shadow;
hiding Water hides the glow. Canvas, PNG, joined tiles and SVG share map-space geometry and drawing,
so tiles have no effect seam and pan, zoom and reopening do not randomize the edge.

**Strength** and **Width** (`#soft-coast-strength`, `#soft-coast-width`) are range sliders shown under
the checkbox while it is on: 25 %–300 %, step 5 %, default 100 %, with the % value beside each. The
soft coast is four strokes along the coastline (widths 24/18/12/6, opacities 0.04/0.06/0.09/0.14,
inland in ink, seaward in a light water tint); Width multiplies the widths and Strength the
opacities, each capped at 1. Slider values commit on release (`change`); dragging only updates the
label. Changes redraw the editor and every export, mark the document unsaved and are not undo
steps. Turning Soft coast off keeps the values for the session (restored when it is turned on
again) but removes them from the map; New and Open load the file's values or 100 %.

Enabled saves contain `settings.softCoast: true`; disabled saves omit it. While enabled and not at
100 %/100 %, saves also contain `settings.softCoastStyle: { strength, width }` (multipliers 0.25–3 with
at most two decimals); otherwise the key is omitted, so such maps save exactly as before. Files from
version 2 accept the key; out-of-range, malformed or extra-key values, or the key without
`settings.softCoast`, reject the file with a `settings.softCoastStyle ...` error. An explicit
100 %/100 % is normalised away. Open accepts missing or
boolean values, normalizes false away, and rejects other values with
`settings.softCoast must be a boolean` without replacing the active map. Ordinary saves remain v3
and detail saves v4. Old files need no migration and keep their appearance; older editors may reject
enabled saves because they do not recognize this setting.

**Coast colours.** The Coast fieldset also has native colour inputs with a **Reset** button each:
**Coastline** (`#coast-color-coastline`, always shown) for the coastline edge, and **Land glow** and
**Water glow** (`#coast-color-land`, `#coast-color-water`, under the sliders while Soft coast is on)
for the inland and seaward soft coast strokes. Each input shows the effective colour (custom, else the
theme's: ink for the edge and land glow, the Water colour lightened halfway to white for the water
glow); Reset is enabled only while a custom colour is set and removes it. Colours commit on `change`,
redraw the editor and every export (PNG/JPEG, tiles, SVG), mark the document unsaved and are not undo
steps. A custom colour replaces the theme colour as-is in every theme (no water-side lightening);
stroke opacities still come from Strength. Saves contain `settings.coastlineColor: '#rrggbb'` while an
edge colour is set (independent of Soft coast), and the glow colours as optional `landColor` /
`waterColor` in `settings.softCoastStyle` (which then always also carries `strength` and `width`).
All four `softCoastStyle` keys are optional on Open (multipliers default to 1). Turning Soft coast off
removes the style, glow colours included, but keeps them for the session. Colours are stored
lowercase; files from version 2 accept them, and values other than `#rrggbb`, extra keys or glow
colours without `settings.softCoast` reject the file. Detail maps inherit the colours. Maps without
custom colours save and draw exactly as before.

The existing D3b cap is unchanged: at or below **262,144 coastal cells**, even a large sparse-coast map
is eligible; strictly above it, every output keeps the raster-only fallback with no Soft coast or
paper coastline effects. The checkbox remains saved and the existing cap notice is unchanged.
Stroke scheduling is unchanged: at most one coastline rebuild per frame on grids up to 262,144
total cells; larger grids stream raster updates during strokes and rebuild the final coast after release.

The S5c smooth-coastline and T2 inland-shadow descriptions below describe the default, with Soft coast
off. Their edge and inland-shadow details are replaced by B2 only while this setting is enabled.
Implementation: `map-project.ts`, `project-file.ts`, `coastline.ts`, `coastline-render.ts`,
`biome-borders.ts`, `editor-store.ts`, `toolbar/`, `coast-properties/` and `map-canvas/map-canvas.ts`.

## Activated features (S1, S2a, S2b, S3, S4a, S4b, S5b, S5c, S5d, T1, T2, T3, C1, C2, A1, A2, L1, L2, L3, X1, X2, X3, D3a, D3b, D4, D5, M1, M2, M3, Z1, B2)

| Feature | Activated by | Implemented in |
| --- | --- | --- |
| Map size (P3 Z1) | New always starts its picker at 2048 × 2048; Generate preselects the active map's exact size on every opening, even a non-preset rectangle. Both offer 1024 × 1024, 2048 × 2048, 4096 × 4096 and 4096 × 2048 plus independent raw-text Width/Height. Submission validates live text: integers 1–8192 inclusive in map units, without rounding, clamping or defaults; errors identify each invalid field before dispatch or discard confirmation. Same-size Generate preserves the existing locks, Keep, confirmations, settings, file target and undo contract described below. Changing either dimension explains fresh-document replacement before dispatch; Keep is inapplicable but remembered. Dirty sources require discard permission tied to source identity and revision. Source remains active while pending; only a valid request-owned result replaces it, dirty, with defaults, generated rasters/decorations, fresh history and fitted view. Failure or late results preserve the source. Save/Open use unchanged dimensions and file format; canvas/1× PNG/SVG use exact bounds including partial cells. Grids below three rows or columns generate Sea/None without decorations. Existing file, export and coastline caps remain; size validity does not guarantee every export scale/format fits | `src/app/map/map-size.ts`, `src/app/editor/map-size-picker/`, `new-map-dialog/`, `generate-dialog/`, `editor-store.ts` |
| Places gazetteer and hover names (P2 META M3) | **Places…** after **Map details…** opens a non-modal dock between the canvas and Properties. Search Name/Description, filter by kind and page through all named places. Click or Enter centres and selects the exact item; hover names appear with its Select tool | `src/app/editor/place-navigation.ts`, `editor-store.ts`, `places-panel/`, `toolbar/`, `map-editor/map-editor.scss`, `map-canvas/`, `src/app/map/region-geometry.ts` |
| Regions and kingdoms (P2 META M2) | **Regions** after Paths in Tools: **Draw region** clicks control points; Enter or the first point closes. **Select region** picks the curved interior/border and exposes point handles, styling and **Place notes**. The **Regions** item layer supports show/hide, lock and reorder; Save/Open v3 and all exports preserve committed boundaries | `src/app/map/regions.ts`, `region-geometry.ts`, `region-render.ts`, `project-file.ts`, `project-history.ts`, `src/app/editor/editor-store.ts`, `region-properties/`, `map-canvas/`, `png-export.ts`, `tile-encoder.ts`, `svg-encoder.ts` |
| Map details and place notes (P2 META M1) | **Map details…** before Undo opens Title and Description. Select a symbol or label to edit Name and Description in the right **Place notes** panel. Each committed field is one undo step; Save/Open preserve metadata. Notes are not drawn or exported as image content | `src/app/map/place-notes.ts`, `src/app/map/map-project.ts`, `src/app/map/project-file.ts`, `src/app/map/project-history.ts`, `src/app/editor/editor-store.ts`, `src/app/editor/map-details-dialog/`, `src/app/editor/item-notes/`, `src/app/editor/toolbar/` |
| Menu-bar layout (C1 fix, NV1) | The bar wraps as needed at 1280 px and the 1024 px desktop minimum without clipping or horizontal scrolling. Button text and navigation label/select pairs stay together. Errors appear in a wrapping, dismissible banner below the bar. The **Border frame** and **Compass rose** checkboxes sit directly next to their labels | `src/app/editor/toolbar/toolbar.scss` |
| Layout | Always visible: menu bar at the top, Tools strip on the left, Properties panel on the right, map in the centre, status bar at the bottom (all controls are rendered by the Toolbar component) | `src/app/editor/toolbar/toolbar.ts`, `src/app/editor/toolbar/toolbar.html`, `src/app/editor/toolbar/toolbar.scss`, `src/app/editor/map-editor/map-editor.scss`, `src/app/app.scss`, `src/app/editor/tools.ts` |
| Map canvas | Always visible; a new map is all Sea and fitted to the view. The canvas follows a replaced project (New or Open): it resizes its raster to the new map, redraws it fully, fits it to the view and stops any stroke or pan in progress. Since D3a the stage has 4 Konva layers, created once in init from `canvasLayerPlan` (bottom to top): **terrain** (the raster image and the hidden Land and Water mask images; the only layer without image smoothing and the only one with the D1 clip), **coastline** (the coastline with the paper look), **items** (one Konva group per item draw step: paths with the draft line, symbols, labels, compass rose and margin paper, stacked by `itemDrawSteps`, then the frame-lines group always on top) and **overlay** (on-screen selection outlines, draft point markers and path handles). The fifth layer Konva allows without a warning is left free; no layer is added or removed later, so Konva logs no layer-count warning. See *Canvas layers and redraws (D3a)*. Since D3b the coastline layer of a grid above 262144 cells is rebuilt once at the end of a stroke instead of every frame, and a map above the coastal-cell cap draws the raster only (see *P1 notes for coastlines*) | `src/app/editor/map-canvas/map-canvas.ts`, `src/app/editor/map-canvas/canvas-layer-plan.ts`, `src/app/editor/coastline-schedule.ts`, `src/app/map/coastline-cap.ts`, `src/app/editor/coastline-cap-notice.ts`, `src/app/editor/map-canvas/map-canvas.html`, `src/app/editor/map-canvas/map-canvas.scss`, `src/app/map/raster-renderer.ts`, `src/app/map/map-project.ts` |
| Pan | **Pan** button (Tools strip, View group) then drag; or middle-mouse drag; or hold Space and drag with any tool. Space+drag pans even when a menu-bar or tool button has focus and never paints; releasing Space after such a pan (primary or middle-button drag) does not press that button; a plain Space press (no drag) still presses a focused button; Space is ignored while typing in an input, textarea, select or editable text; releasing Space or leaving the window ends Space mode | `src/app/editor/space-pan.ts`, `src/app/editor/map-canvas/map-canvas.ts`, `src/app/editor/editor-store.ts` (`panBy`), `src/app/editor/tools.ts` |
| Zoom in / Zoom out | **Zoom in** / **Zoom out** buttons in the menu bar (around the view centre); Ctrl-wheel, or ordinary wheel with Touchpad navigation Off (around the cursor) | `src/app/editor/toolbar/toolbar.html`, `src/app/editor/map-canvas/map-canvas.ts`, `src/app/editor/editor-store.ts` (`zoomIn`, `zoomOut`, `zoomAt`), `src/app/map/coordinates.ts` |
| Touchpad navigation (NV1) | Select beside the zoom percentage; default **On** makes non-Ctrl mouse-wheel input and two-finger scrolling pan horizontally, vertically and diagonally in every tool; Ctrl-wheel (macOS pinch) zooms around the pointer. Select **Off** for sign-based ordinary wheel zoom; saved **Off** is restored after reload. Pan uses negative CSS-pixel deltas: lines use 16 px, pages use the viewport's corresponding width/height. Saved locally per browser/Electron profile, not in map files; New/Open/Generate retain it. Storage failures show a warning; valid unsaved changes work for the session. Wheel input never edits the map and is blocked by editor modals | `src/app/editor/navigation-preferences.ts`, `src/app/editor/map-canvas/map-canvas.ts`, `src/app/editor/toolbar/` |
| Zoom speed (NV1) | Select beside the zoom percentage: **0.25x**, **0.5x**, **1x** (default), **1.5x**, **2x**. Wheel/pinch zoom uses `1.25 ** speed` upwards and its reciprocal downwards, clamped to 5–1600%. **1x** preserves the existing wheel step. Toolbar zoom buttons retain their 1.25 steps; speed does not affect panning. Saved locally per browser/Electron profile independently of Touchpad navigation; missing/invalid values use their own default. Storage failures leave valid changes active for the session. Neither preference affects project files, history or exports | `src/app/editor/navigation-preferences.ts`, `src/app/editor/map-canvas/map-canvas.ts`, `src/app/editor/toolbar/` |
| Reset view | **Reset view** button in the menu bar; also applied when the canvas starts | `src/app/editor/toolbar/toolbar.html`, `src/app/editor/editor-store.ts` (`resetView`), `src/app/map/coordinates.ts` (`fitView`) |
| Zoom percentage | Shown beside the navigation controls in the menu bar: `Math.round(scale × 100)%`, i.e. screen pixels per map unit (`100%` = 1 screen pixel per map unit) | `src/app/editor/editor-store.ts` (`zoomText`), `src/app/editor/toolbar/toolbar.html` |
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
| Independent ground cracks | Wilds **Effect** chooses Dust and tufts (default) or Cracks in Add and Erase. Cracks use their own optional `MapProject.cracks` raster (0 none, 1 fissures) and compose with all existing Wilds styles. Each changed stroke is one undo step; repeated painting and empty erasing create none. Size, shape, effect and mode are captured at stroke start. Land locks block edits. Water/Sea strokes and bucket fills clear cracks atomically; Land biome edits preserve them. Generate preserves surviving cracks independently of generated Wilds, with exact undo/redo and failure rollback; New clears them. Deterministic bounded fissures draw above ground fills/textures and below item layers, hidden with Land, through shared PNG/JPEG/SVG/tile drawing; existing geometry limits remain. Detail maps resample only onto corresponding Land and exports own snapshots. Optional canonical-base64 `cracks` is supported in v3/v4, omitted when empty, rejected in v1/v2; malformed dimensions, codes, encoding and non-Land placement reject the file atomically. Existing files need no migration; older editors may reject additions. | `src/app/map/cracks.ts`, `cracks-render.ts`, `history.ts`, `project-file.ts` |
| Sea waves and Crater | Weather offers Sea waves before 3D cloud; Landmarks offers Crater before 3D ruins. Breaking waves and a rim/depression use ordinary symbol placement, scale, random rotation/mirroring, selection, movement, deletion and undo/redo. Terrain and water textures are unchanged. Shared symbol rendering supplies all themes, detail maps, persistence and image exports. Older readers may reject the two new kinds. | `src/app/map/symbols.ts`, `symbol-art.ts`, `symbol-categories.ts` |
| Wilds overlay brush | **Wilds** button (Tools strip, Biomes group, after Hills), then drag over land. The **Wilds** fieldset in Properties sets **Mode** (Add / Erase) and **Style** (Tufts and dust = 1, Dust only = 2, Tufts only = 3; disabled in Erase). Paints the per-cell `MapProject.wilds` raster (0 none; absent while all 0) on Land only, never changing terrain or biome; Brush paint mode only (Bucket fill is not offered), usual size and shape, one Undo step per stroke, blocked by the Land lock. Cells that stop being Land (terrain brush, Bucket fill, generation) lose their Wilds in the same Undo step; New clears, Open loads and detail maps resample them like the biome raster. Drawn in the coastline layer after the biome fills and biome textures (after the paper surface and biome textures above it on paper themes) and before the inner shading, soft coast and outline, clipped to the smoothed land and hidden with Land: dust darkens the ground with a muddy olive-brown darker than every ground colour of the theme (`#4e472b`; Parchment `#6b5638`, tinted `#655a40`, Monochrome `#4a4a4a`): blotches of about 20–48 map units at alpha 0.04–0.22, drawn as up to 12 nested layers of equal alpha (one fill each, so strengths blend without seams), faded in over about three cells from an outline that wanders 0.5 to 4 cells inside the painted border (rotated noise, so no straight lattice edges), plus 1-unit grit on about 1 in 6 dust cells at alpha 0.3 or 0.4 (two fills); about 1 in 30 tuft cells get a 3–4 blade grass tuft (5–8 map units tall) and about 1 in 60 a 1–2 dot speck, in the theme ink at 0.75 alpha, all in one stroke and one fill. Deterministic (cell hashes, no runtime randomness); every export draws them through the same coastline drawing. Above the coastal-cell cap (D3b) the coastline is raster-only, so Wilds are not drawn there (canvas and every export). On grids above 262144 cells, where the coastline rebuild waits for the stroke end (D3b), a Wilds stroke leaves the biome fills in place (no stale-biome masking, since Wilds never change biomes) and its Wilds appear with the rebuild when the stroke ends. Save writes 0 for any non-Land cell, so a saved file always opens; a narrow painted area (up to about 2 cells deep) keeps at least half its dust strength despite the edge fade | `src/app/map/wilds.ts`, `src/app/map/wilds-render.ts`, `src/app/map/brush.ts` (`resolveWilds`), `src/app/map/history.ts`, `src/app/map/coastline.ts`, `src/app/map/coastline-render.ts`, `src/app/editor/wilds-properties/`, `src/app/editor/editor-store.ts` (`setWildsMode`, `setWildsStyle`, `bucketFillActive`) |
| Brush size | **Brush size** number input in the Properties panel, shown only while a terrain or biome brush is active (4–256 map units, default 32; invalid values are rejected) | `src/app/editor/toolbar/toolbar.ts`, `src/app/editor/toolbar/toolbar.html`, `src/app/editor/editor-store.ts` (`setBrushRadius`), `src/app/map/brush.ts` (`normalizeBrushRadius`) |
| Brush shapes (P3 B1) | **Brush shape** beside size: keyboard-selectable native radio swatches for **Hard circle** (default), **Soft** and **Rough**. Hard retains inclusive circular/capsule coverage. Soft thins whole-cell coverage toward the rim, not opacity; Rough uses correlated noise for an irregular contour. Both have a solid core, stay within the radius and use fixed seeded map-cell samples, independent of event cadence or previous edits. All terrain/biome rules, locks and one-step stroke undo remain. Size and shape are captured at stroke start. One shared editor-only preference survives tool changes, New, Open and resized Generate without editing history, dirtiness or saved bytes. The pointer-transparent DOM preview follows the pointer, size and zoom, and hides on leave, cancel, blur, replacement, modals and temporary pan. Preview-only changes do not redraw map layers. Files and PNG/SVG retain painted cells and boundaries, not shape metadata or the cursor. Coastline rendering and both D3b limits are unchanged; soft coastline shading is not B1 | `src/app/map/brush.ts`, `src/app/editor/editor-store.ts`, `toolbar/`, `map-canvas/` |
| New | **New** button in the menu bar (first button), or native File > New. Opens **New map** at 2048 × 2048 every time; presets and independent Width/Height accept integers 1–8192 map units. **Create map** requires explicit discard confirmation for unsaved changes, including fields committed on blur. Cancel/Escape preserves the document and pending work, and returns focus to New; Tab stays inside and editor map input is blocked. Authorized creation starts a blank Sea/None map with defaults, fresh history, fitted view and no previous save target. Only an authorized attempt clears the banner and supersedes pending Open, even if creation fails. Failure preserves the source and shows `Could not start a new map: …` (Z1) | `src/app/editor/new-map-dialog/`, `src/app/editor/map-size-picker/`, `src/app/map/map-size.ts`, `src/app/editor/toolbar/toolbar.ts`, `src/app/editor/editor-store.ts` (`newProject`, `projectReplaced`) |
| Open | **Open** button in the menu bar; opens the browser file picker (a hidden file input accepting `.json`). A valid project file replaces the map (including its symbols, S3a), is fitted to the view and starts a fresh undo history. An invalid file is rejected and leaves the map, history and view unchanged. Choosing the same file again opens it again; only the latest choice is applied | `src/app/editor/toolbar/toolbar.ts` (`openPicker`, `onFileChosen`, `openFile`), `src/app/editor/toolbar/toolbar.html`, `src/app/map/project-file.ts` (`parseProjectFile`), `src/app/editor/editor-store.ts` (`loadProject`, `projectReplaced`), `src/app/editor/map-canvas/map-canvas.ts` |
| Save | **Save** button in the menu bar; downloads the map, including its symbols (S3a), as a JSON project file named after the map (`untitled-map.json` by default). No keyboard shortcut | `src/app/editor/toolbar/toolbar.ts` (`save`), `src/app/editor/toolbar/toolbar.html`, `src/app/map/project-file.ts` (`serializeProject`, `projectFileName`), `src/app/editor/file-download.ts` |
| Export PNG | **Export PNG** button in the menu bar; downloads the map as a PNG at 1 pixel per map unit (2048 × 2048 for the default map), each 4 × 4 cell as a sharp block (`untitled-map.png` by default), with the project's symbols drawn on top in automatic depth order (O1) | `src/app/editor/toolbar/toolbar.ts` (`exportPng`), `src/app/editor/toolbar/toolbar.html`, `src/app/editor/png-export.ts`, `src/app/map/raster-renderer.ts` (`renderMapImage`), `src/app/map/symbol-render.ts` (`drawSymbols`), `src/app/map/project-file.ts` (`projectFileName`), `src/app/editor/file-download.ts` |
| New/Open/Save/Export error message | Shown as a `role="alert"` message starting `Could not start a new map: ` (New, when replacing the map fails), `Could not open file: `, `Could not save file: ` or `Could not export PNG: ` (for example `Could not export PNG: the symbols could not be drawn.`); the icon, texture and canvas-problem messages use the same alert. Since U1 it shows in a banner directly under the menu bar, floating over the top of the map (out of flow, so the map area and the Konva stage keep their size and position); the text wraps over as many lines as it needs, so the whole message is readable without hovering. The alert element stays the only `role="alert"` and stays inside `nav.menu-bar`. The banner's **Dismiss message** (×) close button clears the message (and the store's canvas problem) and changes nothing else: no undo step, no project, tool, selection, view or dialog change, and a pending Open still finishes. A later message shows the banner again. Also removed by New and by a successful Open. Escape does not dismiss it | `src/app/editor/toolbar/toolbar.ts` (`message`, `dismissMessage`), `src/app/editor/toolbar/toolbar.html`, `src/app/editor/toolbar/toolbar.scss`, `src/app/editor/message-banner/` |
| Undo / Redo | **Undo** / **Redo** buttons in the menu bar (disabled when there is nothing to undo or redo). Strokes, symbol edits, path edits and label edits share one history (see below) | `src/app/editor/toolbar/toolbar.html`, `src/app/editor/editor-store.ts` (`undo`, `redo`), `src/app/map/project-history.ts`, `src/app/map/history.ts` |
| Undo/redo keyboard shortcuts | Ctrl/Cmd+Z undo; Ctrl/Cmd+Shift+Z or Ctrl+Y redo; ignored while typing in an input, textarea, select or editable text | `src/app/editor/map-editor/map-editor.ts`, `src/app/editor/shortcuts.ts` |
| Status bar | Always visible at the bottom, below the map; shows the active tool, terrain/biome and brush size (for example `Terrain brush: Land · Size 32`); for the symbol tools `Place symbol: Mountain · Scale 1`, `Select symbol` or `Erase symbol`; for the path tools `Draw path: River · Width 4`, `Select path` or `Erase path`; for the label tools `Add label: Serif · Size 32` (font and size), `Select label` or `Erase label` | `src/app/editor/map-editor/map-editor.ts`, `src/app/editor/map-editor/map-editor.html`, `src/app/editor/map-editor/map-editor.scss`, `src/app/editor/editor-store.ts` (`statusText`) |
| Place symbol | **Place symbol** button (Tools strip, Symbols group), then choose **Single** (default) or **Scatter** in Properties. Single places one symbol per press; Scatter paints a group along a drag, one undo step per stroke. Both use the selected artwork and scale and respect the Symbols lock and 10000-symbol cap | `src/app/editor/tools.ts` (`SYMBOL_TOOLS`), `src/app/editor/editor-store.ts`, `src/app/editor/map-canvas/map-canvas.ts`, `src/app/map/symbol-scatter.ts` |
| Select symbol | **Select symbol** button (Tools strip, Symbols group), then press on a symbol to select the topmost one there (a dashed outline marks it on screen only); press on empty map to deselect. Drag to move it: it keeps the grab offset and its centre is clamped to the map. A move is one undo step, and only if the position changed. Switching tools, undo, redo, New and Open clear the selection | `src/app/editor/editor-store.ts` (`selectSymbolAt`, `dragSymbol`, `endSymbolDrag`, `selectedSymbolIndex`), `src/app/editor/map-canvas/map-canvas.ts`, `src/app/map/symbols.ts` (`hitTestSymbol`, `clampToMap`) |
| Erase symbol | **Erase symbol** button (Tools strip, Symbols group), then press on a symbol: removes the depth-front matching design box (painted footprint for S5 markers), one per press, one undo step each (undo restores its original project-array position and automatic depth) | `src/app/editor/editor-store.ts` (`eraseSymbolAt`), `src/app/editor/map-canvas/map-canvas.ts` |
| Symbol layer | The map canvas draws built-in symbols and custom icons in automatic depth order: increasing stored centre y, then x, then placement order for identical centres. Lower symbols cover higher ones, independent of scale or icon dimensions. Follows pan and zoom; redrawn on every symbol change and New/Open. Space+drag and middle-drag still pan with every symbol tool | `src/app/editor/map-canvas/map-canvas.ts` (symbols group in the Konva items layer), `src/app/map/symbol-render.ts` (`drawSymbols`) |
| Symbol palette (S1) | Properties panel only while Place symbol is active: a named **Symbol palette** group starts with category buttons. Opening one shows its named variant radiogroup of existing artwork previews; clicking a preview chooses the kind (default Mountain). **Back to categories** returns to the list. Category navigation never edits the map or changes placement choice, scale or history. Re-entry and project replacement reset navigation, not remembered built-in kind or scale | `src/app/map/symbol-categories.ts` (`SYMBOL_CATEGORIES`), `src/app/editor/toolbar/toolbar.ts`, `src/app/editor/toolbar/toolbar.html`, `src/app/editor/toolbar/toolbar.scss`, `src/app/editor/editor-store.ts` (`selectSymbolKind`, `activeSymbolKind`), `src/app/map/symbol-render.ts` (`symbolThumbnail`) |
| Symbol scale | Properties panel while Place symbol is active: the **Symbol scale** slider and the **Symbol scale value** number box (0.25–4, step 0.05, default 1; invalid values are rejected). It applies to new placements only; placed symbols keep their scale. The kind and scale are kept across New and Open and are not saved in files | `src/app/editor/toolbar/toolbar.ts` (`onSymbolScale`), `src/app/editor/toolbar/toolbar.html`, `src/app/editor/editor-store.ts` (`setSymbolScale`, `symbolScale`), `src/app/map/symbols.ts` (`normalizeSymbolScale`) |
| Delete / Backspace | With Select symbol active and a symbol selected, Delete or Backspace deletes it as one undo step. Ignored with Ctrl, Meta or Alt held and while typing in an input, textarea, select or editable text | `src/app/editor/map-editor/map-editor.ts` (`onKeydown`), `src/app/editor/shortcuts.ts` (`isSymbolDeleteKey`), `src/app/editor/editor-store.ts` (`deleteSelectedSymbol`) |
| Symbol undo/redo | Placing, moving, erasing and deleting symbols share one undo/redo history with the terrain and biome strokes, undone and redone in strict order and capped together at 100 steps (the oldest is dropped) | `src/app/map/project-history.ts` (`ProjectHistory`), `src/app/editor/editor-store.ts` |
| Symbols in project files | Save writes the placed symbols; Open loads them (see the file format below) | `src/app/map/project-file.ts`, `src/app/editor/toolbar/toolbar.ts` |
| Symbols in PNG export | PNG, tile and SVG exports use the canvas's automatic symbol depth order; the selection outline is never exported | `src/app/editor/png-export.ts`, `src/app/map/symbol-render.ts` (`drawSymbols`) |
| Draw path | **Draw path** button (Tools strip, Paths group), then click on the map: each press adds a control point to the draft (presses outside the map, presses within 4 screen pixels of the previous point and points beyond 500 are ignored; no draft starts once the map holds 2000 paths). Finish with a **double-click** (primary button, Space not held) or **Enter**; cancel with **Escape**. A finished draft of 2 or more points becomes one path with the Path kind and Path width current at that moment, as one undo step; a 1-point draft is discarded. Finishing never selects the new path. Choosing another tool finishes the draft; choosing Draw path again keeps it. Undo and Redo finish a valid draft first, so Undo right after drawing removes the just-finished path | `src/app/editor/tools.ts` (`PATH_TOOLS`), `src/app/editor/editor-store.ts` (`addPathPoint`, `finishPath`, `cancelPath`, `draftPath`), `src/app/editor/map-canvas/map-canvas.ts` (`onPointerDown`, `onDoubleClick`), `src/app/editor/map-editor/map-editor.ts` (`onKeydown`), `src/app/editor/shortcuts.ts` (`isPathFinishKey`, `isPathCancelKey`) |
| Freehand paths (W1) | In Draw path Properties, the native **Drawing** select offers **Click points** (default, existing workflow above) and **Freehand**. Drag more than 4 screen pixels and release for one ordinary linear path and one undo step, capturing kind and width at press. The release location is included; simplification uses a 2-screen-pixel tolerance, preserves endpoints and significant bends when the cap permits, and stores 2–500 points. A map holds at most 2,000 paths. Freehand-only **Wobble** offers **Off** (default), **Low** and **High**, with seeded perpendicular variation applied once on release, not to the preview. Neither preference edits the document; both survive tool changes, New, Generate and Open. Enter/double-click never commit a freehand stroke. Escape, canvas exit, blur, pointer cancellation, lost primary button, changing tool or Drawing mode, dialogs, Paths locking, Undo/Redo and map replacement discard it without history. Hidden Paths remain drawable; locked Paths do not. Preview is screen-only. Committed paths retain ordinary handle editing, erasing, exact Undo/Redo and shared canvas/PNG/tile/SVG styling | `src/app/map/freehand-path.ts`, `src/app/editor/editor-store.ts`, `src/app/editor/toolbar/path-properties.ts`, `src/app/editor/map-canvas/map-canvas.ts` |
| Continue a river | Under Draw path with River chosen, a freehand stroke or click draft whose first point lies within max(12 screen px, half the river's width) of an existing river's first (source) or last (mouth) point joins that river: the stroke's first point snaps onto the end, further points within 4 screen px of that end are dropped, the rest are appended at the mouth or reversed and prepended at the source, evenly thinned (keeping the last point) to fit 500 points. The river keeps its kind, width, colour, line style and geometry (curved or linear); the brush style is not applied. The nearest end wins, ties go to the topmost river. The original is not drawn while its combined preview shows. Finishing is one `path-edit` undo step; Escape/cancel leaves the river untouched. While drawing, the combined river is drawn at the continued river's place in path order. A new, separate path is drawn instead for starts mid-river or away from a river end, roads and sea routes (including a click draft switched away from River before finishing), Paths hidden at start or at finish (locked Paths allow no drawing), a river changed during the stroke, or a river already at 500 points | `src/app/editor/editor-store.ts` (`riverContinuationAt`, `commitRiverContinuation`, `continuedPathIndex`, `freehandPathPreview`, `clickPathPreview`), `src/app/editor/map-canvas/map-canvas.ts` (`drawPathLayer`) |
| Select path | **Select path** button (Tools strip, Paths group), then press on a path to select the topmost one within its visible river band plus 6 screen pixels, or within half its width plus 6 screen pixels for roads and sea routes, or, for cliffs, within the face band (from 0.35 × width behind the centreline to 1.65 × width onto the drop side) plus 6 screen pixels; press on empty map to deselect. Selecting loads the path's kind and (rounded) width into the Path kind and Path width controls. Drag to move the whole path (clamped so every point stays inside the map), or, once selected, press within 8 screen pixels of a control-point handle to drag that point (clamped to the map; the selected path's handles win over other paths). Each drag that changes points is one undo step. Switching tools, undo, redo, New and Open clear the path selection | `src/app/editor/editor-store.ts` (`selectPathAt`, `dragPath`, `endPathDrag`, `selectedPathIndex`), `src/app/editor/map-canvas/map-canvas.ts`, `src/app/map/path-geometry.ts` (`hitTestPath`, `hitTestHandle`) |
| Erase path | **Erase path** button (Tools strip, Paths group), then press on a path: removes the topmost one under the pointer as one undo step (undo puts it back at its place in the drawing order) | `src/app/editor/editor-store.ts` (`erasePathAt`), `src/app/editor/map-canvas/map-canvas.ts` |
| Delete / Backspace for paths | With Select path active and a path selected, Delete or Backspace deletes it as one undo step (a selected symbol is tried first). Ignored with Ctrl, Meta or Alt held and while typing | `src/app/editor/map-editor/map-editor.ts` (`onKeydown`), `src/app/editor/shortcuts.ts` (`isSymbolDeleteKey`), `src/app/editor/editor-store.ts` (`deleteSelectedPath`) |
| Path kind / Path width | Properties panel while any of the three path tools is active: the **Path kind** select (River, Road, Sea route, Cliff; default River) and the **Path width** number input (1–32, step 1, default 4, or 14 for cliffs; switching kind while the width still equals the previous kind's default moves it to the new kind's default, as part of the same undo step for a selected path; invalid entries revert, out-of-range values are clamped and rounded). Under Click points they style the draft preview and the path produced by the next finish; Freehand captures them at press. Under Select path with a path selected, a change restyles that path as one undo step and also becomes the default for the next drawn path (a value equal to the path's style adds no step). Under Erase path, or with nothing selected, they only set the defaults | `src/app/editor/toolbar/path-properties.ts`, `src/app/editor/toolbar/toolbar.ts` (`pathToolActive`), `src/app/editor/editor-store.ts` (`selectPathKind`, `setPathWidth`, `activePathKind`, `pathWidth`) |
| Path layer | The map canvas draws the project's paths between the terrain and the symbols, following pan and zoom; it also draws the draft preview in the current style (2 or more points) with dots at the draft points. A selected river has an outer-perimeter highlight; roads and sea routes retain centreline highlights. Rendering, selection, erasure and highlights ignore consecutive duplicate controls, but preserve nonconsecutive revisits. Control-point handles stay at all saved points and are sized in screen pixels; saved controls are unchanged. The highlight, handles and draft are on screen only. Redrawn on every path change and on New/Open | `src/app/editor/map-canvas/map-canvas.ts` (paths group in the Konva items layer, `drawPathLayer`), `src/app/map/path-render.ts` (`drawPaths`), `src/app/map/path-geometry.ts` |
| Path undo/redo | Drawing, moving, restyling, erasing and deleting paths share the one undo/redo history with strokes and symbol edits, in strict order, capped together at 100 steps | `src/app/map/project-history.ts` (`ProjectHistory`), `src/app/editor/editor-store.ts` (`undo`, `redo`, `pathsChanged`) |
| Paths in project files | Save writes the project's rivers, roads, sea routes and cliffs (with `cliffSide: 'left'` for left-facing cliffs) and Open loads them (see the file format below and Cliff paths above); older editors reject files containing cliffs. An unfinished draft or freehand preview is never saved. Existing files need no migration. Ordinary maps containing linear paths save as version 4 and require a W1-capable reader; ordinary maps without linear paths still save as version 3. Preferences and seeds are not new file fields; strict path, detail-seed and bounded-region validation remains | `src/app/map/project-file.ts`, `src/app/editor/toolbar/toolbar.ts` |
| Paths in PNG export | Export PNG draws the project's paths after the terrain and below the symbols, using the shared W5 bank pass followed by river water and non-river paths in array order (rivers taper with automatic wet-mouth blending, roads dark ink, sea routes dashed). The draft, the highlight and the handles are never exported | `src/app/editor/png-export.ts`, `src/app/map/path-render.ts` (`drawPaths`) |
| River confluences (W5) | Touching or overlapping water footprints merge visually: all drawable river banks, including clipped wet-mouth strokes, paint in saved river order immediately before the first drawable river's water. River water and roads/sea routes then paint in saved order. Leading roads/routes stay below the banks; interleaved ones cover all banks and earlier water but stay below later water; trailing ones stay above. Later water retains its own theme/custom colour and mouth fade. Exposed banks outline the combined footprint; bank-only contact does not bridge a water gap. Coincident rivers do not paint or anchor the pass. Canvas, PNG, stitched tiles and vector SVG share this order without restarting geometry or fades at tile joins. Previews draw their own banks above committed paths. Selection outlines, handles and reverse-order hit testing still belong to individual saved paths; moving or erasing one does not change another. Hidden Paths omit both passes; locking visible Paths blocks editing without hiding paint. Item-layer order, file versions and strict Open validation stay unchanged; no confluence fields or migration are added | `src/app/map/path-render.ts` (`drawPath`, `drawPaths`), `src/app/editor/map-canvas/map-canvas.ts`, `src/app/editor/png-export.ts` |
| River estuaries (W6) | For configured widths of 2 or more, rivers ending in Sea or Water open at the final Land-to-water crossing, found by bounded sampled-path grid traversal (including sparse segments). Slightly flared banks end at a local grid-derived shore; water covers the coast ink only inside the opening. One native linear gradient blends the effective river colour into the crossing's receiving base theme colour within one configured width, capped by available wet length; local feathered coverage hides the coast stroke even at a boundary endpoint. Saved offshore tails no longer paint. Earlier crossings and downstream Sea/Water transitions do not create mouths. Wholly wet rivers and width 1 retain W4; Land endings remain flat and coincident rivers paint nothing. Committed rivers, click drafts and Freehand previews refresh after affected terrain edits, undo/redo and retained-path generation. W5 compositing, drawing inputs and all saved fields stay unchanged. Canvas, PNG, stitched tiles and vector SVG share the geometry and map-space fade. Hit testing, erasure, highlights and handles still use the original saved path, including its invisible offshore tail; existing files need no migration | `src/app/map/river-mouth.ts` (`findRiverShorelineCrossing`), `src/app/map/path-geometry.ts` (`buildRiverEstuaryBand`), `src/app/map/path-render.ts`, `src/app/editor/map-canvas/map-canvas.ts` |
| River bands (W2/W4) | Draw from source (first point) to mouth (last). Outside width, including thin theme-ink banks, grows from 12.5% to 100% of Path width by centreline arc length: `width × (1 − 0.875 × (1 − t)²)`, completing 75% of the widening by halfway. The continuous footprints have bounded round joins and a flat, uninked mouth perpendicular to the last nonzero direction. On Sea or lake Water, the final two configured widths (capped by available length) automatically blend from the theme or custom river colour into the receiving terrain's base theme colour, with fading banks. Land mouths remain unchanged. Soft coast, paper and imported textures do not alter the target colour. Terrain edits refresh affected mouths automatically; hiding Water does not hide Paths. Water remains visible at width 1 in every theme (grey in Monochrome). Click drafts, Freehand previews, Wobble commits and loaded smooth/linear rivers share the geometry across canvas, PNG, stitched tiles and vector SVG; tile boundaries restart neither taper nor fade. Select path and Erase path follow the unchanged band with 6 screen pixels of tolerance; coincident rivers paint nothing and hit only within that tolerance of their endpoint. Independently saved detail fragments use their own length and final terrain. Existing files reopen without migration or new settings, preserving points, order, width, geometry and version rules; no W4 fields are saved. Roads, sea routes and layer order are unchanged | `src/app/map/path-geometry.ts` (`buildRiverBand`, `buildRiverMouthBand`), `src/app/map/river-mouth.ts`, `src/app/map/path-render.ts` (`traceRiverRings`, `drawPaths`), `src/app/editor/map-canvas/map-canvas.ts` |
| Labels tool group | **Add label**, **Select label** and **Erase label** buttons in the Tools strip's **Labels** group, after Paths. Choosing a label tool shows the label controls in the Properties panel; every other tool hides them | `src/app/editor/tools.ts` (`LABEL_TOOLS`), `src/app/editor/toolbar/toolbar.ts` (`groups`, `labelToolActive`), `src/app/editor/toolbar/toolbar.html` |
| Add label | **Add label**, then press on the map: one label with the current Label text and style, centred on the press, as one undo step. Presses outside the map place nothing; placing never selects the new label. With an empty text, or once the map holds 2000 labels, nothing is placed and the status line says why | `src/app/editor/map-canvas/map-canvas.ts` (`onPointerDown`), `src/app/editor/editor-store.ts` (`placeLabel`) |
| Select label | **Select label**, then press on a label to select the topmost one (within 4 screen pixels); its text and style load into the label controls and also become the defaults for the next Add label. Drag to move it (clamped to the map), one undo step per drag that moved; a press on empty map deselects. The drag also ends on pointer cancel, leaving the canvas, leaving the window, New and Open (dropped silently for New and Open) | `src/app/editor/map-canvas/map-canvas.ts` (`onPointerDown`, `onPointerMove`, `stopInteraction`), `src/app/editor/editor-store.ts` (`selectLabelAt`, `dragLabel`, `endLabelDrag`) |
| Erase label | **Erase label**, then press on a label: removes the topmost one under the pointer as one undo step | `src/app/editor/map-canvas/map-canvas.ts`, `src/app/editor/editor-store.ts` (`eraseLabelAt`) |
| Label text | Properties panel, label tools only: the **Label text** field (at most 100 characters). Enter or leaving the field (blur) commits it, typing alone does not; Escape reverts the field to the stored text. An Enter or Escape that belongs to an IME composition (CJK input and similar) is left to the composition and neither commits nor reverts. Switching away from the browser window (for example alt-tab) does not commit: the edit stays pending in the field, which gets focus back with the window. Surrounding spaces are trimmed. With a label selected under Select label a commit edits that label as one undo step and an empty text is rejected (the field shows the label's text again); without a selection it sets the text for new labels, and an empty text leaves the field empty so Add label places nothing. Text is typed only here: there is no in-canvas or double-click text editing (owner decision) | `src/app/editor/label-properties/label-properties.ts`, `src/app/editor/label-properties/label-properties.html`, `src/app/editor/label-properties/label-properties.scss`, `src/app/editor/editor-store.ts` (`setLabelText`, `labelText`) |
| Label style controls | Properties panel, label tools only: **Size** (8–256, step 1), **Font** (Serif, Sans-serif and the six N1 families), **Bold**, **Italic**, **Colour** swatches (C2: native radios in `fieldset#label-color`, catalog order Ink, Sepia, Red, Blue, Green, White; accessible names and tooltips, fill and halo rings, yellow checked ring and check mark; keyboard arrow selection; catalog colours in every theme), **Background** (K1: None, Halo, Ribbon, Scroll, Plaque; banners disabled for curves), **Letter spacing** (0–64, step 1) and **Curve** (`#label-curve`, −180 to 180 degrees, step 1, default 0; positive arches ends down, negative up). Applying a curve clears a banner as described above. Numbers are rounded and clamped; unusable entries revert. Each real change is one selected-label undo step, otherwise a placement preference; no-op values add no step. New and Open keep placement preferences, focused controls block editor shortcuts, and Size replaces canvas resize handles. | `src/app/editor/label-properties/label-properties.ts`, `.html`, `.scss`; `src/app/editor/editor-store.ts` (label setters); `src/app/map/labels.ts` |
| Label status line | Properties panel, label tools only: a `role="status"` line (`data-testid="label-message"`) reading `Label not placed: enter a label text first.` or `Label not placed: the map already has 2000 labels.`; cleared by a successful placement, any tool change, New and Open | `src/app/editor/label-properties/label-properties.html`, `src/app/editor/editor-store.ts` (`labelMessage`) |
| Label layer | The map canvas draws the project's labels above the symbols in array order, following pan and zoom, through the same `drawLabels` as Export PNG; the selected label gets a dashed outline of its box whose line keeps its screen size; for a curved label (C1) the outline follows the curved text (`labelOutline`) instead of the straight box. The outline is on screen only. Redrawn on every label change and on New/Open, so labels from an opened file appear on the canvas | `src/app/editor/map-canvas/map-canvas.ts` (labels group in the Konva items layer, `drawLabelLayer`), `src/app/map/label-render.ts` (`drawLabels`), `src/app/map/label-geometry.ts` (`labelBounds`, `labelArc`, `labelOutline`) |
| Blur-before-press | Before the canvas acts on a press (any press that paints, places, selects, erases or pans), it blurs a focused text, number, select or checkbox field, so a pending edit commits first: typed text is never lost, Add label uses the text just typed, and with Select label the pending text goes to the previously selected label before the new selection or drag starts. Presses that are ignored (right button, a second pointer) do not blur. Clicking **Undo** with an uncommitted edit also commits it first (the field loses focus), so that Undo then reverts it | `src/app/editor/map-canvas/map-canvas.ts` (`blurTypingFocus`), `src/app/editor/shortcuts.ts` (`isTypingTarget`) |
| Delete / Backspace for labels | With Select label active and a label selected, Delete or Backspace deletes it as one undo step (a selected symbol, then a selected path, is tried first). Ignored with Ctrl, Meta or Alt held and while focus is in a text or number field, select or checkbox (also for undo and redo) | `src/app/editor/map-editor/map-editor.ts` (`onKeydown`), `src/app/editor/shortcuts.ts`, `src/app/editor/editor-store.ts` (`deleteSelectedLabel`) |
| Label undo/redo | Placing, moving, restyling, erasing and deleting labels share the one undo/redo history with strokes, symbols and paths, capped together at 100 steps; undo and redo end an open label drag first and clear the label selection | `src/app/map/project-history.ts`, `src/app/editor/editor-store.ts` (`undo`, `redo`, `labelsChanged`) |
| Labels in project files and PNG export | Save writes the labels, Open loads them (now also shown on the canvas), and Export PNG draws them on top of the symbols; the selection outline is never exported | `src/app/map/project-file.ts`, `src/app/editor/png-export.ts`, `src/app/map/label-render.ts` |
| Generate… | **Generate…** button in the menu bar, after **Export PNG** and **Export…** (X1) and before **Undo**. Always enabled, also while a generation runs. Opens the **Generate map** dialog; pressing it again while the dialog is open does nothing more (S5b) | `src/app/editor/toolbar/toolbar.html`, `src/app/editor/toolbar/toolbar.ts` (`onGenerateClosed`), `src/app/editor/editor-store.ts` (`openGenerateDialog`, `generateDialogOpen`) |
| Generate map dialog | A modal `role="dialog"` (`aria-modal="true"`, labelled by its **Generate map** heading) with a full-viewport backdrop (`data-testid="generate-backdrop"`, fixed positioning, above the map canvas). It is rendered by the Toolbar after the Properties panel, only while it is open, outside the menu bar, the Tools strip, the Properties panel and the map canvas. Clicking the backdrop does not close it. It has no `<form>` and no `<dialog>` element (S5b) | `src/app/editor/generate-dialog/generate-dialog.ts`, `src/app/editor/generate-dialog/generate-dialog.html`, `src/app/editor/generate-dialog/generate-dialog.scss`, `src/app/editor/toolbar/toolbar.html` |
| Generate: Style | **Style** select in the dialog: Continents (default), Islands, Archipelago, Pangaea, in `LANDMASS_STYLE_CATALOG` order. Kept while the editor is open (also across Close, New and Open); not saved in files (S5b) | `src/app/editor/generate-dialog/generate-dialog.html`, `src/app/editor/editor-store.ts` (`generationStyle`, `setGenerationStyle`), `src/app/map/generation-options.ts` |
| Generate: Mountain style (S7) | Labelled native select with **Classic** (default), **Blended**, **Sketched**, **3D** and **3D outlined** (`'3d-outlined'`). Selecting alone does not edit the map. Remembered across reopening, New and Open for the editor lifetime; not serialized. Disabled during confirmation and generation; captured at Generate, including after confirmation. Blended changes only generated kinds: Mountain to Blended peak, Mountain trio/range to Blended range, Hill to Foothills. Sketched maps Mountain to Sketched peak, Mountain trio/range to Sketched range, Hill to Sketched ridge. Snowy peak stays unchanged in those styles; Shaded peak is manual-only. 3D maps Mountain to 3D peak, Snowy peak to 3D snowy peak, Mountain trio/range to 3D mountain range, Hill to 3D hill and Foothills to 3D foothills; settlement clearings and generated resources treat the 3D kinds like the mountains and hills they replace, so nothing else changes. 3D outlined maps the same kinds to the outlined twins (3D peak (outlined) and so on), otherwise equal to 3D; with Symbols 3D on, a stored 3D outlined acts as 3D, so the switch always gives the blended kinds. No change to rasters, positions, scales, order, spacing or limits. Decorations off adds none; Keep existing preserves retained kinds | `src/app/editor/generate-dialog/`, `src/app/editor/editor-store.ts`, `src/app/map/generation-options.ts`, `src/app/map/landmass.ts` |
| Generate: Land amount | **Land amount** slider plus the **Land amount value** number box, kept in sync: the share of the map that becomes non-Sea, 0.1–0.7, step 0.05, default 0.4. The slider commits while dragging, the number box on change (and at the Generate press); values are snapped to the step and clamped through `normalizeLandAmount`, blank or non-numeric entries revert. Kept while the editor is open; not saved in files (S5b) | `src/app/editor/generate-dialog/generate-dialog.ts` (`onLandAmount`), `src/app/editor/editor-store.ts` (`generationLandAmount`, `setGenerationLandAmount`), `src/app/map/generation-options.ts` (`normalizeLandAmount`) |
| Generate: Seed | **Seed** number field (an integer 0–4294967295, step 1) and the **New seed** button. Every opening of the dialog shows a fresh random seed, also while a generation is pending; **New seed** picks another. Typed values are rounded and clamped through `normalizeSeed` on change and at the Generate press; blank or non-numeric entries revert. After a generation the field still shows the seed that was used. The seed is not saved in the project file (S5b) | `src/app/editor/generate-dialog/generate-dialog.ts` (`seed`, `newSeed`), `src/app/editor/seed-source.ts` (`SeedSource`, `randomSeed`), `src/app/map/generation-options.ts` (`normalizeSeed`) |
| Generate: Decorations | **Decorations** checkbox, on by default, with the hint *Auto-place biome decorations and a few symbols in open seas*. Snow uses mostly Snowy peak with some Mountain; Hills mostly Hill with some Mountain; Rocks uses Mountain, Mountain trio and occasional Mountain range. Forest mixes Conifer, Deciduous, Conifer group, Deciduous group and occasional Dead tree; Swamp has occasional Dead tree. Sand/Desert adds sparse Desert bush and rare Oasis (S4, policy below); other Land biomes stay undecorated. Open Sea may receive up to five Ship, Sailing ship, Big fish or Whirlpool symbols, at least 48 map units from Land cell centres, never on Water lakes. All centres are at least 24 units apart; at most **3000 decorations per generation**, subject to the separate **10000 project-symbol limit** and remaining capacity when Keep existing is on. Off adds no decorations. Kept while the editor is open | `src/app/editor/generate-dialog/generate-dialog.html`, `src/app/editor/editor-store.ts` (`generationDecorate`, `setGenerationDecorate`), `src/app/map/landmass.ts`, `src/app/map/landmass-decoration-policy.ts` |
| Generate: Extras | **Extras** fieldset after Decorations, for Classic and World: **Symbols** (2D/3D, first control, fresh default 2D, remembered and restored from presets and *Use this map's settings*; older options restore 2D) sends `symbols3d: true` only for 3D; after the whole generation every generated symbol whose kind is in the single `ISO_KIND_OF` map (`symbol-categories.ts`: mountains, ranges, trios, snowy peaks, hills, foothills and their blended/shaded/sketched/flat variants, trees, settlements by size class, castle/bastion/tower, ruins/temple/cave/mine/bridge/oasis, ship/sailing ship, cloud) becomes its `iso-` kind, every other output unchanged; markers, creatures, dead/jungle/palm trees, bushes, fog, big fish and whirlpools stay; a generated 3D oasis counts toward the oasis quota; validation rejects non-boolean `symbols3d`. While 3D, Mountain style, Tree style and Settlement style are disabled with the hint *Set by Symbols: 3D* and keep their stored values. **Cliffs** (None/Few/Some/Many), **Wilds** (None/Light/Heavy), **Tree style** (Classic/Flat/3D) and **Sea creatures** (checkbox). Fresh-editor defaults Some, Light, Classic and on; remembered for the store's lifetime like the other controls and restored from presets and *Use this map's settings* (options without them restore None/None/Classic/off). The dialog sends a key only when it differs from the absent behaviour (`none`/`classic`/`false`). Cliffs: smooth `kind: 'cliff'` paths, width 14, ≥3 points, 60–260 units, coastal runs in the high share of coastal Land (drop to the sea) and inland escarpments at Hills/Rocks edges (drop to the lower side); ≥3 cells from generated rivers and roads, ≥4 cells from settlement sites, inside the map; about 2–4/5–8/9–14 per 1024 × 768, scaled with area (at least 1 when any candidate exists), after rivers and roads in `MAX_PATHS`. Wilds: noise patches with codes 1/2/3 on ≈10% (Light) or ≈25% (Heavy) of Land, never on Snow, Sea or Water; replace earlier Wilds in the same undo step. Flat and 3D trees remap Conifer, Conifer group, Deciduous and Deciduous group to the flat banner kinds or the 3D kinds in place. Sea creatures: 1–3 Sea serpents/Sea snakes, ≥6 cells from non-Sea and the frame and ≥48 units from other symbols, only with Decorations on. **Resources** (None/Few/Some/Many, default Some) with **Resource placement** (Whole map/Near settlements, default Whole map, disabled while Resources is None): see *Resources layer*; a locked Resources layer blocks a generation that adds resources. **Crests** (Off/Cities/Regions, default Cities): see *Crests layer*; a locked Crests layer blocks a generation that adds crests. Each extra has its own seed salt, so no other output changes; absent keys give byte-identical output. A locked Paths layer skips cliffs (message *Cliffs were not generated: the Paths layer is locked.*) and keeps existing paths; Land locks block as before; sea creatures and tree remaps follow Decorations and the Symbols lock | `src/app/editor/generate-dialog/`, `src/app/editor/editor-store.ts`, `src/app/map/generation-options.ts`, `src/app/map/landmass.ts`, `src/app/map/generated-cliffs.ts`, `src/app/map/generated-wilds.ts`, `src/app/map/generated-sea-creatures.ts`, `src/app/editor/generation-result.ts` |
| Generate: Keep existing symbols, paths, labels and regions | **Keep existing symbols, paths, labels and regions** (`#generate-keep`) after Decorations, **off by default**. Remembered across Close, New, Open, Undo and Redo, not saved; disabled during generation/confirmation. Generate or Replace terrain captures the choice once, so later changes do not affect that request or confirmation | `src/app/editor/generate-dialog/generate-dialog.html`, `src/app/editor/generate-dialog/generate-dialog.ts` (`onKeepExisting`), `src/app/editor/editor-store.ts` (`GenerateKeepChoice`) |
| Generate: Generate button | **Generate** runs the Web Worker and replaces terrain/biomes in one undo step. Keep existing off removes all symbols, paths, labels and regions present at apply time, then adds decorations; Undo restores exact values/order and Redo removes them again. Keep existing on retains items and appends decorations. During **Generating…**, generation controls are disabled and focus moves to Close. The dialog stays open after completion with controls re-enabled | `src/app/editor/generate-dialog/generate-dialog.ts` (`generate`), `src/app/editor/editor-store.ts` (`generateMapFromDialog`, `generating`) |
| Generate: confirmation | **Replace terrain** runs with the captured options/keep choice; **Back** changes nothing and focuses Generate; Escape closes without generating. Keep off asks for painted terrain or any item, including a region alone: *Replace the terrain and biomes of this map? Symbols, paths, labels and regions are removed too. Undo restores the previous map.* Keep on asks for painted terrain: *Replace the terrain and biomes of this map? Symbols, paths, labels and regions are kept. Undo restores the previous terrain.* Keep-off skips only immediately after its own keep-off generation; keep-on skips after any dialog generation. Other edits, Undo, Redo, New and Open reset the skip markers. No window confirmation or alert is used | `src/app/editor/generate-dialog/generate-dialog.ts` (`pendingConfirm`, `confirmText`, `confirmReplace`, `back`), `src/app/map/map-content.ts`, `src/app/editor/editor-store.ts` (`dialogGenerationOnTop`, `dialogGenerationClearedOnTop`) |
| Generate: status line | One `role="status"` line in the dialog (never `role="alert"`): the store message when there is one (`Map not generated: the generator failed.`, `Map not generated: the generator returned an invalid result.`, `Map not generated: <reason>`, `Map generated without some decorations: the map already has 10000 symbols.`), otherwise **Map generated.** after a dialog generation was applied. The success note is cleared when the dialog opens, when a new request starts, and by New and Open (S5b) | `src/app/editor/generate-dialog/generate-dialog.html`, `src/app/editor/editor-store.ts` (`generationMessage`, `dialogGenerationApplied`) |
| Generate: Close, Escape and focus | **Close**, the mouse-only **×** button in the heading (*Close dialog*, `tabindex="-1"`) and **Escape** close the dialog and return focus to **Generate…**. Closing after dispatch does not cancel: same-size results remain undoable; changed-size results install a fresh document only if the source and its persisted revision still match. Reopening while pending shows disabled *Generating…* controls. Opening focuses Style (or the first enabled control while pending); Tab and Shift+Tab wrap and skip disabled controls. New cannot stack with Generate. Open can replace its source and make a pending request stale (Z1) | `src/app/editor/generate-dialog/generate-dialog.ts`, `src/app/editor/toolbar/toolbar.ts`, `src/app/editor/editor-store.ts` |
| Modal guard | While the Generate dialog is open no editor shortcut acts, wherever the focus is: Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl+Y, Delete, Backspace, Enter (finish path) and Escape (cancel path; it only closes the dialog). The canvas ignores presses, wheel zoom and Space-pan while it is open, and the backdrop covers it (S5b) | `src/app/editor/map-editor/map-editor.ts` (`onKeydown`), `src/app/editor/map-canvas/map-canvas.ts` (`onKeydown`, `onPointerDown`, `onWheel`), `src/app/editor/generate-dialog/generate-dialog.scss` |
| Generation on the canvas | An applied generation reaches the canvas through the existing streams: `regionChanged` once with the whole map and `symbolsChanged` once when decorations were added or symbols removed; a keep-off dialog generation also fires `pathsChanged` once when paths were removed and `labelsChanged` once when labels were removed (the same on its Undo and Redo, S5d). The coastline follows through the same `regionChanged` (S5b; smooth coastlines since S5c, see *Coastline rendering*) | `src/app/editor/editor-store.ts` (`applyGeneration`), `src/app/editor/map-canvas/map-canvas.ts` |
| Coastline rendering (S5c) | Always on, no control or toggle. Every boundary between Land and non-Land (Sea, Water or an unknown code), including the sea coast, inland lakes and painted water, is drawn as a smooth edge with a thin ink outline (INK `#2b2118`, 1.5 map units wide, round joins and caps, scaling with the zoom like path widths); closed loops stay closed. Sea/Water edges stay as cells; neither they nor biome borders are outlined. **Biome borders (D5)**: the borders between Land colour classes (Grass/Plains, Sand/Desert, Rocks, Forest, Snow, Swamp, Hills; None and unknown codes share the Land colour) are drawn as smooth regions over the raster, in every theme, so they show no cell steps at any zoom (see *Smooth biome borders (D5)* below). **Saddles**: Land is 8-connected, so two Land cells touching only at a corner are joined by a narrow land bridge and the two non-Land cells on the other diagonal stay outside. **Frame**: cells beyond the frame count as copies of the nearest edge cell, so a coast that reaches the frame is an open outline ending exactly on the frame, Land along the frame fills up to it and no ink runs along the frame. **Fills**: the smoothed edge passes through the fringe cells (cells with an opposite-class in-map 8-neighbour); the part of a Land fringe cell outside the smoothed land is painted in the colour of its first non-Land neighbour, and the part of a non-Land fringe cell inside the smoothed land first in the colour (`cellColor`) of its first Land neighbour, which since D5 the smooth biome fills cover wherever the map has a biome border (the land side then shows the biome colours up to the outline, without cell squares; a map whose land has one class keeps exactly the pre-D5 drawing), checking the in-map neighbours in the order up, left, right, down, up-left, up-right, down-left, down-right (so for a Land cell Water wins over Sea only when it is the first non-Land neighbour). **Layer order**: terrain raster, coastline, paths, symbols, labels. **Updates**: at most once per animation frame on `regionChanged` (painting, undo, redo, generation), and at once on `projectReplaced` (New, Open); on grids above 262144 cells (maps larger than 2048 x 2048) a stroke keeps the previous coastline while it paints and rebuilds it once on the frame after the stroke ends (D3b); pan, zoom and resize reuse the cached geometry. **Cap (D3b)**: above 262144 coastal cells the canvas and every export draw the raster only (see *P1 notes for coastlines*). **Export PNG** draws the same coastline after the terrain and before the paths at 1 pixel per map unit; if it cannot be drawn the message ends with `the coastline could not be drawn.` An all-Sea map (or any map without a Land/non-Land boundary) draws no coastline | `src/app/map/coastline.ts` (`buildCoastline`), `src/app/map/coastline-render.ts` (`drawCoastline`), `src/app/editor/frame-throttle.ts`, `src/app/editor/coastline-schedule.ts`, `src/app/map/coastline-cap.ts`, `src/app/editor/map-canvas/map-canvas.ts` (coastline layer), `src/app/editor/png-export.ts` |
| Theme (T1/TH2) | **Theme** select (`select#map-theme`, labelled with a native `<label for="map-theme">`) in the menu bar, after the menu actions. Ordered choices: **Coloured** (default, unchanged flat catalog colours), **Parchment** (warm tan land and biomes, blue-grey sea and water, sepia ink `#3b2a1a`), **Parchment (tinted)** (the same ground with selective muted symbol, region and label paints; see TH2 under Symbols), **Monochrome** (greyscale terrain and biomes, black ink `#000000`). Parchment paths use sepia road ink, river `#5f7f96` and sea route `#4a5e70`; tinted Parchment changes inherited river paint to `#526f68`. Monochrome uses black roads, sea routes `#404040` and rivers `#808080`. Parchment uses TH1 sepia ink art with hatched trees and mountains; Monochrome replaces INK with black and turns other symbol colours into Rec. 601 luminance grey. Label colours stay unchanged except TH2 Red, Blue and Green text. Selection and draft highlights, brush swatches and palette thumbnails retain the existing preview policy, including theme-aware Markers. Shared pure painters draw the same theme in the canvas and exports. Switching redraws raster, coastline, paths with drafts, symbols and labels immediately and marks the document unsaved. Save records `settings.theme`; New starts in Coloured and Open restores the file's theme. A theme change is **not** an undo step and preserves selection, drafts, tool, view, history and Generate markers. Focused theme selection blocks editor shortcuts; a canvas press blurs it first | `src/app/map/themes.ts`, `src/app/editor/toolbar/toolbar.html`, `src/app/editor/toolbar/toolbar.ts`, `src/app/editor/editor-store.ts`, `src/app/editor/map-canvas/map-canvas.ts`, `src/app/editor/png-export.ts`, `src/app/map/raster-renderer.ts`, `src/app/map/coastline.ts`, `src/app/map/coastline-render.ts`, `src/app/map/path-render.ts`, `src/app/map/region-render.ts`, `src/app/map/label-render.ts`, `src/app/map/symbol-render.ts`, `src/app/map/parchment-symbol-art.ts`, `src/app/map/project-file.ts` |
| Paper look (T2) | Activated by the **Theme** select: on in **Parchment** and in its grey **Monochrome** version, off in **Coloured**, which stays exactly as in T1 (same raster, coastline and PNG calls). Procedural and deterministic, with no image, texture or font files and nothing copied from the reference tool. **Grain**: fine 1 x 1 unit speckles in a 256-unit tile anchored at the map origin (one candidate per 2 x 2 square, about 35 % present, fixed seed through `hash2`), opacities 0.05, 0.08 and 0.11 (mean about 0.08, never above 0.15), warm dark brown `#5a4630` on Parchment and neutral grey `#4d4d4d` on Monochrome; it depends only on the theme, so it is the same on land, sea and water and never moves when painting; it repeats every 256 units. **Inner shading**: on the land side of every coastline (sea coasts and lake shores), four nested strokes (12, 9, 6 and 3 units deep, about 0.102 opacity each) clipped to the smoothed land; since D4 they follow shading-only lines (`PaperLook.shadingLines`, `buildShadingLines` in `shading-lines.ts`) instead of the outline contours: every outline contour resampled every 2 units of arc length, smoothed with 3 moving-average passes of radius 2 samples (open lines keep their exact frame endpoints, closed lines wrap), each point kept within 1.5 units of the outline, and contours under 32 vertices (one- and two-cell islands and lakes) used as they are, so the band's inland edge and opacity steps no longer show cell-sized cusps on diagonal and curved coasts; the ink outline stays the Chaikin-2 contour (D4 assumptions: B1 same four strokes, only the followed geometry changes; B2 `buildPaperLook` takes the just-built coastline as an optional 4th argument so the canvas and exports build it once; B3 contours under 32 vertices are not smoothed; B4 the band edge may sit up to 1.5 units off its nominal reach at capes, bays and narrow features; B5 the inside fringe fills and the stepped raster are unchanged), so the band is 0.35 at the coast in the theme ink (Parchment `#3b2a1a`, Monochrome `#000000`), steps down inland and is 0 from 12 units in; butt caps, so no band runs along the map frame. **Ripples**: lines of equal distance to the nearest Land cell centre at 8, 16 and 24 units, 0.6 units wide, solid, in the theme sea-route colour (Parchment `#4a5e70`, Monochrome `#404040`) at opacities 0.55, 0.35 and 0.18; they merge between nearby coasts and disappear in narrow straits and small lakes. **Order** (canvas and PNG): terrain raster, coastline fringe fills, smooth biome fills (D5), grain or imported textures, inner shading, ripples, coastline ink outline, paths, symbols, labels; everything is clipped to the map, and selection highlights stay on screen only. **Updates**: the paper look is rebuilt with the coastline, at most once per animation frame after terrain changes and at once on a theme change, New or Open; pan, zoom, resize and symbol, path or label edits reuse it. The canvas draws the grain from a 256 x 256 pattern tile (rendered once per theme with the pure grain drawing, one `fillRect` per frame); Export PNG draws the same speckles directly at 1 px per unit, so they match in content, not pixel for pixel at high zoom. If the paper texture cannot be drawn during Export PNG the message ends with `the paper texture could not be drawn.`; failures inside the coastline drawing (shading, ripples, outline) keep `the coastline could not be drawn.` | `src/app/map/contour-geometry.ts`, `src/app/map/distance-field.ts`, `src/app/map/paper-look.ts`, `src/app/map/shading-lines.ts` (D4), `src/app/map/paper-look-render.ts`, `src/app/map/coastline-render.ts` (`drawCoastline` 4th and 5th arguments), `src/app/editor/map-canvas/map-canvas.ts` (`rebuildCoastline`, `rebuildGrainPattern`, `redrawWholeMap`), `src/app/editor/png-export.ts` |
| Border frame (T3) | **Border frame** checkbox (`input[type=checkbox]#map-frame`, labelled with a native `<label for="map-frame">`) in the menu bar, right after the **Theme** select. One of the two *map decorations (border frame, compass rose)*, not to be confused with the generator's decorations (auto-placed mountains and trees). Off for New maps and for every file saved before T3. Drawn **inside** the map edge, so the map size, canvas extent, PNG size and coordinates do not change: a margin band of depth m = 0.03 × min(width, height) (not rounded) filled with the theme's Land colour, with the T2 paper grain on it in Parchment and Monochrome (none in Coloured), then a heavier outer line (width min(4, m / 4), flush with the map edge) and a thin inner line (width min(1.5, m / 10), at the inner edge of the band) in the theme ink. The inner line reaches its full 1.5 units from a smaller side of 500 units, and the outer line its full 4 units from about 534 units (533⅓); a 512-unit map draws 3.84 and 1.5. The margin paper covers the terrain, coastline, paths, symbols and compass inside the band; labels draw above it, so a title can sit in the margin; the two lines are drawn above everything. Works in every theme. Saved as `settings.borderFrame` (see *Project file format*). A toggle is **not** an undo step: Undo and Redo never change it, and it touches no selection, draft, tool, view or Generate marker. While the checkbox has focus editor shortcuts and Space-pan do not act (it is a typing target). If it cannot be drawn during Export PNG the message ends with `the border frame could not be drawn.` (also for a margin grain failure) | `src/app/map/map-decorations.ts`, `src/app/map/map-decorations-render.ts` (`drawFrameMargin`, `drawFrameLines`), `src/app/editor/toolbar/toolbar.html`, `src/app/editor/toolbar/toolbar.ts` (`onBorderFrameChange`), `src/app/editor/editor-store.ts` (`MapDecorationsChoice`: `borderFrame`, `setBorderFrame`, `decorationsChanged`), `src/app/editor/map-canvas/map-canvas.ts` (`onDecorationsChanged`, `drawDecorationLayer`, `drawFrameLayer`), `src/app/editor/png-export.ts`, `src/app/map/project-file.ts` |
| Compass rose (T3) | **Compass rose** checkbox (`input[type=checkbox]#map-compass`, `<label for="map-compass">`) right after **Border frame**. Off for New maps and older files. An original eight-point rose: four long cardinal points (north up) and four shorter intercardinal points, each split into an ink half and a half in the theme Land colour, outlined in the theme ink, with a thin ring and a small bold serif **N** (the Serif label font family) above the north point; Monochrome draws only greys. Fixed in the bottom-right corner, not draggable and with no size control: diameter min(0.12 × min(width, height), 320) units, its right and bottom edges 0.02 × min(width, height) from the inner frame line when the border frame is on, or from the map edge when it is off. Drawn above the paths and symbols and below the margin paper and the labels. Saved as `settings.compassRose`. Not an undo step; a typing target while focused. Export PNG failure message: `the compass rose could not be drawn.` | `src/app/map/map-decorations.ts` (`compassLayout`), `src/app/map/map-decorations-render.ts` (`drawCompassRose`), `src/app/editor/toolbar/toolbar.html`, `src/app/editor/toolbar/toolbar.ts` (`onCompassRoseChange`), `src/app/editor/editor-store.ts` (`compassRose`, `setCompassRose`), `src/app/editor/map-canvas/map-canvas.ts`, `src/app/editor/png-export.ts`, `src/app/map/project-file.ts` |
| Import icons (A1) | **Import icons…** button in the Properties panel while **Place symbol** is active, under the Symbol palette (not in the menu bar). It opens a hidden multi-file picker (`input[type=file][multiple]`, accept `.png,.svg,image/png,image/svg+xml`, placed after the menu-bar Open input). Every chosen file is checked and imported in picker order; the input is then cleared, so the same file can be chosen again. Each accepted file becomes one icon `{id, name, data}` of the project: `name` is the file name without its last extension (trimmed, at most 100 characters, `Icon` when empty), `data` a base64 data URL of the exact file bytes. Identical files become separate icons. The first new icon becomes the active palette choice. Importing is **not** an undo step: Undo and Redo never add or remove icons. A rejected file changes nothing; its message appears in the menu-bar alert (see *Imported icons* under *Symbols*), the other files of the pick are still imported, and a fully successful import clears an earlier message. An import that finishes after New, Open or another project replacement is discarded; overlapping imports run in the order they started | `src/app/editor/toolbar/toolbar.html`, `src/app/editor/toolbar/toolbar.ts` (`openIconPicker`, `onIconsChosen`), `src/app/editor/icon-import.ts` (`IconImporter`, provided by the Toolbar), `src/app/editor/icon-images.ts`, `src/app/editor/icon-decoder.ts`, `src/app/map/assets.ts`, `src/app/map/svg-safety.ts`, `src/app/editor/editor-store.ts` (`IconChoice`: `icons`, `activeIconId`, `selectIcon`, `addIcons`) |
| Custom palette category (A1, S1) | **Custom** appears last on the category list only while this project has imported icons. Open it for one radio per icon in project order, with its name as accessible name and tooltip and an `<img src="data:…" alt="" aria-hidden="true">` preview (never inline SVG markup). Only the actual active choice is checked; an unrelated category has no checked radio. Choosing Custom retains the remembered built-in kind; choosing a built-in clears the custom choice. Accepted imports open Custom while Place symbol remains active; cancellation and all-rejected picks preserve navigation. Import remains available in every view. New/Open reset navigation and custom selection and show only the replacement project's icons | `src/app/editor/toolbar/toolbar.html`, `src/app/editor/toolbar/toolbar.scss`, `src/app/editor/editor-store.ts` (`selectIcon`, `selectSymbolKind`, `statusText`) |
| Imported icons on the map (A1) | With an icon active, a **Place symbol** press places a custom symbol that refers to the icon. It is selected, dragged, scaled (Symbol scale at placement), erased, deleted (Delete/Backspace), undone and redone exactly like a built-in symbol, and hit-tested and outlined in the same SYMBOL_DESIGN_SIZE × scale square. The icon image is fitted inside that square, keeping its aspect ratio, centred on the symbol point; themes never recolour it. The canvas draws an icon once its image is decoded and redraws the symbol layer then; Export PNG waits for every icon a placed symbol uses and reports `Could not export PNG: the icon "<name>" could not be drawn.` instead of skipping one | `src/app/map/symbol-render.ts` (`drawSymbol` 4th argument, `customSymbolBox`), `src/app/editor/map-canvas/map-canvas.ts` (`drawSymbolLayer`), `src/app/editor/png-export.ts` (`encode` 2nd argument), `src/app/editor/editor-store.ts` (`placeSymbol`) |
| Remove icon (A1) | **Remove icon** button in the Properties panel under Place symbol, directly after **Import icons…**, shown only while the project has imported icons. It removes the active Custom icon when no placed symbol and no undo or redo step refers to it. Disabled with a reason (tooltip and a visible text next to it, linked through `aria-describedby`) while a built-in kind is the choice (*Choose an imported icon in the Custom section to remove it.*) or the active icon is in use (*The icon "<name>" is used on the map or in the undo history, so it cannot be removed.*); enabled with the tooltip *Remove the icon "<name>" from the palette.* Removing is **not** an undo step, clears an earlier menu-bar message and returns the choice to the last built-in kind; no shortcut removes an icon | `src/app/editor/toolbar/toolbar.html`, `src/app/editor/toolbar/toolbar.ts` (`removal`, `removeTitle`, `removeReason`, `removeActiveIcon`), `src/app/editor/editor-store.ts` (`IconRemoval`: `activeIconRemoval`, `isIconInUse`, `removeIcon`), `src/app/map/project-history.ts` (`usesAsset`), `src/app/map/assets.ts` (`removeProjectAsset`) |
| Textures (A2) | **Textures** disclosure (`details.textures` with the summary **Textures**) at the end of the Properties panel, shown under every tool but only while the Theme is **Parchment** or **Monochrome** (absent in Coloured; textures saved in a project stay in it and come back with a paper theme). It starts closed and remembers open or closed for the editor session (not saved); pressing the summary toggles it. Open, it shows two groups, **Land texture** and **Sea and water texture** (`role="group"`), each with its state (the texture name, or **No texture**), a button **Import land texture…** / **Import sea and water texture…** that opens a hidden single-file picker (`input#texture-file-land` / `#texture-file-sea`, accept `.png,image/png`), and **Remove land texture** / **Remove sea and water texture**, disabled without a texture. Nothing was added to the menu bar. Importing a file for an area replaces that area's texture without confirmation; the other area is untouched. Importing and removing are **not** undo steps: Undo and Redo never change textures. A rejected file changes nothing and shows `Could not import texture "<file name>": <reason>.` in the menu-bar alert; a successful import or removal clears it. An import that finishes after New, Open or another project replacement is discarded. See *Imported textures (A2)* for the drawing, limits and messages | `src/app/editor/toolbar/toolbar.html`, `src/app/editor/toolbar/toolbar.ts` (`paperTheme`, `texturesOpen`, `toggleTextures`), `src/app/editor/texture-properties/` (`TextureProperties`, loaded lazily through `@defer`), `src/app/editor/texture-import.ts` (`TextureImporter`, provided by TextureProperties), `src/app/editor/texture-images.ts`, `src/app/editor/texture-greyscale.ts`, `src/app/editor/texture-patterns.ts`, `src/app/map/textures.ts`, `src/app/map/texture-render.ts`, `src/app/editor/editor-store.ts` (`TextureChoice`: `textures`, `setTexture`, `removeTexture`, `texturesChanged`), `src/app/editor/map-canvas/map-canvas.ts`, `src/app/editor/png-export.ts` (`encode` 3rd argument), `src/app/map/project-file.ts` |
| Layers list (L1) | **Layers** list (`section[aria-label="Layers"]` with the visible heading **Layers**) at the top of the left column, above the Tools strip and outside it, rendered by the Toolbar between the menu bar and the Tools strip (so it also comes first in tab order). One row per layer from top to bottom: **Labels**, **Symbols**, **Paths**, **Land**, **Water**. Each row has an eye button (a plain `button type="button"`, no `aria-pressed`, no checkbox) whose accessible name and tooltip say what a click does: **Hide Symbols** while shown, **Show Symbols** while hidden. The state is not shown by colour alone: the glyph changes from an open eye to a struck-through eye, and the row name is struck through and dimmed. All layers are visible on New and in files without hidden layers. A toggle is **not** an undo step (like the theme): undo and redo never change visibility, and a toggle never clears the redo stack. The menu bar is unchanged. See *Layers (L1)* below for what each layer holds and the rules | `src/app/editor/layer-list/` (`LayerList`), `src/app/editor/toolbar/toolbar.html`, `src/app/editor/map-editor/map-editor.scss` (the `layers` grid row), `src/app/map/layers.ts`, `src/app/editor/editor-store.ts` (`LayerVisibility`: `hiddenLayers`, `isLayerHidden`, `setLayerVisible`, `layersChanged`), `src/app/editor/tools.ts` (`toolLayer`), `src/app/editor/map-canvas/map-canvas.ts`, `src/app/editor/png-export.ts`, `src/app/map/raster-renderer.ts`, `src/app/map/coastline-render.ts` (`drawVisibleCoastline`), `src/app/map/project-file.ts` |
| Layer locks (L2) | A padlock button (`button type="button"`, no `aria-pressed`, no text, an `aria-hidden` SVG glyph) at the end of every Layers-list row, after the eye button. Its accessible name and tooltip say what a click does: **Lock Symbols** while unlocked, **Unlock Symbols** while locked; the glyph changes from an open to a closed padlock, so the state is not shown by colour alone. All layers are unlocked on New and in files without locks. A lock blocks every edit of its layer (see *Layer locks (L2)* below), Generate when it would change a locked layer, and adds a ` · <Layer> layer locked` status note. Locked items draw exactly as before, on the canvas and in Export PNG. Lock and visibility are independent. A toggle is **not** an undo step | `src/app/editor/layer-list/` (`LayerList.isLocked`, `toggleLock`), `src/app/map/layers.ts` (`projectLockedLayers`, `isProjectLayerLocked`, `setProjectLayerLocked`), `src/app/map/layer-locks.ts`, `src/app/editor/editor-store.ts` (`LayerLocking`: `lockedLayers`, `isLayerLocked`, `setLayerLocked`, `locksChanged`, `generationLockedLayers`; the gates; `paintSegment`; `runGeneration`), `src/app/editor/tools.ts` (`toolLockLayers`), `src/app/editor/generate-dialog/generate-dialog.ts`, `src/app/map/project-file.ts` |
| Layer order (L3) | Two buttons (`button type="button"`, no `aria-pressed`, no text, an `aria-hidden` chevron SVG) in each of the **Labels**, **Symbols** and **Paths** rows of the Layers list, between the name and the padlock: **Move <Layer> up** and **Move <Layer> down** (accessible name and tooltip). The rows show the item layers in the chosen order, then **Land** and **Water**, which never move and have no move buttons. The top row's *up* and the bottom item row's *down* are natively `disabled`. After a move the focus stays on the pressed button, or moves to the row's other move button when the pressed one became disabled. The top row is drawn last (in front) on the canvas and in Export PNG; see *Layer order (L3)* below. The default order Labels, Symbols, Paths is the pre-L3 look. A move is **not** an undo step, ends nothing (drags, drafts, strokes, selections, tool and status stay) and leaves hit-testing alone; hidden and locked states move with their layer, and hidden or locked layers can be moved | `src/app/editor/layer-list/` (`LayerList.rows`, `move`), `src/app/map/layer-order.ts`, `src/app/editor/editor-store.ts` (`LayerOrdering`: `layerOrder`, `moveLayer`, `layerOrderChanged`), `src/app/editor/map-canvas/map-canvas.ts` (`applyLayerOrder`), `src/app/editor/png-export.ts`, `src/app/map/project-file.ts` |
| Export dialog (X1) | **Export…** button (`button type="button"`, no `aria-pressed`) in the menu bar directly after **Export PNG** and before **Generate…**; always enabled, also while a generation runs. Opens the modal **Export map** dialog with **Format** (PNG or JPEG radios), **Quality** (slider plus number box, JPEG only), **Scale** (1x, 2x or 4x radios) with the output size, **Export**, **Close** and a status line. The choices are remembered while the editor is open and never saved; see *Export dialog (X1)* below. X2 adds **Layout** (**Single image** or **Tiles** radios), **Tile size** (2048 px or 4096 px, Tiles only), **8x** (Tiles only), the grid line and **Cancel**; see *Export dialog: tiles (X2)* below. X3 adds **SVG** to **Format** (`#export-format-svg`); with SVG chosen, Quality, Scale, Layout and Tile size are hidden behind a short hint; see *Export dialog: SVG (X3)* below. **Export PNG** keeps its one-click 1x PNG behaviour | `src/app/editor/toolbar/toolbar.html`, `src/app/editor/toolbar/toolbar.ts` (`onExportClosed`), `src/app/editor/export-dialog/` (`ExportDialog`), `src/app/editor/map-image-export.ts` (`MapImageExporter`), `src/app/editor/png-export.ts` (`encode` 4th argument), `src/app/map/export-options.ts`, `src/app/editor/editor-store.ts` (`ExportDialogState`, `ExportRunState`, `modalDialogOpen`; X2 `ExportTileChoice`, `ExportTileRunState`), `src/app/editor/tile-encoder.ts`, `src/app/map/export-tiles.ts`, `src/app/map/zip-store.ts` (X2), `src/app/map/export-format-choices.ts`, `src/app/map/svg-export.ts`, `src/app/map/svg-writer.ts`, `src/app/map/svg-recording-context.ts`, `src/app/editor/svg-encoder.ts` (X3), `src/app/editor/map-editor/map-editor.ts`, `src/app/editor/map-canvas/map-canvas.ts` |

Exactly one tool is active at a time. Its button in the Tools strip is highlighted and has `aria-pressed="true"`.
The editor is mounted in the App shell (`src/app/app.html`, `src/app/app.ts`).

## Map scale, Measure tool and grids

| Feature | Behaviour | Code |
|---|---|---|
| Map scale | `settings.mapScale = { distance, unit }`: the map's full width spans `distance` (0.001–1 000 000) `unit` (1–16 characters, trimmed). Edited in **Map details…** as *Map width represents [distance] [unit]* (commit on blur or Enter; a blank distance removes the key and the scale bar; a bad value is refused and the fields revert). Units per map pixel = distance / width. Marks the document dirty; not an undo step. | `src/app/map/map-scale.ts`, `src/app/editor/map-details-dialog/*`, `src/app/editor/editor-store.ts` (`MapScaleGridChoice`: `mapScale`, `setMapScale`) |
| Scale bar | `settings.scaleBar: true` (key only while true, only with a scale; a file with a bar and no scale opens without it). Menu-bar checkbox `#map-scale-bar`, disabled without a scale. Bottom-left, inset like the compass rose (inside the frame when it is on); a nice 1/2/5 × 10ⁿ length of 15–30 % of the map width (the nearest nice value when none fits), outlined with its left half filled, label `<value> <unit>` above it in the theme serif and ink. Not drawn when min(width, height) < 128. Export failure: `the scale bar could not be drawn.` | `src/app/map/map-scale.ts` (`niceScaleBarValue`, `scaleBarLayout`, `drawScaleBar`), `src/app/editor/toolbar/*` |
| Grid | `settings.grid = { shape: 'square' \| 'hex', size }`, size 16–1024 (whole map units, the centre-to-centre distance; the store and toolbar clamp, Open rejects out-of-range values). Menu-bar select `#map-grid` (None/Square/Hex) and size field `#map-grid-size` (shown while a grid is on; default 64). Origin at the top-left corner; hexes are flat-topped with the first centre on the corner. 1-unit theme-ink lines at 35 % opacity, clipped to the map (to the inside of the frame margin while the border frame is on). A detail map gets the parent scale for its area (distance × area width / parent width) and the grid size times the detail scale, clamped to 16–1024. Drawn after every item layer and before the scale bar, legend and frame lines, on the canvas (its own `grid` group in the items layer, never hidden by a layer toggle) and in every export (`drawMapLayers`, so PNG/JPEG, tiles and SVG). Export failure: `the grid could not be drawn.` | `src/app/map/map-grid.ts`, `src/app/editor/png-export.ts`, `src/app/editor/map-canvas/canvas-layer-plan.ts`, `src/app/editor/map-canvas/map-canvas.ts` |
| Measure tool | `ToolId 'measure'`, View group. Press–drag–release draws a dashed line on the overlay layer with the text at its end: `<d> <unit>` (at most 2 decimals) with a scale, else `<d> px`; the status line shows `Measure: <text>`. The measurement stays until the next press, Escape or a tool switch (and is dropped on New/Open). Never an undo step and never changes the document or its dirty flag. | `src/app/editor/tools.ts`, `src/app/editor/editor-store.ts` (`measurement`, `beginMeasure`, `extendMeasure`, `endMeasure`, `clearMeasurement`), `src/app/editor/map-canvas/map-canvas.ts`, `src/app/editor/map-editor/map-editor.ts` |

Project file: `mapScale`, `scaleBar` and `grid` are written after `compassRose`, only while set, and are
accepted in files of version 2 and later. Open rejects a bad value with `settings.mapScale ...`,
`settings.scaleBar must be a boolean` or `settings.grid ...` (for example
`settings.grid.shape must be one of square, hex`).

## Settlement data export

**Export settlements** (menu bar, after Detail map…) builds the document with the pure
`buildSettlementExport(project)` and downloads it as `JSON.stringify(doc, null, 2)` through
`FileDownload.download` with the name `projectFileName(name, 'json')` + `-settlements` before `.json`.
The same project always gives byte-identical files. With no settlements the file still downloads with
`settlements: []` and the banner says *No settlements on this map*; a failure shows
*Could not export settlements: <reason>.* The project file format and every other export are unchanged.

| Field | Meaning |
|---|---|
| `format`, `version` | `"fantasy-map-generator.settlements"`, `1` |
| `map` | `{ name, width, height, scale?, generation? }`; `scale` = `settings.mapScale` plus `unitsPerPixel` (distance / width) only when a scale exists; `generation` = a copy of `settings.generation` only when present |
| `nearbyRadius`, `coastRadius` | `128` and `24` map units |
| `settlements[]` | Built-in symbols of the `settlements`, `fortifications` and `markers` categories (custom icons and the pictogram markers excluded), in project symbol order |
| `id` | `"s<symbol index>"` (the index in `project.symbols`) |
| `kind`, `category` | Symbol kind and its category id |
| `sizeClass` | Only on 3D settlements: `hamlet`, `village`, `town`, `city`, `castle` or `port` (the size classes of World's 3D settlement style) |
| `name`, `nameSource` | Place-notes name (`"notes"`), else the text of the nearest label whose anchor is within 96 × symbol scale (`"label"`), else `null` / `null` |
| `description` | Place-notes description; omitted when empty |
| `x`, `y` | Symbol centre in map units, rounded to 0.1 |
| `terrain`, `biome` | Catalog ids of the cell under the point (clamped to the grid) |
| `coastal`, `nearWater` | Any Sea / Water cell whose rectangle lies within `coastRadius` |
| `nearbySymbols` | Counts by kind of the other built-in symbols whose centre is within `nearbyRadius`, keys sorted |
| `nearbyBiomes` | Share of Land cells within `nearbyRadius` by biome id, 3 decimals, keys sorted (`{}` without land) |
| `roads` | Road paths whose control-point polyline comes within `coastRadius` |

All radius checks are clipped to the map grid. The editor computes no building eligibility, slots, levels
or output: game systems (for example the building rules in a game's own docs) map these facts to their
rules, deriving resources such as Wheat, Stone, Wood or Iron — which have no symbols here — from
`nearbyBiomes` and `nearbySymbols`. Code: `src/app/map/settlement-export.ts`,
`src/app/editor/toolbar/toolbar.ts` (`exportSettlements`).

## Autosave and recovery

`Autosave` (`src/app/editor/autosave.ts`, provided and started by `MapEditor`) keeps one snapshot of an
unsaved document — `{ name, savedAt (ISO), text }`, where `text` is exactly `serializeProject(project)` —
in IndexedDB (`src/app/editor/autosave-storage.ts`: database `fmg-autosave`, store `snapshots`, key
`current`; injectable as `AUTOSAVE_STORAGE`). It writes 3 s after the last change of `documentRevision`,
and at most 30 s after the first unsaved change. The snapshot is deleted when the document becomes clean
(Save, or New/Open with no unsaved changes) and on Discard. On start a stored snapshot opens the modal
**Recover unsaved map?** dialog (`src/app/editor/recovery-dialog/`, counted in `modalDialogOpen`) with
**Restore** and **Discard**; nothing is written or deleted until the choice. Restore parses the text with
`parseProjectFile` and installs it with `EditorStore.restoreProject` as a dirty document; a failure shows
*The recovered map could not be restored: <reason>* in the message banner and deletes the snapshot.
Storage failures (no IndexedDB, quota, blocked) are swallowed: autosave becomes a no-op. The project
file format, Save/Open and undo history are unchanged.

## Core modules

These modules are pure TypeScript with no Angular, Konva or DOM dependency. All were added in S1a
except `space-pan.ts` (S2a), `project-file.ts` (S2b), `symbols.ts`, `symbol-art.ts` and
`symbol-render.ts` (S3a), `project-history.ts` (S3b), and `paths.ts`, `path-geometry.ts` and
`path-render.ts` (S4a1), `labels.ts`, `label-geometry.ts` and
`label-render.ts` (S4b1), and `prng.ts`, `noise.ts`, `generation-options.ts` and
`landmass.ts` (S5a1), and `coastline.ts` and `coastline-render.ts` (S5c), and `themes.ts` (T1), and
`contour-geometry.ts`, `distance-field.ts`, `paper-look.ts` and `paper-look-render.ts` (T2), and
`map-decorations.ts` and `map-decorations-render.ts` (T3), and `base64.ts`, `svg-safety.ts` and
`assets.ts` (A1), and `textures.ts` and `texture-render.ts` (A2), and `layers.ts` (L1), and `layer-locks.ts` (L2), and `layer-order.ts` (L3). The A1 editor-layer modules
`icon-decoder.ts`, `icon-images.ts` and `icon-import.ts` and the A2 editor-layer modules `texture-images.ts`,
`texture-greyscale.ts`, `texture-patterns.ts`, `texture-import.ts` and `texture-properties/` under
`src/app/editor/` are listed at the end of the table; they are the only icon and texture code that uses the DOM.

| Path | What it does | Status |
| --- | --- | --- |
| `src/app/map/catalog.ts` | Terrain codes (Sea, Water, Land) and biome codes (None, Grass/Plains, Sand/Desert, Rocks, Forest, Snow, Swamp, Hills), with ids, labels and colours. | active (used by `tools.ts`, the toolbar colour swatches and the renderer) |
| `src/app/map/map-project.ts` | Versioned map project model: terrain and biome rasters, a typed `symbols` slot of `PlacedSymbol` `{kind, x, y, scale}` entries (empty in a new map), a typed `paths` slot of `PlacedPath` `{kind, width, points}` entries (empty in a new map), a typed `labels` slot of `PlacedLabel` `{text, x, y, size, font, bold, italic, color, halo, letterSpacing}` entries (S4b1; empty in a new map) and settings; `createMapProject`, `CellRect`, `unionRect`. | active (used by `editor-store.ts`; symbols and paths are edited in the UI) |
| `src/app/map/coordinates.ts` | Map coordinate system (top-left origin) and pan/zoom math: screen↔map conversion, zoom clamping, zoom at cursor, fit to view, cell index, coordinate readout text. | active (used by `editor-store.ts` and `map-canvas.ts`) |
| `src/app/map/brush.ts` | Brush types, brush radius normalization, paint rules and gap-free stroke rasterization clipped to the map. | active (used by `editor-store.ts`) |
| `src/app/map/history.ts` | Per-stroke diff recording (`StrokeRecorder`, `EditPatch`, `applyPatch`). | active (`StrokeRecorder` used by `editor-store.ts`, `applyPatch` by `project-history.ts`) |
| `src/app/map/project-history.ts` | `ProjectHistory`: one bounded undo/redo history (`MAX_HISTORY` 100 entries and, since D2, `MAX_HISTORY_BYTES` 256 MiB of estimated memory from `historyEntryBytes`, oldest dropped first, newest always kept; `new ProjectHistory(maxEntries?, maxBytes?)`, `historyBytes`) for stroke entries, symbol add, move and delete entries, (S4a1) path add, delete and edit entries and (S4b1) label add, delete and edit entries (`HistoryEntry`), returning a `HistoryEffect` (a redrawn region, a symbols change, a paths change or a labels change). Entries hold deep copies; undoing or redoing a path or label edit replaces the element with a fresh copy. | active for strokes, symbols, paths and labels (used by `editor-store.ts`, which routes each effect to `regionChanged`, `symbolsChanged`, `pathsChanged` or (S4b1) `labelsChanged`, declared in the exported `LabelStreams` interface); label entries are active too (S4b2b) |
| `src/app/map/raster-renderer.ts` | Raster colour renderer that writes cell colours into a pixel buffer, with dirty-region updates; `renderMapImage` (S2b) renders the whole map at 1 pixel per map unit with sharp 4 × 4 cells for PNG export. | active (used by `map-canvas.ts` and `png-export.ts`) |
| `src/app/editor/terrain-mask-canvas.ts` (D2, editor layer) | `TerrainMaskAllocator` (`allocate(project, area)`, `release(mask)`, `fail(area, mask)`, `reset()`), `terrainMaskMessage(area, error)`, `TerrainMaskBuffer`, `TerrainMaskAllocation`: allocates the grey mask canvas of a hidden Land or Water area without throwing; see *Hidden terrain mask failures (D2)*. No Konva, no Angular. | active (used by `map-canvas.ts`) |
| `src/app/editor/map-canvas/canvas-layer-plan.ts` (D3a, editor layer) | `MAX_CANVAS_LAYERS` (5), `CanvasLayerId`, `ItemGroupId`, `CanvasContent`, `CanvasLayerPlanEntry`, `canvasLayerPlan(order)` (the four canvas layers bottom to top with their image-smoothing flag and contents), `itemGroupOrder(order)` (`[...itemDrawSteps(order), 'frame']`), `CanvasChange`, `CanvasRedraw`, `canvasRedrawTargets(change)` (the layers each kind of change redraws now and once per frame). Pure: no Konva, DOM or Angular; fresh arrays on every call. | active (used by `map-canvas.ts`) |
| `src/app/map/raster-display.ts` (D1) | `rasterDisplay(project)` returning `{imageWidth, imageHeight, clip, cropped}`: the canvas raster image is `columns × CELL_SIZE` by `rows × CELL_SIZE` map units (one offscreen pixel per 4 × 4 cell), `clip` is the map rectangle `{x: 0, y: 0, width, height}`, and `cropped` is true when the image differs from the map. Pure. | active (used by `map-canvas.ts`) |
| `src/app/map/project-file.ts` | Strict, versioned JSON project files: `serializeProject`, `parseProjectFile` (validates untrusted files, including symbols, paths and (S4b1) labels, and never throws) and `projectFileName` (safe download names). | active (used by `toolbar.ts`; paths drawn in the editor are saved and opened) |
| `src/app/map/symbols.ts` | Symbol model and constants (`PlacedSymbol`, `SymbolKind`; A1: `CUSTOM_SYMBOL_KIND` `custom`, an optional `asset` id, `isCustomSymbol`, `copyPlacedSymbol`, `symbolUsesAsset`; `SYMBOL_DESIGN_SIZE` 64, scale 0.25–4 default 1 step 0.05, `MAX_SYMBOLS` 10000, `DEFAULT_SYMBOL_KIND` mountain), the `SYMBOL_CATALOG`, prototype-safe lookups (`symbolEntry`, `isSymbolKind`), `normalizeSymbolScale`, `hitTestSymbol` (topmost symbol under a point) and bounds helpers (`isInsideMap`, `clampToMap`). | active (used by `editor-store.ts`, `toolbar.ts`, `map-canvas.ts` and `project-file.ts`) |
| `src/app/map/base64.ts` (A1) | The canonical RFC 4648 base64 codec (`encodeBase64`, `decodeBase64(text, byteLength)`, `base64Length`, `decodedBase64Length`), moved out of `project-file.ts` unchanged and shared by the rasters and the icon data URLs. | active (used by `project-file.ts` and `assets.ts`) |
| `src/app/map/svg-safety.ts` (A1) | `hasSvgRoot` and `svgSafetyProblem`: the conservative SVG scan shared by Import icons… and Open (see *Imported icons* under *Symbols*). No DOMParser; linear regular expressions only. | active (used by `assets.ts`) |
| `src/app/map/assets.ts` (A1) | Imported icon rules: `MapAsset` `{id, name, data}`, `IconData`, the limits (`MAX_ICON_FILE_BYTES` 262144, `MAX_ICONS` 64, `MAX_ICON_DATA_TOTAL` 4194304 characters, `MAX_ICON_NAME_LENGTH` 100, `DEFAULT_ICON_NAME`), `iconNameFromFileName`, `iconFileKind` (MIME type, extension only for an empty or generic type), `isPngSignature`, `iconContentProblem`, `iconDataUrl`, `parseIconDataUrl`, `isAssetId`, `nextIconId`, prototype-safe `projectAssets` and `findProjectAsset`, `iconDataTotal`, `iconLimitProblem` and `removeProjectAsset`. | active (used by `project-file.ts`, `editor-store.ts`, the importer, the toolbar and the canvas) |
| `src/app/map/symbol-art.ts` | Original ink-outline and flat-colour vector artwork for every catalog kind, as pure path data in a 64 × 64 design box (`PathCommand`, `SymbolShape`, `SymbolArt`, `INK`). | active (through `SYMBOL_CATALOG`) |
| `src/app/map/symbol-render.ts` | Shared canvas drawing (`drawSymbol`, `drawSymbols`, no Path2D or Image) and palette thumbnail path data (`symbolThumbnail`, `SYMBOL_VIEWBOX`). A1: an optional 4th argument, a `SymbolIconLookup` from icon id to a decoded `SymbolIcon` `{image, width, height}`, draws a custom symbol as one `drawImage` in its `customSymbolBox`; a missing image throws an error naming the icon before anything is drawn; built-in symbols make exactly the earlier calls. | active (`drawSymbols` used by `map-canvas.ts` and `png-export.ts`, `symbolThumbnail` by `toolbar.ts`) |
| `src/app/map/numeric-input.ts` | `parseNumericInput`: the one rule for numeric editor input (a finite number or a non-blank numeric string, otherwise null so the previous value is kept), shared by `normalizeSymbolScale`, `normalizePathWidth`, `normalizeLabelSize` and `normalizeLabelLetterSpacing`. | active (used by `symbols.ts` and `paths.ts`; `labels.ts` uses it too) |
| `src/app/map/paths.ts` | Path model and constants (`PlacedPath` `{kind, width, points}`, `PathKind` and `PATH_KINDS` river, road, sea-route, cliff, optional `cliffSide`, `defaultPathWidth` (14 for cliffs), `DEFAULT_PATH_KIND` river, width 1–32 default 4 step 1, 2–500 points per path, `MAX_PATHS` 2000, hit tolerance 6 px, handle radius 8 px, draft point spacing 4 px, `RIVER_SOURCE_WIDTH_RATIO` 0.125), the frozen `PATH_CATALOG` (River, Road, Sea route, Cliff), prototype-safe `pathEntry` and `isPathKind`, and `normalizePathWidth`. | active (used by `editor-store.ts`, `toolbar.ts`, `project-file.ts`, `project-history.ts` and `path-render.ts`) |
| `src/app/map/path-geometry.ts` | Curve geometry: uniform Catmull-Rom through the control points as cubic Bezier segments (`pathSegments`, `CubicSegment`), sampling (`samplePath`, `PATH_SAMPLES_PER_SEGMENT` 16), distance-tapered `buildRiverBand` with readonly outer and water polygon components, `distanceToPath`, `hitTestPath` (topmost path within the river band, the cliff face band, or road/sea-route width / 2, plus 6 screen pixels; cliff widths are clamped to finite ≥ 1 and doubling-back samples reuse the adjacent segment's normal) and `hitTestHandle` (nearest control point within 8 screen pixels, ties to the later point). | active (shared by editor interaction and drawing) |
| `src/app/map/path-colors.ts` (T1) | The Coloured path stroke colours `RIVER_COLOR`, `ROAD_COLOR` and `SEA_ROUTE_COLOR` and the Coloured cliff face colour `CLIFF_FACE_COLOR` (`#8a6f52`), in one leaf module: `path-render.ts` re-exports them and the Coloured palette in `themes.ts` uses them, so an omitted theme and an explicit `coloured` draw from the same values. | active (used by `path-render.ts` and `themes.ts`) |
| `src/app/map/path-render.ts` | Shared path drawing (`drawPath`, `drawPaths`, `PathContext`, `traceRiverRings`, no Path2D): rivers as continuous ink-edged water bands with eased arc-length widening and flat mouths (see W2 above); roads as solid `ROAD_COLOR` dark ink; sea routes dashed (`seaRouteDash`) in `SEA_ROUTE_COLOR`; cliffs through `cliff-render.ts` (`drawCliff`, `cliffGeometry`). | active (`drawPaths` used by `map-canvas.ts` and `png-export.ts`) |
| `src/app/map/cliff-render.ts` | Cliff drawing (`drawCliff`, `cliffGeometry`, `CliffContext`, no Path2D): irregular ink edge, varying-depth shaded drop face (three stacked fills), irregular crags and a broken foot line, seeded from the translation-invariant shape of the compacted control points so moving a cliff keeps its look (see Cliff paths above). | active (used by `path-render.ts`) |
| `src/app/map/labels.ts` | Label model and constants (S4b1, N1): `PlacedLabel`, `LabelFont` and `LABEL_FONTS` (`serif`, `sans` and the six N1 IDs above), `LabelColor` and `LABEL_COLORS` (`ink`, `sepia`, `red`, `blue`, `green`, `white`), the frozen `LABEL_FONT_CATALOG` (unchanged system stacks plus bundled-family aliases) and `LABEL_COLOR_CATALOG` (fill and halo colours), prototype-safe `labelFontEntry`, `isLabelFont`, `labelColorEntry`, `isLabelColor`, `isLabelText`, `normalizeLabelText`, `normalizeLabelSize`, `normalizeLabelLetterSpacing` and `labelCssFont`; C1 adds the optional `PlacedLabel.curve`, `MIN_LABEL_CURVE` −180, `MAX_LABEL_CURVE` 180, `DEFAULT_LABEL_CURVE` 0, `LABEL_CURVE_STEP` 1, `normalizeLabelCurve` (whole degrees, clamped, never −0), `labelCurve` (the stored curve clamped, 0 for absent or non-finite) and `copyPlacedLabel` (the one shared label copy: ten keys, plus `curve` only when not 0). | active (used by `editor-store.ts`, the label controls, `project-file.ts` and the renderers) |
| `src/app/map/label-geometry.ts` | Approximate label boxes without DOM measuring (`labelBounds`, centred on the anchor, height = size × `LABEL_LINE_HEIGHT` 1.2, width estimated per character from size, font, bold and letter spacing) and `hitTestLabel` (topmost label whose box, grown by 4 screen pixels, contains the point). C1: `labelArc` gives a curved label's circle (radius = straight width / angle, the anchor is the apex, centre below for a positive and above for a negative curve; the text region is the annular sector from radius − h/2, not below 0, to radius + h/2 over the curve angle); for curved labels `labelBounds` is the box around that sector and `hitTestLabel` hits within 4 screen pixels of it; `labelOutline` gives the selection outline polygon (the grown straight box for straight labels). Straight labels give exactly the S4b1 results. | active (used by `editor-store.ts` and the canvas selection outline) |
| `src/app/map/label-render.ts` | Shared label drawing (`drawLabel`, `drawLabels`, `LabelContext`): centred text with `fillText`, plus a round-joined `strokeText` halo (line width 0.16 × size, at least 1) when the halo is on, and canvas `letterSpacing` in pixels. C1: a curved label is drawn one code point at a time along its arc (`translate` and `rotate` per glyph, advances from `measureText` or the straight estimate plus the letter spacing, context `letterSpacing` `0px`, all halo strokes before the fills); straight labels make exactly the S4b1 calls. | active (`drawLabels` used by the canvas label layer and `png-export.ts`) |
| `src/app/map/prng.ts` (S5a1) | Seeded integer PRNG (`createPrng(seed)` returning a `Prng` with `next()` in [0, 1) and `nextUint32()`, mulberry32) and `hash2(seed, x, y)`, a uint32 hash of an integer lattice point. Integer arithmetic only, so the same seed gives the same values in every engine. | active (S5b: used by the Generate dialog) |
| `src/app/map/noise.ts` (S5a1) | Seeded 2D value noise (`createNoise2D(seed)`, `Noise2D`, values in [0, 1], 0 for non-finite input) and `fractalNoise2D(noise, x, y, octaves, persistence)`; continuity constants `NOISE_CONTINUITY_DISTANCE` 0.001 and `NOISE_CONTINUITY_BOUND` 0.01. No sin, cos, exp, pow or log. | active (S5b: used by the Generate dialog) |
| `src/app/map/generation-options.ts` (S5a1) | Generation options: `LANDMASS_STYLES` and the frozen `LANDMASS_STYLE_CATALOG` (Continents, Islands, Archipelago, Pangaea), prototype-safe `isLandmassStyle` and `landmassStyleEntry`, the limits and defaults, `normalizeLandAmount`, `normalizeSeed` and strict `validateGenerationOptions` for untrusted options (`GenerationOptions`, `GenerationOptionsResult`). | active (S5b: used by the Generate dialog) |
| `src/app/map/landmass.ts` (S5a1) | Deterministic generator `generateLandmass(options, {width, height})` returning a `GeneratedLandmass` `{columns, rows, terrain, biome, symbols}`: fresh terrain (Sea, Water for enclosed lakes, Land) and biome rasters (Grass, Sand, Rocks, Forest, Snow, Swamp, Hills on Land; None elsewhere) and, when `decorate` is on, spaced `mountain` symbols on Rocks, Snow and Hills and `conifer`/`deciduous` symbols on Forest (`DECORATION_MIN_SPACING`, `MAX_DECORATIONS`). Invalid options or sizes throw a `RangeError`. | active (S5b: used by the Generate dialog) |
| `src/app/map/coastline.ts` (S5c) | `buildCoastline(project)` returning a `CoastlineGeometry` `{width, height, contours, fillRings, fringe}` (plus the optional `biomes` of `biome-borders.ts` since D5, present only when a Land cell borders Land of another class and the map is under the biome cap; an all-Land map with a biome border gets empty contours, rings and fringe plus `biomes`) in map units: marching squares through the cell centres on the 8-connected Land mask (one ring of copied edge cells, then non-Land sentinels, so every loop is closed), `COASTLINE_SMOOTHING_PASSES` 2 closed Chaikin passes (no turn over 45 degrees; Land centres stay inside and non-Land centres outside), outline contours (`CoastContour` `{closed, points}`, interleaved `Float64Array`, open pieces cut exactly at the frame), fill rings clipped to the map (their even-odd union is the smoothed Land) and the fringe cells (`CoastFringeCell` `{col, row, x, y, width, height, side, rgb}`, row-major, rectangles cropped at the map edge). No boundary, or rasters of the wrong length, give empty geometry; deterministic and never writes the rasters. | active (used by `map-canvas.ts` and `png-export.ts`) |
| `src/app/map/coastline-render.ts` (S5c) | `drawCoastline(ctx, geometry)` through `CoastlineContext` (a Pick of the 2D context, no Path2D): inside one save/restore, a clip to the map rectangle; the 'outside' fringe cells clipped (even-odd) to the map minus the land rings; the 'inside' cells clipped to the land rings; then (D5) inside the same land clip one even-odd fill per biome region of `geometry.biomes` (inside the map clip alone on a map without a coast; not drawn while Land is hidden); then one stroke of every contour in `COASTLINE_COLOR` (= `INK`) at `COASTLINE_WIDTH` 1.5. T2 adds an optional 4th argument, a `PaperLook`, and a 5th, a grain drawer: with a look, the grain (the drawer, else `drawPaperGrain`), the inner shading (along the look's smoothed shading lines since D4; the outline stroke is unchanged) and the ripples are drawn between the fills and the outline, and the grain also on a map without a coastline; without a look (null or undefined) the drawing is exactly the three-argument one. Cells are filled batched by colour (`coastlineFillStyle`, lowercase `#rrggbb`). It only calls methods and writes styles, never transforms, and empty geometry touches no context member. | active (used by `map-canvas.ts` and `png-export.ts`) |
| `src/app/map/themes.ts` (T1) | Map themes: `MAP_THEMES` (`coloured`, `parchment`, `monochrome`), `MapTheme`, `DEFAULT_MAP_THEME` (`coloured`), `MAP_THEME_CATALOG` (labels Coloured, Parchment, Monochrome), prototype-safe `mapThemeEntry` and `isMapTheme`, `MapThemePalette` and `mapThemePalette(theme)` (terrain and biome colours, ink, river, road, sea route; unknown means Coloured), `greyscaleColor(hex)` (Rec. 601 luminance), `themeSymbolColor(theme, colour)`, `projectTheme(project)` and `setProjectTheme(project, theme)` (Coloured is never stored). Palettes: Coloured = the catalog colours, INK `#2b2118`, river `#3f7fbf`, road `#3a2e22`, sea route `#2f4a66`. Parchment = Sea `#7d8f9c`, Water `#a3b4bd`, Land `#e3d3ad`; Grass `#cbbd8a`, Sand `#ead9a6`, Rocks `#b3a48c`, Forest `#9c8f5f`, Snow `#f3ece0`, Swamp `#8f8460`, Hills `#c2a77a`; ink and road `#3b2a1a`, river `#5f7f96`, sea route `#4a5e70`. Monochrome = Sea `#5a5a5a`, Water `#8c8c8c`, Land `#d6d6d6`; Grass `#bdbdbd`, Sand `#e8e8e8`, Rocks `#a0a0a0`, Forest `#6e6e6e`, Snow `#f7f7f7`, Swamp `#7d7d7d`, Hills `#b0b0b0`; ink and road `#000000`, sea route `#404040`, river `#808080`. `cellColor`, `renderCells`, `renderMapImage`, `buildCoastline`, `drawCoastline`, `drawPath(s)` and `drawSymbol(s)` take an optional last `theme` argument that defaults to Coloured; `drawLabels` and `symbolThumbnail` take none. | active (used by the Toolbar, EditorStore, MapCanvas, PngEncoder and project files) |
| `src/app/map/contour-geometry.ts` (T2) | The marching-squares and line helpers shared by the coastline and the ripple isolines, so both trace, smooth and clip the same way: `MARCHING_SEGMENTS` (oriented segments per corner case, indexed `code * 2 + centreSet`; the coastline always joins the Land diagonal, the isolines decide saddles by the corner mean), `squareEdgeId`, `chaikinPass(points, closed)` (closed lines wrap, open lines keep their endpoints), `insideFrame`, `clipSegment` (Liang-Barsky with crossing points snapped exactly onto the frame) and `isPositiveInteger`. | active (used by `coastline.ts`, `distance-field.ts` and `paper-look.ts`) |
| `src/app/map/distance-field.ts` (T2) | `buildLandDistance(columns, rows, terrain)`: a `Float32Array` with the exact Euclidean distance in map units from every cell centre to the nearest Land cell centre (separable Felzenszwalb-Huttenlocher transform; 0 on Land, Infinity everywhere without Land; only in-map cells count). `traceIsolines(field, columns, rows, level, width, height)`: `IsoLine {closed, points}[]` by marching squares over the cell-centre lattice (saddles by the mean of the four corners, so lines of different levels never cross), linked into open or closed lines, smoothed with `COASTLINE_SMOOTHING_PASSES` Chaikin passes (open lines keep their endpoints) and clipped to the map; invalid input gives no lines. No recursion and no spreading of large arrays. | active (used by `paper-look.ts`) |
| `src/app/map/paper-look.ts` (T2) | `buildPaperGrain(theme)` (`PaperGrain {tileSize, color, batches}`) and `buildPaperLook(project, theme, reuseGrain?, coastline?)` (the canvas passes its previous grain, which is kept when it belongs to the same theme, so terrain frames do not rebuild the grain; D4: `coastline` is the `buildCoastline` geometry of the same project, passed by `buildCoastlineLayers` and `buildMapLayers` so it is not built twice; without it the contours are built here, with the same result) (`PaperLook {theme, width, height, grain, shading, shadingLines, ripples, inkColor, rippleColor}`), both null for Coloured, an omitted or unknown theme; the look is null too for a map size that is not a positive integer. Constants `PAPER_GRAIN_SEED`, `PAPER_GRAIN_TILE_SIZE` 256, `PAPER_GRAIN_SPACING` 2, `PAPER_GRAIN_OPACITIES` [0.05, 0.08, 0.11], `PAPER_GRAIN_MAX_OPACITY` 0.15, `PAPER_GRAIN_COLORS`, `INNER_SHADING_WIDTH` 12, `INNER_SHADING_OPACITY` 0.35, `INNER_SHADING_STEPS` 4, `RIPPLE_DISTANCES` [8, 16, 24], `RIPPLE_OPACITIES` [0.55, 0.35, 0.18], `RIPPLE_WIDTH` 0.6. Deterministic, never changes the project. | active (used by `map-canvas.ts` and `png-export.ts` through the Theme select) |
| `src/app/map/biome-borders.ts` (D5) | `buildBiomeBorders(project, theme?, limit?)` returning `BiomeBorders` `{regions}` (`BiomeRegion` `{biome, rgb, rings}`, ascending class, `rgb` = `cellColor(Land, class, theme)`, closed unclipped `Float64Array` rings whose even-odd union is the region) or null (invalid input, no Land/Land border between classes, or above the cap); `countBiomeBorderCells(project, stopAbove?)`, `exceedsBiomeBorderCap(project, limit?)`, `MAX_BIOME_BORDER_CELLS` 131072, `BIOME_BORDER_SMOOTHING_PASSES` 2, and `withoutBiomeBorders(geometry)` (same contours, rings and fringe by reference, no biomes; used by the canvas during deferred strokes). Pure, deterministic, no module state, no recursion, fresh arrays, never changes the project. | active (used by `coastline.ts` and `map-canvas.ts`) |
| `src/app/map/shading-lines.ts` (D4) | `buildShadingLines(contours)`: one shading line per outline contour (same order and closed flag), resampled every `SHADING_LINE_SPACING` 2 units, `SHADING_SMOOTHING_PASSES` 3 moving averages of half-width `SHADING_SMOOTHING_RADIUS` 2 samples (O(n) prefix sums; closed lines wrap, at least `SHADING_MIN_RING_POINTS` 8 samples; open lines keep their endpoints exactly), every point pulled back to at most `SHADING_MAX_SHIFT` 1.5 units from its resampled outline point. Contours under `SHADING_MIN_POINTS` 32 vertices, zero-length or non-finite ones are returned as they are. `PaperShadingLines {shadingLines}`. Pure, deterministic, never modifies its input. | active (used by `paper-look.ts`) |
| `src/app/map/paper-look-render.ts` (T2) | `PaperLookContext` (`CoastlineContext` plus `fillRect` and `globalAlpha`), `drawPaperGrain(ctx, grain, width, height)` (the only `fillRect` user; speckles crossing the map edge are skipped), `drawInnerShading(ctx, geometry, look)` (D4: strokes `look.shadingLines`, clipped to `geometry.fillRings`) and `drawRipples(ctx, look)`. They only call methods and write properties, never transform, balance every save, and touch nothing without a grain or look; shading and ripples draw nothing without a coast or ripple line. | active (used by `coastline-render.ts`, `map-canvas.ts` and `png-export.ts`) |
| `src/app/map/map-decorations.ts` (T3) | The map decoration settings and layouts. `projectBorderFrame(project)` and `projectCompassRose(project)` are true only for an own settings key that holds exactly true; `setProjectBorderFrame(project, on)` and `setProjectCompassRose(project, on)` store true or delete the key, never touching name or theme. `frameLayout(size)` gives `FrameLayout {width, height, margin, outerWidth, innerWidth, outerInset, innerInset}` (insets are the stroke centres) and `compassLayout(size, frameOn)` gives `CompassLayout {left, top, size, centerX, centerY, radius}`; both are null for a missing, non-finite or non-positive size and when min(width, height) < 128 (`DECORATIONS_MIN_MAP_SIZE`). Constants `FRAME_MARGIN_RATIO` 0.03, `FRAME_OUTER_LINE_WIDTH` 4, `FRAME_INNER_LINE_WIDTH` 1.5, `FRAME_OUTER_WIDTH_RATIO` 0.25, `FRAME_INNER_WIDTH_RATIO` 0.1, `COMPASS_DIAMETER_RATIO` 0.12, `COMPASS_MAX_DIAMETER` 320, `COMPASS_PADDING_RATIO` 0.02. | active (used by `project-file.ts`, `editor-store.ts`, `map-canvas.ts` and `png-export.ts`) |
| `src/app/map/map-decorations-render.ts` (T3) | `DecorationContext` (`PaperLookContext` plus `strokeRect`, `fillText`, `font`, `textAlign`, `textBaseline`, `arc` and friends), `drawCompassRose(ctx, layout, theme)`, `drawFrameMargin(ctx, layout, theme, grain?)` (`MarginGrain {grain, drawGrain?}`: the band is filled even-odd, then in Parchment and Monochrome the grain is drawn clipped to it, through `drawGrain` when given, else `drawPaperGrain`) and `drawFrameLines(ctx, layout, theme)`. They only call methods and write properties, never transform, balance every save (also when a call throws, and let the error through) and touch nothing for a null layout. | active (used by `map-canvas.ts` and `png-export.ts`) |
| `src/app/editor/frame-throttle.ts` (S5c) | `createFrameThrottle(run, scheduler)` returning a `FrameThrottle` `{schedule(), cancel(), pending}`: at most one pending frame from the injected `FrameScheduler` `{request, cancel}`; pending is cleared before run, so a schedule inside run requests a new frame and a throwing run leaves it idle. No browser globals. | active (used by `map-canvas.ts` with `requestAnimationFrame`) |
| `src/app/editor/coastline-schedule.ts` (D3b, editor layer) | `LIVE_COASTLINE_MAX_CELLS` (262144), `defersStrokeCoastline(columns, rows, limit?)` (true above the limit), `CoastlineSchedulePolicy` `{strokeActive(), deferStrokes()}`, `CoastlineSchedule` `{regionChanged(), strokeEnded(), cancel(), pending, deferred}`, `createCoastlineSchedule(run, scheduler, policy)`: a region change during a stroke on a deferring grid only marks the schedule deferred and drops a pending frame; otherwise one throttled frame (`createFrameThrottle`). The stroke end schedules exactly one frame when deferred; `cancel` drops both. No timers, no browser globals. | active (used by `map-canvas.ts` with `requestAnimationFrame`) |
| `src/app/map/coastline-cap.ts` (D3b) | `MAX_COASTAL_CELLS` (262144), `countCoastalCells(project, stopAbove?)` (equals `buildCoastline(project).fringe.length`; 0 for inputs that give empty geometry; exits early above `stopAbove`), `exceedsCoastlineCap(project, limit?)` (strictly above; grids of at most `limit` cells are not scanned), `emptyCoastline(width, height)`, `CoastlineLayers` `{geometry, look, capped}`, `buildCoastlineLayers(project, theme, reuseGrain?, limit?)`. Reads only the size and the terrain. Pure. | active (used by `map-canvas.ts` and `png-export.ts`) |
| `src/app/editor/coastline-cap-notice.ts` (D3b, editor layer) | `COASTLINE_CAP_MESSAGE`, `CoastlineCapNotice(report)` with `note(capped)` (reports on the first capped note only) and `reset()`. | active (used by `map-canvas.ts`, reset on New and Open) |
| `src/app/editor/generation-protocol.ts` (S5a2) | The worker message protocol, shared by the worker entry and the specs (no Angular, rxjs, Konva or DOM): `GenerationRequest` `{id, options, width, height}`, `GenerationResult`, `GenerationResponse` and `handleGenerationRequest(message, generate = generateLandmass)`, which never throws. It answers `{id, ok: true, columns, rows, terrain, biome, symbols}` with the generator's own fresh arrays, or `{id, ok: false, error}` for invalid options, a size outside 1–8192 or a generator throw (id -1 when the message has no usable non-negative integer id). | active (S5b: used by the Generate dialog) |
| `src/app/editor/generation.worker.ts` (S5a2) | The Web Worker entry: listens for `message` on `self`, answers with `handleGenerationRequest(event.data)` and transfers the terrain and biome buffers of a success response. It is bundled as a separate `worker-*.js` chunk through the `new Worker(new URL('./generation.worker', import.meta.url), {type: 'module'})` call in `generation-worker-factory.ts`, excluded from `tsconfig.app.json` and type-checked with `npx tsc -p tsconfig.worker.json --noEmit` (lib `es2022` + `webworker`). | active (S5b: used by the Generate dialog) |
| `src/app/editor/generation-client.ts` (S5a2) | `createWorkerGenerationClient(createWorker, timers?)` returning a `GenerationClient` `{generate(request), dispose()}`: the worker is created on the first `generate`, every request gets a unique increasing id, responses are matched by id (unknown or late ids are ignored), and an `ok: false` response, an `error` or `messageerror` event, a throwing `postMessage` or factory, or the `GENERATION_TIMEOUT_MS` (30000 ms) timeout reject with an `Error`. A timeout, error event, messageerror event or `dispose()` terminates the worker and rejects every request pending on it; the next `generate` starts a fresh worker. | active (S5b: used by the Generate dialog) |
| `src/app/editor/error-text.ts` (S5a2) | `errorText(value)`: short, non-empty text for a thrown value or an error field, never throwing; shared by the worker protocol and the worker client. X1: `messageReason(e)` (blank becomes 'unknown error', never throws) and `messageSentence(text)` (adds a final '.'), shared by the Toolbar's 'Could not …' messages and the Export dialog's 'Could not export image: …'. | active (S5b: used by the Generate dialog) |
| `src/app/editor/generation-worker-factory.ts` (S5a2) | `createGenerationWorker()` (the only code that names `Worker`) and `createDefaultGenerationClient()`. Nothing runs at load; without a usable `Worker` the first generation fails with 'Map not generated: the generator failed.'. | active (S5b: used by the Generate dialog) |
| `src/app/editor/generation-result.ts` (S5a2) | `checkGenerationResult(value, project)`: the strict, never-throwing check of a worker result (matching columns and rows, `Uint8Array` rasters of columns × rows, terrain codes 0–2, biome codes 0–7 and None off Land, symbols with a catalog kind, finite in-map x and y and a scale of 0.25–4), returning the rasters and fresh `{kind, x, y, scale}` symbol copies, or null. | active (S5b: used by the Generate dialog) |
| `src/app/editor/editor-store.ts` (`MapGeneration`, S5a2) | The exported `MapGeneration` interface and `GenerationOutcome` (`applied`, `invalid`, `busy`, `failed`, `stale`), implemented by `EditorStore`: the signals `generating` and `generationMessage`, `setGenerationClient(client \| null)` and `generateMap(options)`, which never rejects. A call while one is pending resolves `busy`; invalid options resolve `invalid`; otherwise the result is checked, then the store ends open drafts, strokes and drags and clears selections as undo does, writes terrain and biome in place, appends the decorations that fit under `MAX_SYMBOLS` after the existing symbols (`generateMap(options)`, used outside the dialog, always keeps symbols, paths and labels, whatever the dialog's keep choice; only `generateMapFromDialog(options, false)` removes them, see `GenerateKeepChoice`) and fires `regionChanged` once with the full map and `symbolsChanged` once when decorations were added. An identical result with no decoration added is a no-op. New and Open make a pending request stale. The default worker client is created on the first valid, non-busy call and lives as long as the store; disposing it when the editor is destroyed is follow-up work (the editor lives for the whole app session). | active (S5b: used by the Generate dialog) |
| `src/app/map/project-history.ts` (`generate` entry, S5a2) | `GenerateHistoryEntry` `{type: 'generate', before, after, insertIndex, symbols}`, `GenerateHistoryEffect` `{type: 'generate', rect, symbols}` and `packCells(terrain, biome)`: one generation, including its decorations, is one undo step in the shared history (`MAX_HISTORY` 100). Undo writes the packed before cells in place and removes the inserted decorations; redo writes the after cells and re-inserts fresh copies at the same index. Since S5d the entry may also carry the optional `GenerateRemovedItems` fields `removedSymbols`, `removedPaths` and `removedLabels` (deep copies of the whole slots a keep-off dialog generation removed): undo first removes the decorations, then restores the removed items as fresh copies at index 0 in order; redo removes them again and re-inserts the decorations. The effect then also has `paths` and `labels` (true when the matching removed array is non-empty), and `symbols` is true for decorations or removed symbols. An entry without the new fields behaves exactly as before. | active (S5b: used by the Generate dialog) |
| `src/app/map/map-content.ts` (S5b, S5d) | `hasPaintedTerrain(project)`: true when any terrain cell is not Sea or any biome cell is not None (symbols, paths and labels are ignored); an early-exit scan with no allocation. `hasPlacedItems(project)` (S5d): true when the project has at least one symbol, path or label (terrain and biomes are ignored). Both are called by the Generate dialog at each press. | active (S5b, S5d) |
| `src/app/editor/seed-source.ts` (S5b) | `randomSeed()` (global crypto and `Math.random`) or `randomSeed(cryptoLike, random?)` (an explicit `RandomValuesSource`; null or undefined means no crypto): an integer seed in 0–4294967295 from `crypto.getRandomValues`, falling back to `Math.random` when crypto is missing, has no usable `getRandomValues` or throws; never throws, every result goes through `normalizeSeed`. `SeedSource` (`providedIn: 'root'`, `next()`) is the injectable source the dialog uses, replaceable through providers. | active (S5b) |
| `src/app/editor/editor-store.ts` (`GenerateDialogState`, S5b) | The exported `GenerateDialogState` interface, implemented by `EditorStore`: `generateDialogOpen`, `openGenerateDialog()` (also clears the success note), `closeGenerateDialog()`; the remembered `generationStyle`, `generationLandAmount` and `generationDecorate` with their setters (unknown input; kept across New and Open); `dialogGenerationOnTop` (true exactly when the top undo step is a generation started from the dialog: every other history push, Undo, Redo, New and Open clear it; no-op, invalid, busy, failed and stale results leave it unchanged); `dialogGenerationApplied` (the **Map generated.** note); and `generateMapFromDialog(options)`, which in this one-argument form behaves like `generateMap` (keeps symbols, paths and labels) but marks its applied entry; since S5d the dialog always calls it with a second `keepExisting` argument, and `keepExisting === false` removes every symbol, path and label (see `GenerateKeepChoice` in the next row). All pushes go through the private `pushHistory`. | active (S5b) |
| `src/app/editor/editor-store.ts` (`GenerateKeepChoice`, S5d) | The exported `GenerateKeepChoice` interface, implemented by `EditorStore`: `generationKeepExisting` (false by default, kept for the store's lifetime, never saved) and `setGenerationKeepExisting(input)` (accepts only a boolean); `generateMapFromDialog(options, keepExisting?)`, which removes every symbol, path and label in the generation's undo step only when `keepExisting` is exactly `false` (omitted or any other value keeps everything, and the signal is never read by the store; the dialog passes the value captured at the press); with removal the decoration room is `MAX_SYMBOLS`, a result that changes nothing still removes existing items as one step, and a failed history push restores terrain, biomes and all three arrays. `dialogGenerationClearedOnTop`: true exactly when the top undo step is a dialog generation applied with `keepExisting === false`; set next to `dialogGenerationOnTop` and cleared at the same places. | active (S5d) |
| `src/app/editor/tools.ts` (`LABEL_TOOLS`, S4b2a) | The label tools `add-label` (**Add label**), `select-label` (**Select label**) and `erase-label` (**Erase label**) in a new `label` group, appended to `ALL_TOOLS` after `PATH_TOOLS`. | active (S4b2b) |
| `src/app/editor/editor-store.ts` (`LabelEditing`, S4b2a) | The exported `LabelEditing` interface (extends `LabelStreams`), implemented by `EditorStore`: the label controls `labelText` (default `New label`), `labelSize`, `labelFont`, `labelBold`, `labelItalic`, `labelColor`, `labelHalo` and `labelLetterSpacing`; `selectedLabelIndex` (-1 for none); and `labelMessage` ('' or exactly `Label not placed: enter a label text first.` / `Label not placed: the map already has 2000 labels.`). | active (S4b2b) |
| `src/app/editor/editor-store.ts` (label operations, S4b2a) | `placeLabel` (Add label: one label with the current text and style centred at a press inside the map, one undo step; presses outside the map, non-finite points and other tools are ignored and leave the message unchanged; the text check comes before the 2000-label limit; placing never selects and a success clears the message); `selectLabelAt` (Select label: topmost label within 4 screen pixels via `hitTestLabel` and the view scale, loads its text and style into the controls and starts a drag; an empty press deselects and keeps the controls); `dragLabel` / `endLabelDrag` (moves by the pointer delta from the press, clamped to the map; one undo step per drag that moved); `eraseLabelAt` (Erase label: removes the topmost label, one undo step); `deleteSelectedLabel` (Select label: ends the drag, deletes the selected label as one step and returns true). | active (S4b2b) |
| `src/app/editor/editor-store.ts` (label setters, S4b2a) | `setLabelText`, `setLabelSize` (8–256, rounded), `setLabelFont` (`serif`/`sans`), `setLabelBold`, `setLabelItalic`, `setLabelColor` (the six catalog ids), `setLabelHalo` (real booleans only) and `setLabelLetterSpacing` (0–64, rounded); unusable input changes nothing. Without a selection they set the defaults for the next Add label, and an unusable text sets the text to '' (owner Q1). With a label selected under Select label they first end an open drag, then edit that label as one undo step per changed value; an unusable text is rejected and the control keeps the label's text. After deselecting, new labels copy the last selected label. | active (S4b2b) |
| `src/app/editor/editor-store.ts` (label lifecycle, S4b2a) | A tool change ends an open label drag (as one undo step if it moved), clears the label message and clears the label selection unless Select label is chosen; undo and redo end the drag and clear the selection first; New and Open drop the drag, selection and message silently and keep the label controls. | active (S4b2b) |
| `src/app/editor/editor-store.ts` (`statusText`, S4b2a) | Status text `Add label: Serif · Size 32` (font label and label size) for Add label, and only the tool name for Select label and Erase label. | active (S4b2b) |
| `src/app/editor/editor-store.ts` (`CanvasProblemReport`, D2) | The exported `CanvasProblemReport` interface, implemented by `EditorStore`: `canvasMessage` (`''` = none) and `reportCanvasProblem(message)` (only a non-blank string, which replaces the earlier one); New and Open clear it; it never changes the hidden layers, the settings or the history. The Toolbar shows a new message in the menu-bar alert. The store's history keeps the default byte budget at construction, New and Open. (U1) `CanvasProblemDismissal.dismissCanvasProblem()` sets `canvasMessage` to `''` and touches nothing else; the banner's **Dismiss message** button calls it, so the same problem reported again shows again. | active (used by `map-canvas.ts` and `toolbar.ts`) |
| `src/app/editor/message-banner/` (`MessageBanner`, U1) | The standalone banner under the menu bar: the `role="alert"` message paragraph and, beside it, the native **Dismiss message** button (aria-label, aria-hidden ×), which emits `dismissed`. Absolutely positioned under `nav.menu-bar` (`position: relative`), centred over the map column, z-index 10 (below the modal dialogs at 1000), dark menu-bar colours, wrapping text. | active (used by `toolbar.html`) |
| `src/app/editor/shortcuts.ts` | Undo/redo keyboard shortcut mapping, `isSymbolDeleteKey` (Delete/Backspace without Ctrl, Meta or Alt) and (S4a2) `isPathFinishKey` (Enter) and `isPathCancelKey` (Escape), all ignoring keys typed into form fields. | active (used by `map-editor.ts` and `space-pan.ts`) |
| `src/app/editor/space-pan.ts` | Space-as-pan-modifier state: decides pan or paint on pointer down, and whether to cancel the Space key default so a focused button is not pressed after a Space+drag. | active (used by `map-canvas.ts`) |
| `src/app/editor/icon-decoder.ts` (A1, editor layer) | `IconDecoder.decode(dataUrl)`: decodes an icon data URL with `new Image()` into a `SymbolIcon`; the only module that names Image. Never inserts markup. | active (used by `icon-images.ts`; specs replace it with a fake) |
| `src/app/editor/icon-images.ts` (A1, editor layer) | `IconImages` (an `IconSource`): the decoded-image cache keyed by the data URL, so a reused id with other data never shows an old image; one shared decode per data URL, failed decodes are retried, `icon`, `lookup(project)`, `retain(assets)` and `changed`; (D2) `evict(data, keep)` drops one data URL at once unless an asset of `keep` holds it, used for refused, stale and aborted icons (see *Image cache rule (D2)*). | active (used by the toolbar, the canvas and Export PNG) |
| `src/app/editor/icon-import.ts` (A1, editor layer) | `IconImporter.importFiles(files)`: checks and imports picked files in order (type, size, read, content, limits, decode), never rejects, discards stale imports and runs overlapping imports in start order; `IconFile`, `IconImportReport`, `ICON_IMPORT_PREFIX`. | active (provided by the Toolbar) |
| `src/app/map/textures.ts` (A2) | The texture model: `TEXTURE_AREAS` (`land`, `sea`), `TEXTURE_AREA_CATALOG`, `isTextureArea`, `MapTexture`, `ProjectTextures`, `TextureDrawable`, `MAX_TEXTURE_FILE_BYTES` (262144), `MAX_TEXTURE_DIMENSION` (1024), `TEXTURE_OPACITY` (0.4), `textureFileIsPng`, `textureContentProblem`, `textureSizeOk`, `inspectTextureDataUrl`, `isMapTexture`, the slot helpers `projectTexture`, `projectTextures`, `hasProjectTextures`, `setProjectTexture`, `removeProjectTexture`, and `greyscalePixels`. | active |
| `src/app/map/texture-render.ts` (A2) | `TextureFill`, `TextureFills`, `hasTextureFills`, `drawTextureArea`, `drawPaperSurface`: the area clips (even-odd over the smoothed land rings), the fixed blend and the grain on the area without a texture; shared by the canvas and Export PNG through `drawCoastline`. | active |
| `src/app/map/land-area-path.ts` (A2) | `addLandAreaPath`, `addLandRings`, `hasLandArea`, `isDrawableRing`: the one path of the smoothed land (or the map minus it), shared by the coastline fringe fills and the texture and grain clips, so their edges always match. | active |
| `src/app/editor/texture-images.ts` (A2, editor layer) | `TextureImages` (a `TextureSource`): its own cache of decoded textures keyed by data URL (separate from `IconImages`, so icon `retain` never evicts a texture), decoding through `IconDecoder`; `decode`, `load(texture, theme)` (grey copy for Monochrome), `drawable`, `retain(textures)`, `changed`; (D2) `evict(data, keep)` drops the plain and grey image of one data URL at once unless the land or sea texture of `keep` uses it (see *Image cache rule (D2)*). | active (used by the toolbar, the canvas and Export PNG) |
| `src/app/editor/texture-greyscale.ts` (A2, editor layer) | `TextureGreyscale.convert(drawable)`: the Monochrome grey copy on a canvas (`getImageData`, `greyscalePixels`, `putImageData`); null without a 2D context or on failure. | active (used by `texture-images.ts`) |
| `src/app/editor/texture-patterns.ts` (A2, editor layer) | `TexturePatterns.create(drawable)`: the repeating `CanvasPattern` of a texture for the canvas; `texturePatternFill(ctx, pattern, width, height)`: the fill callback shared by the canvas and Export PNG. | active (used by the canvas and Export PNG) |
| `src/app/editor/texture-import.ts` (A2, editor layer) | `TextureImporter.importFile(area, file)`: checks and imports one picked PNG (type, size, read, signature, decode, decoded size), never rejects, discards stale imports, runs imports in start order; `TextureFile`, `TextureImportReport`, `TEXTURE_IMPORT_PREFIX`. | active (provided by TextureProperties) |
| `src/app/editor/texture-properties/` (A2, editor layer) | `TextureProperties`: the Textures controls, loaded lazily through `@defer` inside the Toolbar's Textures section; emits `message` for the menu-bar alert; a result that arrives after the section was closed or the theme became Coloured goes to the Toolbar through `TEXTURE_MESSAGE_SINK` (`texture-message.ts`), so it is never dropped. | active (lazy chunk `texture-properties`) |
| `src/app/map/layers.ts` (L1) | The layer model: `MAP_LAYERS` (`labels`, `symbols`, `paths`, `land`, `water`, top to bottom), `MapLayer`, `MAP_LAYER_CATALOG` (labels **Labels**, **Symbols**, **Paths**, **Land**, **Water**), the prototype-safe `mapLayerEntry` and `isMapLayer`, `HIDDEN_LAYER_COLOR` (`#c4c4c4`), `TerrainVisibility` `{land, water}` (true = shown), `ALL_TERRAIN_VISIBLE`, `terrainVisibility(hidden)`, `canonicalHiddenLayers(list)`, and the own-property settings helpers `projectHiddenLayers`, `isProjectLayerHidden` and `setProjectLayerHidden` (writes a fresh canonical array, deletes the key when nothing is hidden). Also: `renderCells`/`renderMapImage` take an optional `TerrainVisibility` and `renderHiddenTerrainMask` draws one hidden area's mask (`raster-renderer.ts`); `drawVisibleCoastline` (`coastline-render.ts`) and `drawPaperArea` (`texture-render.ts`) draw the coastline and paper look of the shown terrain only | implemented, activated (L1) |
| `src/app/editor/layer-list/` (L1, editor layer) | `LayerList` (`app-layer-list`): the Layers list with its eye toggles; a click calls `setLayerVisible(id, isLayerHidden(id))`. L2: a lock toggle per row; a click calls `setLayerLocked(id, !isLayerLocked(id))` | implemented, activated (L1, L2) |
| `src/app/map/layer-locks.ts` (L2) | Pure lock rules: `TerrainLocks`, `terrainLocks(locked)`, `isCellPaintAllowed(brush, terrain, biome, locks)` (false when the cell's current or resulting area is locked; Land cells are the `land` area, Water and Sea cells the `water` area), `generationBlockingLayers(locked, {decorate, clearItems})` and `generationLockedMessage(blocking)`. `layers.ts` also has the lock helpers `projectLockedLayers`, `isProjectLayerLocked` and `setProjectLayerLocked` (a fresh canonical array; the key is deleted when nothing is locked) | implemented, activated (L2) |
| `src/app/map/layer-order.ts` (L3) | The item-layer order: `ITEM_LAYERS`, `ItemLayer`, `LayerOrder`, `LayerMoveDirection`, `DEFAULT_LAYER_ORDER` (frozen `labels`, `symbols`, `paths`, top first), `isItemLayer`, `isLayerOrder`, the own-property settings helpers `projectLayerOrder` (a fresh copy; missing, inherited or malformed gives the default) and `setProjectLayerOrder` (stores a copy, deletes the key for the default, ignores invalid input), `moveLayerInOrder(order, layer, direction)` (a fresh swapped copy, or null for any no-op or invalid input), `layerListOrder(order)` (the item order, then `land`, `water`) and `ItemDrawStep` / `itemDrawSteps(order)`, the one bottom-to-top drawing sequence shared by the canvas and Export PNG. Pure specs for the L2 rules were added in L3: `src/app/map/layer-locks.spec.ts` and `src/app/editor/tools-locks.spec.ts` | implemented, activated (L3) |
| `src/app/map/export-options.ts` (X1) | Pure export rules: `EXPORT_FORMATS` (`png`, `jpeg`), `EXPORT_SCALES` (1, 2, 4), `isExportFormat`, `isExportScale`, `MIN/MAX/DEFAULT_EXPORT_QUALITY` 0.5/1/0.9, `EXPORT_QUALITY_STEP` 0.05, `normalizeExportQuality(input, previous)`, `MAX_EXPORT_SIDE` 16384, `MAX_EXPORT_PIXELS` 100000000, `exportSize(width, height, scale)` (the size or a refusal reason; never throws), `formatExportSize`, `ExportImageOptions` and `exportFileName(name, format, scale)`. | implemented, activated (X1) |
| `src/app/editor/map-image-export.ts` (X1, editor layer) | `MapImageExporter.run(store)`: one export from the dialog (begin, one macrotask, `PngEncoder.encode` with the options, one download, the final status in the store); never rejects. Imported only by the Export dialog, so it is in the lazy chunk. X2: with Layout Tiles it runs the tiled export instead (progress, yields, cancel, per-tile failures, one ZIP download). X3: with Format SVG it runs `runSvg` first (snapshot at the press, `SvgEncoder.encode`, one `.svg` download), whatever layout or scale is remembered. | implemented, activated (X1, X2, X3) |
| `src/app/map/export-tile-choices.ts` (X2) | The tiled choices the store needs: `EXPORT_LAYOUTS` (`single`, `tiles`), `DEFAULT_EXPORT_LAYOUT`, `isExportLayout`, `TILED_EXPORT_SCALES` (1, 2, 4, 8), `isTiledExportScale`, `EXPORT_TILE_SIZES` (2048, 4096), `DEFAULT_EXPORT_TILE_SIZE` 4096, `isExportTileSize`, `MAX_TILED_EXPORT_PIXELS` 1073741824, `MAX_EXPORT_TILES` 256, `MAX_TILE_ARCHIVE_BYTES` 2147483648. Kept apart so the grid code stays out of the initial bundle. | implemented, activated (X2) |
| `src/app/map/export-tiles.ts` (X2) | Re-exports the choices above and adds `ExportTile`, `TileGridResult`, `tileGrid(mapWidth, mapHeight, scale, tileSize)` (row-major tiles, edge remainders, pixel cap then tile count; never throws), `singleScaleRefusal`, `formatTileGrid`, `formatTileCount`, `tileFileName`, `tileArchiveName`, `TILE_MANIFEST_NAME` and `tileManifest`. Imported by the store only through `export-tile-choices.ts`. | implemented, activated (X2) |
| `src/app/map/zip-store.ts` (X2) | Pure store-only ZIP writer: `crc32(bytes, previous)` (IEEE), `dosDateTime(date)`, `StoreZipWriter(date)` with `add(name, crc, size)` (local header bytes), `projectedSize()`, `finish()` (central directory and end record) and `entryCount`. It never holds entry data. | implemented, activated (X2) |
| `src/app/editor/tile-encoder.ts` (X2, editor layer) | `TileEncoder.prepareSnapshot(project, icons, textures, {format, scale, quality, tileSize})`: takes the snapshot the runner made at the press (MapImageExporter copies the project once with snapshotProject), tiled caps re-checked before any load or canvas, icons and textures loaded once, the raster rendered once on a map-size scratch canvas, the coastline and paper look built once; returns a job with `grid`, `encodeTile(tile)` (one canvas of exactly the tile size, released afterwards) and `release()`. Shares `snapshotProject`, `loadUsedIcons`, `loadTextures`, `renderRasterScratch`, `buildMapLayers`, `drawMapLayers` and `encodeCanvas` with `png-export.ts`. Lazy chunk only. | implemented, activated (X2) |
| `src/app/map/export-format-choices.ts` (X3) | The formats the store needs: `EXPORT_DIALOG_FORMATS` (`png`, `jpeg`, `svg`), `ExportDialogFormat`, `isExportDialogFormat` (strict equality). `EXPORT_FORMATS` in `export-options.ts` stays the raster formats that `PngEncoder` and `TileEncoder` accept. The only X3 module in the initial bundle. | implemented, activated (X3) |
| `src/app/map/svg-export.ts` (X3) | `MAX_SVG_EXPORT_BYTES` 16777216, `SVG_TOO_LARGE` ('the SVG would be larger than 16 MiB'), `SVG_UNTITLED_TITLE` ('Untitled map'), `svgExportFileName(name)` (the PNG name with `.svg`, never a scale suffix). | implemented, activated (X3) |
| `src/app/map/svg-writer.ts` (X3) | Pure SVG writer: `sanitizeXmlChars` (XML 1.0-forbidden characters and unpaired surrogates become U+FFFD), `escapeXmlText`, `escapeXmlAttr`, `formatSvgNumber` (at most 3 decimals, never `-0` or an exponent), `isSafeImageHref` (base64 PNG or SVG data URLs only), `svgElement`, `SvgDocumentWriter(width, height, title)` (separate defs and body chunks, generated ids `c1`/`p1`/`i1`, nested clip groups, a running UTF-8 byte count that throws `SVG_TOO_LARGE` as soon as the cap is passed, `finish()` returns the chunks). | implemented, activated (X3) |
| `src/app/map/svg-recording-context.ts` (X3) | `SvgRecordingContext(writer, resolveImage, measure)`: the members of `CanvasRenderingContext2D` that the shared drawing uses, recorded as SVG elements (see *Export dialog: SVG (X3)*); `SvgPatternToken`, `SvgImageSource`. | implemented, activated (X3) |
| `src/app/editor/svg-encoder.ts` (X3, editor layer) | `SvgEncoder.encode(project, icons?, textures?)`: snapshot at the call, icons and textures loaded through recording wrappers (image to data URL), the terrain raster and one grain tile encoded as PNG data URLs, then `drawMapLayers` on the recorder with the `drawGrain` hook; resolves an `image/svg+xml` Blob. Root-provided, no constructor side effects, lazy chunk only. | implemented, activated (X3) |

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
- History memory (D2): the undo history keeps at most `MAX_HISTORY` 100 entries and, next to that, at most `MAX_HISTORY_BYTES` 268435456 bytes (256 MiB) of estimated memory over the undo and redo stacks together (`src/app/map/project-history.ts`, `historyEntryBytes`, `ProjectHistory.historyBytes`). The estimate of an entry is computed once, when it is pushed: the `byteLength` of every typed array it holds (a stroke's patch indices, terrain and biome before and after, 8 bytes per changed cell; a generation's packed `before` and `after`, 2 bytes per cell) plus 64 B per entry, 64 B per symbol plus 2 B per character of a custom icon id, 64 B plus 16 B per point per path, 128 B plus 2 B per text character per label, and 32 B for a symbol move. Items are counted in every place an entry holds them: the symbol, path or label of an add or delete, both the before and after of a path or label edit, and the decorations and the removed symbols, paths and labels (S5d) of a generation. When a push takes the total above the budget, the redo stack is cleared first (as always), then the oldest undo entries are dropped one by one until the total fits; the newest entry is always kept, even when it alone is over the budget. Undo and redo only move entries between the stacks, so they never change the total. Dropping old entries never changes the map, and the drop is silent, like the count cap: no status line, alert or message. An icon that only dropped entries referred to can be removed again. Examples: a 2048 × 2048 map is 512 × 512 cells, so a generation entry is about 512 KiB and the count cap of 100 (about 50 MiB) applies first; an opened 8192 × 8192 map is 2048 × 2048 cells, so a generation entry is about 8 MiB and about 31 of them fit (32 × (8 MiB + 64 B) is just over 256 MiB).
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
`paths`, `labels`, `regions`, `settings`. A1 adds the optional `assets` slot, directly between `biome` and
`symbols`, written only when the project has imported icons; a project without icons is saved byte for
byte as before A1. A2 adds the optional `textures` slot directly after `assets` (or after `biome` when
the project has no icons) and before `symbols`, written only when the project has a texture; a project
without textures is saved byte for byte as before A2.
Wilds add the optional `wilds` slot directly after `biome`, written only while some cell holds Wilds,
so a map without Wilds is saved byte for byte as before; Open accepts it in files of version 2 and later.

- `format` is `fantasy-map-generator/project`; Save now writes `version: 3` (M2).
  Open accepts versions 1, 2 and 3; the in-memory model version stays 1.
  Version 3 includes `regions` after `labels` and before `settings`, even when empty.
  The version-1 references below describe the earlier P1 format. Without metadata, version-2
  files differ from that format only in the written version number.
- `cellSize` is `4`. `width` and `height` are integers from 1 to 8192.
  `columns` = ceil(width / 4) and `rows` = ceil(height / 4).
- `terrain` and `biome` are canonical base64 (RFC 4648, `=` padding, no whitespace) of one byte per cell,
  `columns × rows` bytes each, row by row from the top-left. Terrain codes are 0–2 (Sea, Water, Land)
  and biome codes 0–7 (None, Grass/Plains, Sand/Desert, Rocks, Forest, Snow, Swamp, Hills).
  Cells whose terrain is not Land must have the biome None.
- `wilds` (optional, version 2 and later) uses the same encoding and length as `biome`, with codes 0–3
  (none, tufts and dust, dust only, tufts only). Cells whose terrain is not Land must be 0. Errors:
  `wilds has an unknown code <n>` and `wilds must be 0 on cells whose terrain is not Land`; an all-zero
  raster is accepted and dropped.
- `symbols` is an array of at most 10000 placed symbols, saved in unchanged placement order.
  Rendering does not reorder this array: symbols are drawn by increasing centre y, then x; only
  identical centres put later array entries on top. Existing files need no migration or new fields.
  Each entry is exactly `{ "kind", "x", "y", "scale" }`: `kind` is a shipped catalog kind (see
  the symbol catalog below), `x` is a number from 0 to `width`, `y` a number from 0 to `height` (the
  symbol centre in map units) and `scale` a number from 0.25 to 4. Files saved in S2 with an empty
  `symbols` array stay valid. Entries are checked in order and the first problem is reported:
  `symbols must be an array`, `symbols must have at most 10000 entries`, then for entry *i*
  `symbols[i] must be an object`, `symbols[i] has an unknown key "…"`,
  `symbols[i].kind must be a known symbol kind`, `symbols[i].x must be a number from 0 to <width>`,
  `symbols[i].y must be a number from 0 to <height>` and `symbols[i].scale must be a number from 0.25 to 4`.
  Save writes each symbol with exactly those four keys.
- `assets` (A1, optional) is an array of at most 64 imported icons, each exactly `{ "id", "name", "data" }`
  in that order. `id` is 1 to 64 letters, digits, `-` or `_` starting with a letter or digit, unique in
  the file (the app writes `icon-<n>`); `name` is a string of 1 to 100 characters; `data` is a
  `data:image/png;base64,` or `data:image/svg+xml;base64,` URL with canonical base64 of at most 262144
  bytes, PNG data must start with the PNG signature and SVG data must be UTF-8 with an `<svg` root that
  passes the SVG safety scan. The data URLs together hold at most 4 MiB (4194304 characters). Each icon
  is stored once; unused icons are allowed. Open accepts files without the slot and an empty array
  (normalised away). It checks `assets` after the rasters and before `symbols`, reporting the first
  problem: `assets must be an array`, `assets must have at most 64 entries`, then for entry *i*
  `assets[i] must be an object`, `assets[i] has an unknown key "…"`,
  `assets[i].id must be 1 to 64 letters, digits, "-" or "_", starting with a letter or digit`,
  `assets[i].id must be unique`, `assets[i].name must be a string of 1 to 100 characters`,
  `assets[i].data must be a PNG or SVG data URL`, `assets[i].data must be at most 262144 bytes`,
  `assets[i].data must be a PNG image`, `assets[i].data must be an SVG image`,
  `assets[i].data must be a safe SVG image: the SVG …`, and after the entries
  `assets must hold at most 4 MiB of image data`. Open then decodes every icon as an image before the
  project replaces the current one; an icon that cannot be decoded rejects the file with
  `Could not open file: assets[i] could not be decoded as an image.` and the map is unchanged.
- `textures` (A2, optional) is an object `{ "land"?: {…}, "sea"?: {…} }`, written with the keys in the
  order `land`, `sea`, each entry exactly `{ "name", "data" }` in that order: `name` a string of 1 to 100
  characters, `data` a `data:image/png;base64,` URL with canonical base64 of at most 262144 bytes that
  starts with the PNG signature (SVG textures are not supported). `land` is the Land texture, `sea` the
  texture of Sea and Water together. Open accepts files without the slot and an explicit `{}`
  (normalised away). It checks `textures` after `assets` and before `symbols`, `land` before `sea`,
  reporting the first problem: `textures must be an object`, `textures has an unknown key "…"` (also
  for `__proto__` and `constructor`), then `textures.<area> must be an object`,
  `textures.<area> has an unknown key "…"`, `textures.<area>.name must be a string of 1 to 100 characters`,
  `textures.<area>.data must be a PNG data URL` (also for an SVG data URL or non-canonical base64),
  `textures.<area>.data must be at most 262144 bytes` and `textures.<area>.data must be a PNG image`.
  Open then decodes every texture (land, then sea) before the project replaces the current one:
  `Could not open file: textures.<area> could not be decoded as an image.` or
  `Could not open file: textures.<area> must be 1 to 1024 pixels wide and high.`, and the map, history
  and textures stay unchanged. A file without textures takes no extra decoding step. The version stays
  1; builds older than A2 reject a file with `textures` as an unknown key.
- A1 custom symbols: a symbol that shows an imported icon is written as `{ "asset", "x", "y", "scale" }`,
  where `asset` is the `id` of an entry in `assets` (a built-in stays `{ "kind", "x", "y", "scale" }`).
  `symbols[i] must have either kind or asset, not both` and
  `symbols[i].asset must be the id of an entry in assets` are reported after the unknown-key check;
  an entry with neither keeps `symbols[i].kind must be a known symbol kind`. In memory such a symbol is
  `{kind: 'custom', asset, x, y, scale}`.
- Compatibility: `version` stays `1`. Builds before A1 reject files with icons (unknown key `assets`
  and unknown symbol key `asset`); files without icons are unchanged. Save now enforces the same size limit as Open: on an
  8192 × 8192 map the rasters (about 10.7 MiB of base64) plus 4 MiB of icons can approach the 16 MiB
  Open limit.
- `paths` (S4a1) is an array of at most 2000 independently editable paths. W5 draws all drawable
  river banks immediately before the first drawable river's water, then water and non-river paths
  in array order (later water or strokes on top). Confluences do not join records or add fields. Each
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
  file limit; Save refuses such a project without downloading it.
- Path editing defaults (S4a2): file points lie within 0..`width` and 0..`height`, and dragged points
  and dragged paths are clamped into the map; finishing a draft never selects the new path; Save and
  Export PNG ignore an unfinished draft.
- `labels` (S4b1) is an array of at most 2000 labels, drawn in array order (later entries on top).
  Each entry has exactly the keys `text`, `x`, `y`, `size`, `font`, `bold`, `italic`, `color` and
  `halo`, plus an optional `letterSpacing` (read as 0 when absent; Save always writes it). `text` is
  1–100 UTF-16 code units, not blank, with no control characters (U+0000–U+001F, U+007F–U+009F) and no
  line or paragraph separator (U+2028, U+2029), so it is a single line; `x` is a number from 0 to
  `width` and `y` from 0 to `height` (the text centre in map units); `size` is a number from 8 to 256
  (fractional values are kept exactly); `font` is `serif`, `sans` or one of the six N1 IDs above; `color` is one of `ink`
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
- C1 adds an optional label key `curve`: a number from −180 to 180 (degrees of arc, fractions kept
  exactly; positive arches the ends down). Save writes it only when it is not 0, as the eleventh key
  after `letterSpacing`, so files whose labels are all straight are byte-identical to before. Open
  reads an absent `curve`, `0` or `-0` as a straight label (no `curve` key in memory). It is checked
  after `letterSpacing`, with the error `labels[i].curve must be a number from -180 to 180`.
  Forward compatibility: builds before C1 reject a file with a curved label (unknown key `curve`).
- `settings` is `{ "name": ... }` (a string of at most 200 characters), optionally followed by
  `"theme"` (T1/TH2). Save writes `theme` only when the map theme is not Coloured, as `{ "name", "theme" }`
  in that order; an absent `theme` means Coloured. Open accepts an absent `theme` or an own string
  property equal to `coloured`, `parchment`, `parchment-tinted` or `monochrome`
  (an explicit `coloured` is normalised away); any other value is rejected with
  `settings.theme must be one of coloured, parchment, parchment-tinted, monochrome`.
  Files saved before T1 open as Coloured and the file version stays 1, but builds before T1 reject
  Parchment and Monochrome files (`settings has an unknown key "theme"`).
- `settings` may also hold `"borderFrame": true` and `"compassRose": true` (T3, the map decorations).
  Save writes each one only when it is on, after `name` and `theme`, in the order `name`, `theme`,
  `borderFrame`, `compassRose`; a map with both off is written byte for byte as before T3. Open accepts
  an absent key or an own boolean (an explicit `false` is accepted and normalised away); any other value
  is rejected with `settings.borderFrame must be a boolean` or `settings.compassRose must be a boolean`,
  checked after the name and theme, borderFrame first. The file version stays 1, but builds before T3
  reject files that contain either key (`settings has an unknown key ...`).
- `settings` may also hold `"hiddenLayers"` (L1): an array of the hidden layer ids. Save writes it only
  while at least one layer is hidden, last, after `name`, `theme`, `borderFrame` and `compassRose`, in the
  canonical top-to-bottom order `labels`, `symbols`, `paths`, `land`, `water` restricted to the hidden ones;
  a map with every layer visible is written byte for byte as before L1. Open accepts an absent key or an
  empty array (normalised away) and the ids in any order (normalised to the canonical order); it is checked
  after `compassRose`, and rejected with `settings.hiddenLayers must be an array`,
  `settings.hiddenLayers[i] must be one of labels, symbols, paths, land, water` or
  `settings.hiddenLayers[i] must not repeat a layer`. The file version stays 1, but builds before L1
  reject a file with a hidden layer (`settings has an unknown key "hiddenLayers"`).
- `settings` may also hold `"lockedLayers"` (L2): an array of the locked layer ids. Save writes it only
  while at least one layer is locked, as the last settings key (after `hiddenLayers`), in the canonical
  order; a map with no locked layer (also one that locked and unlocked layers) is written byte for byte as
  before L2. Open accepts an absent key or an empty array (normalised away) and the ids in any order
  (normalised); it is checked after `hiddenLayers`, and rejected with
  `settings.lockedLayers must be an array`,
  `settings.lockedLayers[i] must be one of labels, symbols, paths, land, water` or
  `settings.lockedLayers[i] must not repeat a layer`. The file version stays 1, but builds before L2
  reject a file with a locked layer (`settings has an unknown key "lockedLayers"`).
- `settings` may also hold `"layerOrder"` (L3): the three item layer ids `labels`, `symbols`, `paths`
  once each, top first (drawn last). Save writes it only while the order differs from the default
  `["labels", "symbols", "paths"]`, as the last settings key (after `lockedLayers`); a map that was never
  reordered, or was moved back to the default, is written byte for byte as before L3. Hidden and locked
  layers keep their canonical order whatever the display order. Open accepts an absent key (the default),
  any permutation, and an explicit default (normalised away); it is checked after `lockedLayers`, and
  rejected with `settings.layerOrder must be an array`,
  `settings.layerOrder[i] must be one of labels, symbols, paths` (also for `land`, `water` and non-strings),
  `settings.layerOrder[i] must not repeat a layer` or, for any other length,
  `settings.layerOrder must list labels, symbols and paths once each`. The file version stays 1, but builds
  before L3 reject a reordered file (`settings has an unknown key "layerOrder"`).
- Unknown top-level keys and unknown `settings` keys are rejected, and so are files larger than 16 MiB.
- Open validates everything before changing anything. A rejected file shows the error message and
  leaves the map, the undo history and the view unchanged.
- Download names come from `settings.name`: trimmed, lowercased, each run of characters other than
  `a–z`, `0–9`, `_` and `-` replaced by `-`, leading and trailing dashes removed, at most 100
  characters, `untitled-map` when nothing is left, then `.json` or `.png`.
- PNG export draws 1 pixel per map unit, each 4 × 4 cell as one sharp block; the last cell column and
  row are cropped when the size is not a multiple of 4 (the editor canvas, the tiles and the SVG raster
  follow the same rule, see [Raster cells at the map edge (D1)](#raster-cells-at-the-map-edge-d1)). There is no size cap; if the browser cannot
  draw or encode the image, the error message is shown instead. The smoothed coastline (S5c) is drawn
  over the terrain first; if it cannot be drawn, the message ends with
  `the coastline could not be drawn.` and nothing else is drawn. The project's paths (S4a1) are drawn
  after the terrain and below the symbols, using W5's shared bank pass followed by river water and
  non-river paths in array order at 1 pixel per map unit; if they cannot be
  drawn, the message ends with `the paths could not be drawn.` and no symbols are drawn. The symbols
  are then drawn on top in automatic depth order (centre y, then x, then placement order for exact
  ties), matching the canvas, tiles and SVG; if they cannot be drawn, the message ends with
  `the symbols could not be drawn.` The labels (S4b1) are drawn last, on top of the paths and the
  symbols, in array order; if they cannot be drawn, the message ends with
  `the labels could not be drawn.`

## Symbols

S3a added the symbol model, the catalog, its artwork, drawing and the file format; S3b activated
them in the UI: the Symbols group in the Tools strip, the Symbol palette and Symbol scale in the
Properties panel, the symbol layer on the map canvas, the Delete/Backspace key and symbol undo/redo
in the shared history. R1 adds opt-in randomised placement; there are no manual controls to rotate,
flip or rescale placed symbols.

Place symbol Properties has four independent R2 keyboard-operable checkboxes, all unchecked by default.
**Random size** varies Symbol scale by up to 15%, clamped to 0.25–4 without UI-step snapping.
**Random rotation** rotates up to 8 degrees clockwise or anticlockwise about the unchanged centre.
**Random mirror** gives each symbol a 50% chance of horizontal mirroring before rotation.
**Random variant** samples the selected kind's category, including that kind, not the browsed category.
Only Random variant is disabled for custom icons, with a visible explanation that custom icons have no
variants; its checked state is remembered. R2 effects keep custom icons' asset, aspect fit and colours;
the separate Shade controls below can adjust brightness.
Each checkbox applies only its own effect in both Single and Scatter. With all four off, placements
keep the chosen artwork and Symbol scale and omit rotation and mirror. In Single mode a press places
once, not on drag. Placement never changes the chosen preview or Symbol scale.

These preferences and the seeded placement sequences belong to the editor instance. Tool switches,
New, Generate, Open and history do not reset them. Preference changes do not edit the document or
add history. Only valid Single placements with applicable checked effects advance the Single sequence.
Active effects draw in size, rotation, mirror, variant order; custom icons take no variant draw.
Single and Scatter use separate sequences. Each Single result is one undo step;
Redo, copies, detail maps and exports retain the sampled result without rerolling. Selection uses
the rotated, edge-inclusive square design box, except S5 markers use their painted footprint;
the design-box outline remains screen-only. Automatic
depth still uses the stored centre, independent of orientation or size.

### Symbol shade (R3)

The independent **Random shade** checkbox beside the R2 controls starts unchecked. With it off,
the native **Shade** slider (default 0) applies a fixed shade to each new Single or Scatter symbol.
With it on, **Shade range** shows native **Darkest** and **Lightest** number inputs, initially
-0.4 and +0.4. Every placement samples uniformly from that range after the enabled R2 effects.
Equal endpoints are allowed. All shade values are finite numbers from -1 to +1, with fractions
retained without snapping; blank, invalid, out-of-bounds or reversed endpoint edits keep the last
valid value. Switching modes retains both modes' values. Shade works for built-ins and custom icons.

These settings are editor-only preferences, not project data or history: New, Open and Generate
retain them in the same editor session. They do not modify existing artwork or generated decorations.
Fixed shade consumes no random draws, preserving R2 results and Scatter positions. Random shade
uses the existing independent seeded Single and Scatter streams; a stroke captures preferences at
press and Undo/Redo restores its exact records without resampling.

**Select symbol** shows a native **Shade** slider for an editable selection. A committed change
updates only that symbol, marks the document dirty and adds one Undo step; intermediate movement,
invalid values and unchanged effective values add none. Hidden or locked symbols cannot be edited.
Undo/Redo clears selection as usual; reselect to see the restored shade.

After theme mapping, shade moves built-in fill RGB channels up to 28% toward black (-1) or white
(+1). Ink-coloured fills change too; ink strokes stay fixed except in stroke-only Parchment art,
where shade changes the ink itself. Opacity, geometry and depth do not change. Parchment ink washes
stay sepia rather than changing hue; Monochrome fills stay grey. For a custom icon, shade adjusts
the whole image's brightness (including its painted outline), preserving transparency, aspect ratio,
transforms and the unchanged source asset.
Theme changes still do not recolour icons. Canvas, PNG, tiled PNG and SVG share these effects.

Save writes an optional numeric `shade` on built-in and custom symbol records only when nonzero;
Open validates it at `symbols[index].shade` without rounding. Copies, detail maps, history and export
snapshots retain shade. Old shade-free v1-v4 files do not gain this field; Parchment files adopt
the automatic TH1 ink appearance described under Symbols.
Version-selection rules are unchanged, but files with nonzero shade require an **R3-capable reader**;
an older reader may reject the field even when it recognises the file version.

### Scatter placement (P1)

The labelled **Placement mode** select defaults to **Single**. Choose **Scatter** to drag a circular
symbol brush. Its independent **Scatter radius** is 4-256 whole map units (default 32).
**Density** is 1-16 symbols per 4,096 square map units (default 4): each circle targets
`ceil(density * PI * radius^2 / 4096)` accepted symbols. Circles are sampled at the press and every
radius of travel, including between sparse pointer events, not repeatedly while stationary.
Forward collinear subdivisions produce exactly the same saved symbol records: the live tail can
be corrected as the straight run extends, without resampling on release or Redo.
Rejected positions have bounded retries, so crowded areas may produce fewer symbols.

**Only on land** starts checked and accepts actual Land cells of any biome, irrespective of theme or
visibility. Sea and Water are excluded; a blank Sea map needs painted land or an unchecked filter.
Anchors stay within the map; artwork may extend past its edge. Every candidate must be at least
`8 * (its scale + the neighbor's scale)` map units from every existing or earlier stroke symbol,
across kinds and custom icons. This size-aware spacing allows artwork to overlap like a dense forest.
Random size, Random rotation, Random mirror and Random variant apply independently to every candidate.
With all four unchecked, symbols keep the chosen kind and scale. Each stroke captures all placement
preferences when pressed; changes during a stroke apply to the next stroke.

One complete nonempty drag is one Undo step; Redo restores its exact records without rerolling.
The Symbols lock blocks painting and ends an active stroke; visibility alone does not block it.
Release, cancellation, leave, blur, a modal, tool or mode change, and history actions end the stroke.
The per-map limit is 10,000 symbols; reaching it stops new placements and shows a clear message.
A provisional straight-run tail can still be corrected until release or a genuine turn commits it.
The round cursor follows Scatter radius and zoom, independently of terrain brush preferences, and
never appears in exports. Scatter mode, radius, density and land filter survive tool switches and
project replacement in the same editor but are not saved and do not mark the document changed.
Scattered symbols are ordinary records with the existing depth order, validation and file version.
Custom icons remain protected while a stroke or either history stack references them.

Optional symbol fields `rotation` (finite degrees in [-180, 180]) and `mirror` (boolean) round-trip
through Save/Open in supported v1–v4 files, including explicit 0 and false. Absent fields stay absent
and mean identity. Generated identity fields are omitted, and all-unchecked records keep their
old shape. Canvas, PNG, tiles and SVG share these transforms. Preferences and seed are never saved.
Ordinary files remain v3 and detail files v4; R1 opens old files without migration, but **pre-R1
editors reject records containing either transform key**, even with an identity value.

The category catalogue (`SYMBOL_CATEGORIES` in `src/app/map/symbol-categories.ts`) is pure data:
**Mountains** (mountain, mountain-range, mountain-trio, snowy-peak, hill, blended-peak, blended-range,
foothills, shaded-peak, sketched-peak, sketched-range, sketched-ridge, iso-peak, iso-peak-outlined,
iso-snowy-peak, iso-snowy-peak-outlined, iso-range, iso-range-outlined, iso-hill, iso-hill-outlined,
iso-foothills, iso-foothills-outlined), **Trees** (conifer, deciduous,
conifer-group, deciduous-group, dead-tree, jungle-tree, palm-tree, bush, desert-bush, flat-conifer,
flat-conifer-group, flat-deciduous, flat-deciduous-group, iso-deciduous, iso-deciduous-group,
iso-conifer, iso-conifer-group),
**Settlements** (city, village, camp, port, hamlet, town, walled-town, castle-town,
cathedral-city, market-town, manor, harbour-town, iso-hamlet, iso-village, iso-town, iso-city,
iso-castle, iso-port),
**Markers** (dot, big-dot, ringed-dot, double-ring, star-circle, square-dot, marker-battle, marker-skull,
marker-pickaxe, marker-axe, marker-scythe, marker-hammer, marker-bow, marker-shield, marker-flag,
marker-treasure, marker-x, marker-campfire, marker-quest, marker-unknown),
**Fortifications** (castle, bastion, tower, iso-tower, iso-bastion), **Landmarks** (ruins, temple, cave,
mine, volcano, bridge, oasis, iso-ruins, iso-temple, iso-cave, iso-cave-outlined, iso-mine, iso-mine-outlined, iso-bridge,
iso-oasis),
**Sea** (ship, sailing-ship, big-fish, whirlpool, iso-ship, iso-sailing-ship), **Weather** (fog, cloud, storm-cloud, tornado, iso-cloud),
**Creatures** (deer, wolf, brown-bear, polar-bear, camel, horse, horse-herd, sheep, cow, beaver, flying-dragon, griffin, eagle, sea-serpent, sea-snake),
**People** (person-farmer-man, person-farmer-woman, person-farmer-child, person-warrior-man,
person-warrior-woman, person-shield-warrior-man, person-shield-warrior-woman, person-archer-man,
person-archer-woman, person-lord, person-lady, siege-engine),
**Beastfolk** (beast-farmer-man, beast-farmer-woman, beast-farmer-child, beast-warrior-man,
beast-warrior-woman, beast-shield-warrior-man, beast-shield-warrior-woman, beast-archer-man,
beast-archer-woman, beast-chief, beast-chieftess).
Adding a registered kind to a category requires no palette UI change.

Category and Back buttons support Tab, Enter and Space. Opening focuses Back without choosing a
variant; returning focuses the originating category. Preview radios have one tab stop (the checked
preview, or the first when none is checked); all four arrow keys select and focus the next or previous
preview with wrapping. Tab leaves the radios. Focus has a white outline distinct from blue selection.
Navigation is session-only: no category or palette-selection data is saved. Browsing does not
change placement choices, scale or the random variant pool.

Symbol catalog (`SYMBOL_CATALOG` in `src/app/map/symbols.ts`; kind and label, in catalogue order,
not category palette order):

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
| `mountain-trio` | Mountain trio |
| `snowy-peak` | Snowy peak |
| `hill` | Hill |
| `conifer-group` | Conifer group |
| `deciduous-group` | Deciduous group |
| `dead-tree` | Dead tree |
| `hamlet` | Hamlet |
| `town` | Town |
| `sailing-ship` | Sailing ship |
| `big-fish` | Big fish |
| `whirlpool` | Whirlpool |
| `jungle-tree` | Jungle tree |
| `palm-tree` | Palm tree |
| `bush` | Bush |
| `desert-bush` | Desert bush |
| `oasis` | Oasis |
| `fog` | Fog |
| `cloud` | Cloud |
| `dot` | Dot |
| `big-dot` | Big dot |
| `ringed-dot` | Ringed dot |
| `double-ring` | Double ring |
| `star-circle` | Star circle |
| `square-dot` | Square dot |
| `walled-town` | Walled town |
| `castle-town` | Castle town |
| `cathedral-city` | Cathedral city |
| `market-town` | Market town |
| `manor` | Manor |
| `harbour-town` | Harbour town |
| `blended-peak` | Blended peak |
| `blended-range` | Blended range |
| `foothills` | Foothills |
| `shaded-peak` | Shaded peak |
| `deer` | Deer |
| `wolf` | Wolf |
| `brown-bear` | Brown bear |
| `polar-bear` | Polar bear |
| `camel` | Camel |
| `beaver` | Beaver |
| `flying-dragon` | Flying dragon |
| `griffin` | Griffin |
| `eagle` | Eagle |
| `sea-serpent` | Sea serpent |
| `flat-conifer` | Flat conifer |
| `flat-conifer-group` | Flat conifer group |
| `flat-deciduous` | Flat deciduous tree |
| `flat-deciduous-group` | Flat deciduous group |
| `sketched-peak` | Sketched peak |
| `sketched-range` | Sketched range |
| `sketched-ridge` | Sketched ridge |
| `sea-snake` | Sea snake |
| `horse` | Horse |
| `horse-herd` | Wild horses |
| `mine` | Mine |
| `iso-hamlet` | 3D hamlet |
| `iso-village` | 3D village |
| `iso-town` | 3D town |
| `iso-city` | 3D city |
| `iso-castle` | 3D castle |
| `iso-port` | 3D port |
| `iso-deciduous` | 3D deciduous tree |
| `iso-deciduous-group` | 3D deciduous trees |
| `iso-conifer` | 3D conifer |
| `iso-conifer-group` | 3D conifers |
| `iso-peak` | 3D peak |
| `iso-peak-outlined` | 3D peak (outlined) |
| `iso-snowy-peak` | 3D snowy peak |
| `iso-snowy-peak-outlined` | 3D snowy peak (outlined) |
| `iso-range` | 3D mountain range |
| `iso-range-outlined` | 3D mountain range (outlined) |
| `iso-hill` | 3D hill |
| `iso-hill-outlined` | 3D hill (outlined) |
| `iso-foothills` | 3D foothills |
| `iso-foothills-outlined` | 3D foothills (outlined) |
| `iso-tower` | 3D tower |
| `iso-bastion` | 3D bastion |
| `iso-ruins` | 3D ruins |
| `iso-temple` | 3D temple |
| `iso-cave` | 3D cave |
| `iso-cave-outlined` | 3D cave (outlined) |
| `iso-mine` | 3D mine |
| `iso-mine-outlined` | 3D mine (outlined) |
| `iso-bridge` | 3D bridge |
| `iso-oasis` | 3D oasis |
| `iso-ship` | 3D ship |
| `iso-sailing-ship` | 3D sailing ship |
| `iso-cloud` | 3D cloud |
| `storm-cloud` | Storm cloud |
| `tornado` | Tornado |
| `volcano` | Volcano |
| `sheep` | Woolly sheep |
| `cow` | Cow |
| `marker-battle` | Battle |
| `marker-skull` | Skull |
| `marker-pickaxe` | Pickaxe |
| `marker-axe` | Axe |
| `marker-scythe` | Scythe |
| `marker-hammer` | Hammer |
| `marker-bow` | Bow |
| `marker-shield` | Shield |
| `marker-flag` | Flag |
| `marker-treasure` | Treasure |
| `marker-x` | X marks the spot |
| `marker-campfire` | Campfire |
| `marker-quest` | Quest |
| `marker-unknown` | Unknown |
| `person-farmer-man` | Farmer (man) |
| `person-farmer-woman` | Farmer (woman) |
| `person-farmer-child` | Farmer (child) |
| `person-warrior-man` | Warrior (man) |
| `person-warrior-woman` | Warrior (woman) |
| `person-shield-warrior-man` | Shield warrior (man) |
| `person-shield-warrior-woman` | Shield warrior (woman) |
| `person-archer-man` | Bowman |
| `person-archer-woman` | Bowwoman |
| `person-lord` | Lord |
| `person-lady` | Lady |
| `siege-engine` | Siege engine |
| `beast-farmer-man` | Beast farmer (male) |
| `beast-farmer-woman` | Beast farmer (female) |
| `beast-farmer-child` | Beast farmer (cub) |
| `beast-warrior-man` | Beast warrior (male) |
| `beast-warrior-woman` | Beast warrior (female) |
| `beast-shield-warrior-man` | Beast shield warrior (male) |
| `beast-shield-warrior-woman` | Beast shield warrior (female) |
| `beast-archer-man` | Beast archer (male) |
| `beast-archer-woman` | Beast archer (female) |
| `beast-chief` | Beast chieftain |
| `beast-chieftess` | Beast chieftess |

The four Flat trees reuse the single-path tree of `docs/banner.svg` (and a matching round-canopy
deciduous silhouette) with the shared ink outline; the groups repeat the banner's four-tree grove.
They are listed as `FLAT_TREE_KINDS` in `src/app/map/symbol-categories.ts` and, like every Trees kind,
can be chosen by Random variant.

The ten **3D** symbols (`ISO_KINDS`: `ISO_SETTLEMENT_KINDS` at the end of Settlements, `ISO_TREE_KINDS`
at the end of Trees; art in `src/app/map/iso-symbol-art.ts`) share one light from the upper left.
Settlements are isometric (2:1) models: every building shows a lit front wall, a shaded side wall, a
two-tone roof (gable or hip, terracotta or slate) with its edge in the dark core tone, translucent ink
under the eaves and dark window and door insets; towers are lit/shaded cylinders with conical roofs or
square towers with pyramid roofs and spires; castle and city walls carry 3D crenellations. 3D hamlet:
two cottages and a tree; 3D village: five cottages round a square with a well; 3D town: nine houses
and a church with a spire; 3D city: tall houses, a cathedral with two towers and a walled front with
round towers; 3D castle: curtain walls, four round corner towers and a central keep with a turret; 3D
port: houses and a lighthouse on a stone quay, a pier on posts over the water and a moored boat. The
trees have sculpted crowns: overlapping lobes each with a highlight cap and glint, a lit body and a
dark underside crescent (broadleaf), or stacked cones split into a lit and a shaded half with a
scalloped hem (conifers); groups put three trees together with the back ones smaller. Every 3D symbol
starts with one ground shadow path (theme ink at opacity 0.24) cast to the lower right; shadows that
fall on a raised surface (the quay, the keep) are drawn as translucent ink after it. The drawing of
each settlement is scaled to fit its design box with the line widths kept. Parchment turns each colour
into a sepia tone by lightness (mid-tones lifted, deep details kept dark), so lit faces, shaded faces
and cores stay distinct steps; Parchment (tinted) keeps some hue on the trees and draws the 3D
settlements in the neutral settlement ink and paper steps; Monochrome uses luminance greys as for every
symbol. The 3D kinds are left out of the S8/TH1 output hash pins like the other later additions; their
art is tested in `src/app/map/iso-symbols.spec.ts`. Like any new kind, files containing them are
rejected by older editors.

Sixteen more **3D** symbols use the same light, shadow and outline (`ISO_MOUNTAIN_KINDS`,
`ISO_FORTIFICATION_KINDS`, `ISO_LANDMARK_KINDS`, `ISO_SEA_KINDS` and `ISO_WEATHER_KINDS`, each at the
end of its category; art in `iso-terrain-art.ts`, `iso-landmark-art.ts` and `iso-sea-art.ts`, solids in
`iso-solid.ts`). 3D peak: a faceted rock pyramid whose four visible facets step from the brightest (far
left) to the darkest (far right), with gullies, strata lines, a shoulder on the right ridge and an inked
main ridge; 3D snowy peak adds a snow cap that follows the facets with a zigzag edge; 3D mountain range
puts two lighter back peaks (one snow-capped) behind two front peaks; 3D hill is a rounded grassy mound
with a highlight, a shaded side and tufts, and 3D foothills three low mounds. The shaded facets carry
translucent ink as well as darker tones, so they stay darker on Parchment. 3D tower: a round stone tower
on a plinth with a door, slits, a corbelled parapet, a cone roof and a flag; 3D bastion: a battered,
arrow-headed star-fort bastion with crenellations, a cordon, embrasures and a sentry turret, between two
curtain walls. 3D ruins: stepped broken walls with an arched window, column stubs, a toppled drum and
rubble; 3D temple: a columned temple on a stepped base with a pediment and a tiled roof; 3D cave and 3D
mine: low rock mounds with a dark mouth (rock teeth and boulders) or a timber-framed adit with rails and
an ore cart; 3D bridge: a humped stone arch bridge with a visible deck, parapets, a string course and
voussoirs over water; 3D oasis: a pool sunk in a sand rim with reeds and three palms. 3D ship and 3D
sailing ship: hulls with a lit side, a shaded bilge and bow and a deck, and bellied sails shaded where
they curve away; their first shape is a darker reflection on the water to the lower right. 3D cloud:
puffs with highlight caps, a flat soft-grey underside and a faint shadow on the ground well below.
Random variant picks from the whole category, so these kinds join their categories' pools.

The 3D mountains, hills, cave and mine come in two looks, built by the same art functions with an
`IsoLook` parameter (`iso-terrain-art.ts`, `iso-landmark-art.ts`). The plain kinds are **blended**: each
body is inked along its flanks only, its base thins out into the ground in stacked translucent bands
with scree or grass tufts along it, over a soft layered shadow. Seven **outlined** kinds (`iso-peak-outlined`,
`iso-snowy-peak-outlined`, `iso-range-outlined`, `iso-hill-outlined`, `iso-foothills-outlined`,
`iso-cave-outlined`, `iso-mine-outlined`, labelled *… (outlined)*, each listed right after its blended
twin) keep the earlier look exactly: the whole silhouette inked, a darker foot band on the peaks and one
hard translucent ground shadow. They are 3D kinds (`ISO_KINDS`, outside the S8/TH1 hash pins) and follow
the same Parchment rules as their twins, so the outlined mountains stay plain Parchment too.

The artwork is original vector path data authored for this app in `src/app/map/symbol-art.ts`
(ink outlines in `#2b2118` with flat fills); no image, font, SVG or texture asset files are used.

**Parchment ink symbols (TH1)**: placed built-ins in all nine categories automatically use sepia
outlines, paper surfaces and sepia accent washes. Trees (including groups, jungle and palms) and
mountains have directional short shadow hatching; foreground foliage covers rear hatches, leafless
branches retain their linework, blended mountains keep open fading bases, and Fog remains feathered,
translucent and outline-free. Neutral Marker paint and geometry are preserved. Coloured and
Monochrome artwork, palette previews (including theme-aware Markers) and imported Custom icons
are unchanged. The shared vector painter selects prepared ink art from
`src/app/map/parchment-symbol-art.ts` for editor, PNG, tiles and SVG. Theme switching redraws existing
manual and generated placements without changing records, selection, history, transforms or depth.
Opening an older Parchment project intentionally changes its appearance, not its symbol records:
there is no new file version, style field, setting or migration. The `themeSymbolColor` utility
retains its legacy contract; placed Parchment artwork selection is separate from preview colouring.

**Parchment (tinted) (TH2)** is the fourth theme, offered between Parchment and Monochrome;
Coloured remains the default. It keeps Parchment's terrain, biome textures, paper effects, frame,
compass and optional Soft coast, without enabling any option. Placed symbols reuse TH1 linework
and hatching with darker, desaturated surface washes: olive/green trees, khaki Desert bush,
muted blue sea accents and natural creature hues, including a green Sea serpent. Mountains remain
exactly sepia-hatched; settlements, fortifications and geometric markers use near-black ink and
light paper surfaces. Fog transparency, fading bases, signed shade, Custom images, transforms
and depth order are preserved. Coloured, Monochrome and the original Parchment keep their outputs.
The shared painters apply this appearance in the editor, PNG, adjacent PNG tiles and SVG.

Inherited roads remain sepia, sea routes slate-blue and rivers become muted blue-teal. Region
preset fills and inherited borders use muted swatches; Red, Blue and Green label text use muted
hues on straight and curved labels. Other text presets, halos and Parchment banners are unchanged.
Explicit path and region colours remain exact RGB overrides, even when equal to an inherited paint
or untinted preset. Region fill and border reset independently; Theme colour clears a path override.
TH2 Save/Open preserves those explicit fields and writes `settings.theme: "parchment-tinted"`,
without changing format or v3/v4 selection. Missing and legacy theme values keep their existing
normalization; omitted overrides are not reconstructed. Unknown themes still fail validation.
Older application builds that do not recognize this ID reject TH2 files; no migration or fallback
is provided. Saving with a legacy theme retains that theme's original normalization.

S2 adds the eight variants from Mountain trio through Town without changing existing artwork.
These are ordinary built-ins: they use the same placement, theme colours, automatic depth and
canvas/PNG/tile/SVG rendering as the earlier kinds. Ordinary projects still save as v3 and detail
projects as v4; Open still supports v1 through v4. **Pre-S2 editors reject files containing any S2
kind as an unknown symbol kind**, even though the file version is unchanged. Files without S2 kinds
have no new compatibility restriction and acquire no new fields from S2.

S3 expands **Sea** to **Ship, Sailing ship, Big fish, Whirlpool**, in that order. The three
additions are original vector art: a two-masted sailing vessel, a leaping sea creature and a spiral
with foam strokes. They use the existing theme colours, automatic depth, independent randomisation,
Random variant pool and canvas/PNG/tile/SVG rendering. To scatter them over Sea or Water, explicitly
uncheck **Only on land**; selecting Sea artwork does not change the filter.
**Pre-S3 editors reject files containing any S3 kind as an unknown symbol kind.** S3 introduces no
fields, file version or migration and does not change which version Save writes. Files without S3
kinds have no new compatibility restriction; this editor still opens valid v1 through v4 projects.

S4 adds original vector art for a broad-leaved jungle tree with hanging fronds, a spreading palm,
a low rounded bush with overlapping green leafy lobes, ink leaf strokes and a short ground shadow,
spiky desert scrub and a pool ringed by palms. **Weather**, immediately after Sea,
contains feathered, translucent Fog mist and a puffy Cloud. Fog uses overlapping horizontal banks
that fade to transparent at both tips and long edges, without ink outlines, including in the
unthemed palette thumbnail. Terrain and symbols remain visible beneath the mist. Existing Fog
placements adopt this appearance automatically without file migration; Cloud is unchanged. All seven kinds use
the existing theme mapping, centre depth, hit rules, four independent randomisation controls and
canvas/PNG/tiles/vector-SVG pipeline. Weather is not another layer. Bushes and jungle trees support
Scatter; Fog and Cloud scatter over Sea with **Only on land** off. Choosing Weather never changes
that filter; on still skips both Sea and Water. Random variant samples the full selected category.

Generate gives each Land/Sand candidate a 5% Desert bush chance. Oasis candidates require every
cell of the centred 17 x 17-cell square to be Land/Sand and the entire square to fit inside the map.
Their chance is `min(0.005, 0.5 / total candidate squares)`, counting the entire decoration grid.
Sand additions are deterministic and appended only after existing decorations, preserving legacy
records, rasters, spacing and priority at both symbol caps. Generate adds at most two oases on a
fresh, resized or cleared map. With Keep existing, it adds at most `max(0, 2 - retained oasis count)`,
counted when the result is applied, including pending placements. Retained oases are never removed
to meet the quota; manual placements are unrestricted.

**S4 compatibility is one-way**: valid older v1-v4 files open without migration, but any file with
an S4 kind requires an S4-capable reader because older readers reject unknown symbol kinds. The
record schema and validation are unchanged, with no per-symbol opacity field. Save remains v3
unless detail provenance or a linear path selects v4.

S5 adds **Markers** immediately after Settlements. These compact geometric symbols have no
hand-drawn wobble and are centred at (32,32) inside the existing design box. Dot (hamlet/village)
is a filled diameter-9 circle; Big dot (town) is diameter 14. Ringed dot (city) combines a
diameter-8 core with a radius-8 outer outline. Double ring (fortress/port town) has outlines at
radii 5 and 9.5 with a transparent centre and gap. Star circle (capital) has a radius-10.5 light
parchment disk, an ink outline and a filled five-pointed star of alternating radii 7 and 3.25.
Square dot (castle/keep) is a filled 10-unit square. Every outline is 1.5 units wide; the overall
widths at scale 1 are 9, 14, 17.5, 20.5, 22.5 and 10 units. Theme ink colours all ink paints;
the capital backing follows the existing light-colour treatment. Only palette previews are
magnified (2.25x); Symbol scale scales the complete on-map artwork and strokes proportionally.

Single, Scatter, independent R2 controls, land filtering, locks, history, depth and Places names
and notes use the ordinary symbol contracts. Random variant chooses only within Markers,
including the chosen kind. Selection, erasure and hover test the painted footprint after scale,
rotation and mirror, including painted edges but excluding transparent corners, centres and gaps.
A transparent front marker lets the depth-front eligible symbol behind receive the hit.
Pictorial/custom hit boxes are unchanged; marker selection outlines still show the full design
box but do not enlarge hits. Canvas, PNG, tiled PNG and vector SVG share artwork and depth.
World Generate can add markers with Settlement style set to Markers; Keep existing retains
manual markers and replacement removes them.

**S5 compatibility is one-way**: pre-S5 readers reject files containing `dot`, `big-dot`,
`ringed-dot`, `double-ring`, `star-circle` or `square-dot` as unknown kinds. Files without those IDs
gain no S5-specific restriction. Valid older v1-v4 files open without migration. No fields or file
version are added; ordinary Save remains v3 unless detail provenance or a linear path requires v4.

S6 appends six original illustrated **Settlements**, drawn in three-quarter view with pitched red
roofs, cream wall faces, stone greys and ink outlines at the native 64-unit design size:
**Walled town** encloses houses in a curved stone wall with a gate tower; **Castle town** gathers
houses below a hilltop keep and towers; **Cathedral city** has a tall spire, several towers and many
red roofs; **Market town** surrounds a visible square with dense houses and a small tower;
**Manor** has one dominant house, outbuildings and a fence; **Harbour town** combines quay houses,
a lighthouse and a moored boat. They inherit Single, Scatter, independent randomisation, R3 Shade
and Random shade, undoable shade edits, automatic depth and transformed pictorial hit boxes.
Random variant now samples all twelve Settlements choices, including the selected kind; browsing
another category does not change that pool. Existing records are never rerolled. Theme mapping,
shade and geometry are shared by canvas, PNG, tiled PNG and vector SVG.

World Generate can create S6 kinds for Illustrated settlements. Same-size Keep existing retains manual S6
records unchanged; replacement and resized generation do not carry them over.
**S6 compatibility is one-way**: valid older v1-v4 files open without migration, but pre-S6 readers
reject files containing `walled-town`, `castle-town`, `cathedral-city`, `market-town`, `manor` or
`harbour-town` as unknown kinds, even at a recognized file version. Files without these IDs gain
no S6-specific restriction. No artwork is embedded and no fields or versions are added; ordinary
Save remains v3 unless detail provenance or a linear path selects v4.

S7 appends four original **Mountains** designs after the five existing choices. **Blended peak**
has one summit with short foothill hatches; **Blended range** has three overlapping summits;
**Foothills** has low rounded humps with fading hatching; **Shaded peak** contrasts a lit face with
a hatched shadow face. S8 gives these four designs slightly translucent bodies (about 85% opacity)
and a continuous fill fade to full transparency over roughly the lower 40% of the silhouette.
Short shadow-side hatches become progressively fainter down the slopes, without a bottom ink line
or horizontal fill bands. The fade follows the symbol's local vertical axis through scale, rotation
and mirroring. Each translucent paint multiplies incoming alpha through the same shape-opacity
mechanism as Fog; shade changes fill colours, not strokes or opacity. All other artwork is unchanged.
Existing S7 placements adopt this new look without changing saved placement fields or file versions;
fade metadata belongs only to artwork and is not accepted on saved placements.

Single, Scatter, independent R2 controls, R3 shade, stable stored-y/x depth, Places and history
retain their normal contracts. Random variant samples all twelve Mountains kinds from any Mountains
selection, independent of Generate's Mountain style. Canvas, PNG, adjacent PNG tiles and vector
SVG share art, theme colours, shade, transforms, fades and Symbols visibility.

The optional own generation key `mountainStyle` accepts only `classic`, `blended` or `sketched`.
Omitted, inherited and explicit Classic normalize to the existing four-field options shape; only
Blended and Sketched are forwarded (and recorded in provenance and presets). Invalid own values
(including undefined) and unknown keys are rejected at existing editor, worker and
direct-generation boundaries. Kind substitution occurs after decoration
placement, including the Mountain and Hill choices in Snow, Hills and Rocks, without consuming
random draws or changing Classic output.

**S7 compatibility is one-way**: valid older v1-v4 files open without migration, but pre-S7 readers
reject `blended-peak`, `blended-range`, `foothills` and `shaded-peak` as unknown kinds even when they
recognize the format version. Files without these IDs gain no S7-specific restriction. Save stores
kind IDs and supported symbol properties, never vector art or Mountain style. No fields or file
versions are added; ordinary Save remains v3 unless detail provenance or a linear path requires v4.

**Sketched mountains and Sea snake** append three original **Mountains** designs and one
**Creatures** design. **Sketched peak**, **Sketched range** (three overlapping peaks) and
**Sketched ridge** (a long low ridge usable as foothills) are broad, low, ink-sketched mountains:
curved slopes, a thin ink ridge along the top only with an open base, a light stone face, a darker
shadow face right of a curving spine with short brown hatches, and a few ground strokes. **Sea snake**
is a slim teal serpent with a finned head, an eye, two low body arches and a tapering tail above short
water lines, distinct from the bulky Sea serpent. Generate's **Sketched** Mountain style swaps
Mountain to Sketched peak, Mountain trio and Mountain range to Sketched range and Hill to Sketched
ridge after decoration placement; terrain, biomes, positions, scales and order equal the Classic
run for the same seed, and Classic and Blended output and the generator version are unchanged.
The new kinds work in every theme, export, Scatter and Random variant; like other mountains, the
sketched kinds are cleared around generated settlements. Older readers reject the new kind IDs as
unknown; no file version changes. Maps generated with Sketched also record `mountainStyle: 'sketched'`
in their generation provenance, which older editors reject as an invalid Mountain style even when
no sketched symbol remains on the map.

**Horses and Mine** append two **Creatures** after Camel and one **Landmarks** design after Cave.
**Horse** is a chestnut horse standing proud in side view with a dark flowing mane and tail, a white
blaze and ink outline, about the size of the Deer; **Wild horses** is a small herd of three
overlapping horses at different depths, the grey and light chestnut at the back smaller than the bay
in front. **Mine** is a dark mine entrance dug into a small rocky hillside, framed by two timber posts
under a lintel, with an ore cart on short rails and a pick leaning beside the entrance. Like the
sketched additions they are listed in `SKETCHED_ADDITION_KINDS` (outside the S8/TH1 output pins) and
tested in `sketched-symbols.spec.ts`; Parchment and Monochrome recolour them like other creatures and
landmarks. Generate never places them. Older readers reject the new kind IDs as unknown; no file
version changes.

**Storm cloud, Tornado, Volcano, Sheep and Cow** append two **Weather** designs after Cloud, one
**Landmarks** design after Mine and two **Creatures** after Wild horses. **Storm cloud** is a dark grey
cumulonimbus with a darker underside, an ink-outlined yellow zig-zag lightning bolt and slanting rain
streaks; **Tornado** is a grey funnel of swirling bands under a dark cloud base, bending as it narrows
to the ground into a brown dust swirl with flying debris. **Volcano** is a cone of dark rock with a
crater at the top, glowing lava streams running down its shaded side from the crater and a smoke plume
rising above it. **Woolly sheep** (label distinct from the Sheep resource) has a scalloped white fleece,
dark face and legs; **Cow** is a black-and-white cow with horns, a pink muzzle and udder; both are side
views about the size of the Deer, like the other land creatures. They are listed in
`SKETCHED_ADDITION_KINDS` (outside the S8/TH1 output pins), drawn in
`weather-volcano-livestock-art.ts` and tested in `weather-volcano-livestock-art.spec.ts`; Parchment
and Monochrome recolour them like other weather, landmarks and creatures. Generate never places them.
Older readers reject the new kind IDs as unknown; no file version changes.

**Pictogram markers** append fourteen story and strategy pictograms to **Markers** after Square dot,
in a compact bold map-marker style with the shared ink outline and about the footprint of the Star
circle (inside a 28-unit square at the centre of the design box, so the Markers palette preview shows
them whole): **Battle** (two crossed swords), **Skull** (skull and crossbones), **Pickaxe**, **Axe**
(woodcutter's axe), **Scythe**, **Hammer** (smith's hammer), **Bow** (bow with a nocked arrow),
**Shield** (heater shield, red and gold), **Flag** (red banner on a pole), **Treasure** (open chest
heaped with gold), **X marks the spot** (bold red brushed X), **Campfire** (crossed logs and flame),
**Quest** (exclamation mark in a gold circle) and **Unknown** (question mark in a pale blue circle).
Coloured uses small accents: steel blades, brown wooden handles, gold and red. Parchment and Monochrome
recolour them like other symbols (sepia paper tones, and neutral paper with neutral ink in Parchment
(tinted) like the other Markers; Monochrome greys). They are hit on that 28-unit square, not the whole
design box. They are listed in `PICTOGRAM_MARKER_KINDS` (outside the S8/TH1 output pins) and tested in
`marker-art.spec.ts`. They are not settlements: the settlement export skips them, while the dot markers
are still exported. Generate never places them. Older readers reject the new kind IDs as unknown; no
file version changes.

**People** is a category after Creatures with eleven full-body standing
figures in three-quarter view facing right and a **Siege engine**, in the illustrated ink-outline style
of the creatures and about the height of the Deer (art in `src/app/map/people-art.ts`): **Farmer (man)**
(straw hat, tunic, pitchfork), **Farmer (woman)** (dotted headscarf, dress and apron, basket of grain),
**Farmer (child)** (a smaller figure in a simple tunic with a sheaf of wheat), **Warrior (man)** (nasal
helmet, mail under a red surcoat, sword at the ready), **Warrior (woman)** (open helmet, long braid,
fitted breastplate, sword), **Shield warrior (man)** (round painted shield in front, spear),
**Shield warrior (woman)** (kite shield, spear, braid), **Bowman** and **Bowwoman** (hood, quiver on the
back, longbow held out), **Lord** (crown, crimson cloak with ermine trim, sceptre) and **Lady** (circlet,
long gown and cloak); the siege engine is a wooden trebuchet on wheels with a counterweight and a stone
in its sling. Men are told apart by beards and short hair, women by long hair, braids, headscarves and
gowns. The kinds are listed in `PEOPLE_KINDS` (outside the S8/TH1 output pins) and tested in
`people-art.spec.ts`.

Every person kind (all but the siege engine) has an optional per-item **skin** field, one of `light`,
`fair`, `medium`, `olive`, `brown` or `dark` (`src/app/map/person-skin.ts`); absent means `medium`. The
art paints skin (faces, necks, hands, bare arms and legs) in a placeholder colour, and drawing replaces
it with the tone before any theme rule, so the canvas, PNG/JPEG, tiles, SVG, detail maps, the legend and
palette thumbnails (Medium) share one mapping. The six tones are evenly spaced in lightness, so
Parchment and Monochrome, which convert colours by lightness, keep them as distinct steps. With **Place
symbol** and a person chosen (no imported icon), Properties shows a **Skin tone** row of six swatches
with the current tone checked; it sets the remembered tone of new people, including scatter and Random
variant (a variant that lands on the siege engine gets no tone). With **Select symbol** and a person
selected, the same row edits that person as one undo step. The row is absent for other kinds.

The project file accepts `skin` only on a person kind with one of the six values and writes it only
when not `medium`; `skin` on any other kind or with any other value rejects the file. People are not
settlements: the settlement export skips them. Generate never places them. Older readers reject the new
kind IDs and the `skin` key; no file version changes.

**Beastfolk** is the last built-in category, after People: upright animal-folk in the eleven roles of
the People (no siege engine), with the same clothing, gear and poses (art in
`src/app/map/beastfolk-art.ts`, which reuses the People body parts, and `beastfolk-heads.ts`): **Beast
farmer (male)** (straw hat, pitchfork), **Beast farmer (female)** (headscarf, apron, basket),
**Beast farmer (cub)** (a smaller figure with a larger head and a sheaf of wheat), **Beast warrior (male)**
and **(female)** (nasal helmet or open cap, sword; the female with a braid of head fur), **Beast shield
warrior (male)** and **(female)** (round or kite shield, spear), **Beast archer (male)** and **(female)**
(hood, quiver, longbow), **Beast chieftain** (gold crown, crimson cloak, shaggy pelt, a necklace of bone
fangs and a staff crowned with bone horns) and **Beast chieftess** (gold circlet with a gem, gold collar,
gown and cloak). Every beast has fur-coloured paws, a tail behind it and, where bare, feet on their toes;
the females have eyelashes. The kinds are listed in `BEASTFOLK_KINDS` (outside the S8/TH1 output pins)
and tested in `beastfolk-art.spec.ts`.

Every beast has an optional per-item **species** field, one of `wolf`, `bear`, `fox`, `boar`, `cat` or
`lizard` (`src/app/map/beast-species.ts`); absent means `wolf`. The species swaps the head, paws, feet and
tail: a grey wolf with a long muzzle and pointed ears, a brown bear with round ears and a broad snout, an
orange fox with a white muzzle and large dark-tipped ears, a dark brown boar with a bristly mane, a flat
snout and tusks, a tawny striped cat with whiskers, and a green scaly lizard with a spiny crest and a thick
tail. Heads are drawn at a per-body head anchor and scale (`BEASTFOLK_HEAD_ANCHORS`; the cub's is smaller)
wearing the body's headgear: helmets, hats, scarves and hoods cover the skull with the ears poking out
(a bear's round ears peek out from behind), crowns and circlets sit in front of the ears. Every kind is
prepared in every species once; the catalogue art is the wolf and drawing picks the species' art before
any theme rule, so the canvas, PNG/JPEG, tiles, SVG, detail maps and the legend share one mapping;
palette thumbnails show the wolf. Parchment and Monochrome convert the colours by their usual rules, and
the species stay apart by their heads and tails. With **Place symbol** and a beast chosen (no imported
icon), Properties shows a **Species** row of six head swatches (named on hover) with the current species
checked; it sets the remembered species of new beasts, including scatter and Random variant. With
**Select symbol** and a beast selected, the same row edits that beast as one undo step. The row is
absent for other kinds.

The project file accepts `species` only on a Beastfolk kind with one of the six values and writes it
only when not `wolf`; `species` on any other kind or with any other value, or `skin` on a beast, rejects
the file. Beastfolk are not settlements: the settlement export skips them. Generate never places them.
Older readers reject the new kind IDs and the `species` key; no file version changes.

**Symbol attributes** (`src/app/map/symbol-attributes.ts`): skin tone, species, roof colour, sail colour
and fruit share one mechanism. Each attribute names its kinds, values, default, Properties row label and
picker category; the placed symbol keeps an optional field per attribute, written to the file only on a
kind that carries it and only when not the default (any other value, or the field on another kind,
rejects the file). Placement (click, scatter and Random variant) applies the remembered values, Select
symbol edits one as one undo step (`symbol-attribute` history entry), and drawing applies every attribute
to the art before any theme rule, so the canvas, PNG/JPEG, tiles, SVG, detail maps, the legend and
thumbnails agree; absent fields draw the very same art as before. The art helpers in `attribute-art.ts`
recolour art by a colour map, swap prepared variants and lay stripes, each cached per art and value. In
Place symbol a row shows only while its category is the open picker category (Skin tone, Species and
Fruit also need a kind that carries it chosen); in Select symbol it shows for a selected item that
carries it (`SymbolAttributeProperties`).

- **Roof colour** (`roof`, `settlement-roof.ts`): every Settlements kind but the Camp, classic and 3D;
  `default` (absent, the mixed red and blue roofs), `red`, `blue`, `slate`, `green`, `brown`, `ochre`,
  `purple`, `black`. A colour maps every roof colour (the classic tile and thatch roofs, the 3D tile and
  slate tones, also on cone and spire roofs, the well and the lighthouse cap and bands) to the hue at the
  same lightness relative to the classic red roof, so lit and shaded planes stay apart. The Port's
  warehouse, drawn without a roof, gets one over its gable for a chosen colour. Row: **Roof colour**,
  Settlements, shown only while a roofed settlement is chosen.
- **Sail colour** (`sail`, `ship-sail.ts`): `ship`, `sailing-ship`, `iso-ship`, `iso-sailing-ship`;
  `white` (default), `cream`, `red`, `black`, `blue`, `green`, `striped`. Colours keep each sail tone's
  lightness relative to the white sail (3D highlights and folds stay); `striped` lays red vertical stripes,
  shaded like the cloth beneath, over every other band of the white sails, about seven across the widest
  sail, with the sail outlines redrawn on top. Ports' boats are not affected. Row: **Sail colour**, Sea, shown only while a ship is chosen.
- **Fruit** (`fruit`, `tree-fruit.ts`, art in `fruit-tree-art.ts`): the new Trees kinds **Fruit tree**
  (`fruit-tree`, a round-crowned tree with fruits dotted in the crown) and **Orchard** (`fruit-trees`,
  three fruit trees), after Desert bush; `apple` (default, red, dimpled), `pear` (yellow-green,
  pear-shaped), `citrus` (orange), `lemon` (yellow, pointed ovals), `cherry` (dark red pairs on stems),
  `plum` (purple ovals). Every fruit of each kind is prepared once; the catalogue art is the apple tree.
  The kinds are listed in `FRUIT_TREE_KINDS` (outside the S8/TH1 output pins); Generate never places them;
  Random variant in Trees includes them. Row: **Fruit**, Trees, with a fruit tree chosen or selected.

Older readers reject the `roof`, `sail` and `fruit` keys and the fruit tree kinds; no file version changes.

S9 adds **Creatures** immediately after Weather, with ten original ink-outlined vector designs
readable at the native 64-unit size: **Deer** is an antlered stag; **Wolf** howls; **Brown bear**
has a heavy brown body; **Polar bear** has a light fill and visible ink outline on snow;
**Camel** has a single hump and caravan saddle; **Beaver** has a flat tail beside a small log;
**Flying dragon** spreads its wings above a faint shadow; **Griffin** combines an eagle head,
feathered wing and lion body; **Eagle** soars with spread wings; **Sea serpent** raises coils
above waves. Terrestrial creatures and Griffin use side views. There are no bundled assets.
The later **Sea snake** addition (see Sketched mountains and Sea snake) brings Creatures to eleven, and the later **Horse** and **Wild horses** (see Horses and Mine) to thirteen, and **Woolly sheep** and **Cow** (see Storm cloud, Tornado, Volcano, Sheep and Cow) to fifteen.

They use ordinary Single and Scatter placement, independent R2 controls, fixed and Random shade,
undoable shade edits, transformed design-box hits and stored-y/x depth; flying creatures have no
separate layer. Canvas, PNG, adjacent PNG tiles and vector SVG share artwork, shade, transforms
and the dragon shadow. Random variant samples all fifteen Creatures, including the selected kind,
even while browsing another category. **Only on land** skips both Sea and Water for every creature.
Explicitly uncheck it to scatter Sea serpent, Sea snake, Flying dragon, Griffin or Eagle over sea.
Selecting artwork never changes this checkbox; with it off, Random variant still samples all
fifteen kinds, not a habitat-filtered pool. Generate places no land Creatures; only the Extras' **Sea creatures** option adds Sea serpents and Sea snakes.

**S9 compatibility is one-way**: valid older v1-v4 files still open without migration, but pre-S9
readers reject any file containing `deer`, `wolf`, `brown-bear`, `polar-bear`, `camel`, `beaver`,
`flying-dragon`, `griffin`, `eagle` or `sea-serpent`, even at a recognized file version.
Files without these IDs gain no S9-specific compatibility restriction. Save stores ordinary
symbol records, not artwork, assets or creature-specific fields; ordinary Save remains v3
unless detail provenance or a linear path selects v4.

### Imported icons (A1)

- **Where**: choose **Place symbol** in the Tools strip; the Properties panel shows Symbol scale, the
  Symbol palette, **Import icons…** and (with icons) **Remove icon**. Nothing was added to the menu bar.
- **Custom category**: appears last after the eleven built-in categories only when the project has
  icons. Opening it shows icons in project order, with their thumbnails and file names (without the
  extension) as accessible names and tooltips. One placement choice is active at a time; it need not
  belong to the currently open category. Accepted imports open Custom and select the first added icon
  while Place symbol is active; a completion under another tool never switches tools. Cancelled or
  all-rejected imports leave navigation and selection unchanged. Queued and decoding imports from a
  replaced project are discarded.
- **Editing parity**: a custom symbol is placed, selected, dragged, scaled, erased, deleted, undone and
  redone like a built-in, in the same 64 × scale square; themes never recolour icons (the canvas, Export
  PNG and the palette show the original image).
- **Limits** (`assets.ts`): at most 256 KiB (262144 bytes) per file, 64 icons per project, 4 MiB of data
  URLs in total, names cut to 100 characters (`Icon` when empty). A pick that would pass the count or
  total limit imports the files in order up to the limit and rejects the rest.
- **Messages** (menu-bar alert): `Could not import icon "<file name>": <reason>.` with the reason
  `only PNG and SVG files can be imported` (the MIME type must be `image/png` or `image/svg+xml`; only
  an empty or `application/octet-stream` type falls back to the `.png` or `.svg` extension),
  `the file is larger than 256 KiB` (checked from the file size before reading),
  `the file could not be read`, `the file is not a PNG image` (no PNG signature),
  `the file is not an SVG image` (not UTF-8 or no `<svg` root), `the SVG …` (the safety scan),
  `the map already has 64 icons`, `the icons would exceed 4 MiB in total` or
  `the image could not be decoded`. When several files are rejected the first is named and
  ` <n> more file(s) were not imported.` follows. A rejected file never changes the project.
- **SVG safety** (`svg-safety.ts`, used by Import and Open): numeric character references and the five
  XML entities are decoded first, then an SVG is rejected, case-insensitively, for a `<!DOCTYPE` or
  `<!ENTITY` declaration, a `<script` element (any prefix), a `<foreignObject>`, `<iframe>`, `<embed>`
  or `<object>` element, an `on…=` event-handler attribute, `javascript:`, an `href`, `xlink:href` or
  `src` value (or a SMIL `attributeName` of href) that does not start with `#`, a CSS `url(` whose
  argument does not start with `#`, `@import`, or any backslash (CSS escapes). Shapes, gradients,
  `<use href="#id">`, `fill="url(#id)"` and an `<?xml?>` declaration are fine. SVG is only ever decoded
  as an image from its data URL; it is never inserted into the page as markup.
- **Undo**: importing and removing icons are not undo steps; Undo and Redo never add or remove icons.
- **Remove icon**: removes the active Custom icon while it is not in use. An icon is in use while a
  placed symbol or any undo or redo step (a placement, an erase or delete, or a generation that removed
  it) refers to it, so Undo and Redo can never bring back a symbol whose icon is gone. An icon looks
  unused on the map but stays in use until a new edit clears the redo stack, its steps are pushed out
  of the 100-step history, or New or Open starts a fresh history. The button shows its state as
  described in *Remove icon (A1)* above. After a removal the choice returns to the last built-in kind.
  Custom keeps its remaining icons with none checked, or returns to categories if empty. Focus moves
  from a removed or disabled control to Back (remaining icons) or Import icons (last icon). Removal is
  not an undo step. The next Save omits the icon, and a project left without icons is saved without the `assets` slot.
  The next import may reuse a freed id (`icon-<n>` counts on from the largest remaining one); the image
  cache is keyed by the data, so the new icon always shows its own image.
- **Ids** are kept within one project; each file becomes a new icon even when identical to another.
- **SVG scan: zero-padded references** (A2): numeric character references with any number of leading
  zeros are decoded like an XML parser does, so `&#x000000075;` or `&#00000000117;` (with or without the
  closing `;`, upper- or lower-case `x`) is `u` and cannot hide `url(`, `@import` or `javascript:` from the
  rules. At most 8 significant digits are read; a longer reference decodes those 8 digits to the
  replacement character U+FFFD (the value is above 0x10FFFF) and leaves the rest as text, so it never
  forms a character that a rule matches. The scan stays linear. The other rules are unchanged.

### Imported textures (A2)

- **Where**: the **Textures** section at the end of the Properties panel in Parchment and Monochrome (see
  *Textures (A2)* above). One PNG texture per area: **Land** (Land terrain) and **Sea and water** (Sea and
  Water terrain together). Not in A2: SVG textures, per-biome textures, scale or rotation controls and
  asset pack files.
- **Drawing**: in Parchment and Monochrome an area's texture is drawn instead of the procedural paper
  grain on that area, inside the coastline drawing between the fringe fills and the inner shading; the
  shading, ripples and ink outline follow unchanged. The land area is the smoothed land (even-odd over
  the coastline fill rings, so lakes are holes and belong to the sea area); the sea area is the map minus
  the smoothed land. An area without a texture keeps the procedural grain; with both textures no grain
  is drawn over the map. **Coloured** stays flat and never draws or decodes a texture.
- **Tiling**: 1 image pixel = 1 map unit, repeated from the map origin, the same on the canvas and in
  Export PNG.
- **Blend**: source-over at a fixed opacity of 0.4 (`TEXTURE_OPACITY`) over the theme colours. Multiply
  or luminosity composites were not used because the coastline is drawn on its own Konva layer on the
  canvas, where such modes would not blend with the terrain below and the canvas would differ from the PNG.
- **Monochrome**: draws a grey copy of the texture, each pixel turned into the same Rec. 601 luminance
  grey as `greyscaleColor` (alpha kept), so every drawn colour stays a grey.
- **Margin paper**: with the border frame on, the margin band uses the land texture (at the same blend)
  instead of the grain when a land texture exists, and the grain otherwise.
- **Limits**: PNG only, at most 256 KiB (262144 bytes) per file, decoded 1 to 1024 pixels wide and high.
- **Import messages** (menu-bar alert): `Could not import texture "<file name>": <reason>.` with the
  reason `only PNG files can be used as textures` (MIME type `image/png`, or an empty or
  `application/octet-stream` type with a `.png` name), `the file is larger than 256 KiB` (checked from
  the file size before reading, and again after), `the file could not be read`,
  `the file is not a PNG image`, `the image could not be decoded` or
  `the image must be 1 to 1024 pixels wide and high`.
- **Lifecycle**: New gives no textures; Open gives exactly the file's textures; theme changes (also to
  Coloured and back), Generate (both keep modes), Undo and Redo keep them. Importing or removing is not
  an undo step. Textures are separate from icons: they never appear in the Custom palette, count toward
  the icon limits or go into the `assets` slot.
- **Canvas caching**: the canvas builds one repeating `CanvasPattern` per texture and theme (from the
  grey copy in Monochrome), only when the texture or the theme changes or the decoded image becomes
  ready, never on pan, zoom, wheel or painting frames; an import, removal, Open or theme switch redraws
  the coastline and decoration layers.
- **Export PNG**: in Parchment and Monochrome it waits for every texture of the project to decode, then
  draws them through the same pure code; a texture that cannot be decoded or patterned gives
  `Could not export PNG: the land texture could not be drawn.` (or `the sea texture …`, land first) and
  no download starts.

## Manual browser check for imported icons (A1)

1. Create a small PNG, a small SVG and a third small icon in a temporary folder outside the repository.
2. Open http://localhost:4800, click **Generate…**, **Generate**, then **Close**.
3. Choose **Place symbol**, click **Import icons…** and choose all three files: three thumbnails appear
   in the automatically opened **Custom** category, with no message in the menu bar.
4. Place the first two icons on land, choose **Select symbol**, select one of them and drag it. Take a
   screenshot showing both icons on the map; the symbol palette is hidden under Select symbol.
5. Choose **Place symbol**, open **Custom**, and choose a placed icon: **Remove icon** is disabled and
   its reason is shown. Choose the unused third icon and click **Remove icon**: it leaves the Custom
   category with no remaining preview checked, and both placed icons stay drawn on the map (screenshot).
6. Click **Export PNG**: a PNG downloads and no alert appears. Switch the Theme to Monochrome: the
   imported icons keep their colours while the built-in symbols turn grey.

## Layers (L1)

The **Layers** list sits at the top of the left column, above the Tools strip (see the activated features).
What each layer holds, on the canvas and in Export PNG:

- **Labels**: every label. **Symbols**: every symbol, built-in and custom. **Paths**: every river, road and
  sea route, and the line of an open path draft (its point markers stay visible).
- **Land**: the Land cells of every biome, the land side of the smoothed coastline fills, the ink
  coastline outline, the inner shading and the land grain or land texture.
- **Water**: the Sea and Water cells, the water side of the coastline fills, the sea grain or sea
  texture and the ripples.
- The border frame, the margin paper (which keeps the land texture) and the compass rose are not a layer:
  they stay under their menu-bar checkboxes and are drawn whatever the layer visibility. On-screen
  selection outlines, handles and draft markers are never hidden as a layer.

A hidden Land or Water area is drawn in one fixed, opaque, theme-independent grey, `HIDDEN_LAYER_COLOR`
`#c4c4c4`, with no grain, texture, shading or ripples on it; it is the same on the canvas and in the PNG
(not transparent). The fringe cells of the hidden side along the smoothed coast are filled in that grey too,
so the edge between the shown and the hidden terrain stays smooth. With both hidden, the whole map is grey.

Rules:

- Items of a hidden layer cannot be selected, dragged or erased: Select symbol, Select path (handles
  included), Select label, Erase symbol, Erase path and Erase label skip their hit-test, so nothing is
  selected and no control value is loaded. Hiding a layer ends an open drag of its items like a release (one
  undo step only if the item moved) and clears that layer's selection, so Delete and Backspace remove
  nothing; the selections of the other kinds stay. Hiding Paths keeps an open path draft. Showing a layer
  selects nothing.
- The tools that create items keep working on a hidden layer (Place symbol, Draw path, Add label), and so
  do the terrain and biome brushes and Generate (its decorations are added even while Symbols is hidden).
- Status note: while the active tool's layer is hidden, the status line ends with
  ` · <Layer> layer hidden`, for example `Select symbol · Symbols layer hidden` or
  `Terrain brush: Land · Size 32 · Land layer hidden`. Symbol tools belong to Symbols, path tools to
  Paths, label tools to Labels, the Land brush and every biome brush to Land, the Water and Sea brushes to
  Water, and Pan to none.
- Export PNG follows the visibility (what you see is what you export). While Symbols is hidden it does
  not load custom icons, so a broken icon cannot fail an export that draws no symbols. Texture loading is
  unchanged, so a broken texture can still fail an export with its area hidden.
- Visibility is saved in the project file as `settings.hiddenLayers` (see the file format); New and Open
  take the visibility of the new project. A toggle is not an undo step.
- The canvas switches cheaply: the path, symbol and label groups of the Konva items layer (D3a) are
  hidden with `visible(false)`; the compass, margin and frame groups are never hidden by an item toggle.
  Hidden terrain is covered by a mask image per area inside the terrain layer (no new Konva layer), built
  once the first time the area is hidden (one pass over the cells; on a 512 × 512-cell map about 1 MiB per
  mask) and kept in step per stroke rectangle; a toggle then only flips its visibility and redraws the
  coastline from the cached geometry and paper look. The raster, the coastline geometry, the paper look and
  the texture and grain patterns are never rebuilt on a toggle.

## Manual browser check for layers (L1)

1. Open http://localhost:4800 in a 1280 × 720 window. The **Layers** list (Labels, Symbols, Paths, Land,
   Water, each with an eye button) sits above the Tools strip; the menu bar is on one row; scroll the Tools
   strip down to **Erase label** and click it to check every tool button is reachable.
2. Click **Generate…**, **Generate**, then **Close**. Place a symbol, draw a path (Enter finishes) and add a
   label. Take a screenshot.
3. Click **Hide Symbols** (screenshot: no symbols, everything else intact), then **Hide Labels**
   (screenshot: no labels either), then **Hide Water** (screenshot: the sea and lakes are flat grey with no
   ripples; the land keeps its ink coastline).
4. Choose **Select symbol** and click where the symbol was: nothing is selected and the status line ends
   with `Symbols layer hidden`.
5. Click **Show Water**, **Show Labels** and **Show Symbols**. The final screenshot matches the one from
   step 2.
6. Switch the Theme to **Parchment** and hide **Land**: the land is flat grey with a smooth edge, no ink
   outline, inner shading or grain, and the sea keeps its grain and ripples. Export PNG shows the same.

## Layer locks (L2)

Each row of the **Layers** list has a padlock button after the eye button and the name (**Lock <Layer>**
/ **Unlock <Layer>**). While a layer is locked:

- **Symbols, Paths, Labels**: Place symbol, Draw path (no draft is started or extended) and Add label place
  nothing; Select, drag, Erase and Delete/Backspace act on nothing of that layer (Delete falls through to the
  selected item of an unlocked kind). The Properties controls (palette, Symbol scale, Path kind and width,
  every label field) stay enabled but change only the defaults of the next item, because no item of a
  locked layer can be selected. Add label shows no `Label not placed` message; the status note explains why.
- **Land, Water** (per cell): during a terrain or biome stroke a cell changes only when neither its current
  area nor its resulting area is locked (Land cells are the Land area, Water and Sea cells the Water area).
  With Land locked the Land brush and every biome brush change nothing, and the Water and Sea brushes
  leave Land cells alone but still turn Sea into Water and Water into Sea. With Water locked the Water and
  Sea brushes change nothing, the Land brush leaves Water and Sea cells alone, and biome brushes still
  repaint Land. A stroke that changes no cell adds no undo step.
- **Generate** is blocked while it would change a locked layer: Land and Water always; Symbols when
  Decorations is on or Keep existing is off; Paths and Labels when Keep existing is off. A blocked request
  sends nothing to the generator, shows no confirmation, and the dialog status line reads
  `Map not generated: the Land layer is locked.` (two layers: `the Symbols and Water layers are locked.`,
  more: `the Labels, Symbols and Paths layers are locked.`, in Layers-list order, naming only the blocking
  layers). A lock set while a generation runs discards its result with the same message.
- **Status note**: after the L1 text (and its hidden note), one ` · <Layer> layer locked` per locked layer
  of the active tool: symbol, path and label tools use their layer, biome tools Land, and the Land, Water
  and Sea terrain tools Land then Water (for example `Select symbol · Symbols layer hidden · Symbols layer
  locked`). Pan has none.
- **Locking ends interactions**: locking Symbols or Labels ends that kind's drag like a release and clears
  its selection; locking Paths also finishes an open draft like Enter (2 or more points become a path, one
  point is dropped), so a later undo, redo or generation never commits it onto the locked layer; locking
  Land or Water ends an open stroke. Unlocking ends nothing.
- **Not blocked**: undo and redo (they apply every step, also on locked layers), New, Open, Save, Export PNG,
  the Theme, Border frame and Compass rose, icon and texture import and removal, pan and zoom, tool selection
  and the eye toggles. New gives no lock; Open gives the file's locks.
- Locks never change drawing: the canvas does not redraw on a toggle and Export PNG is identical with or
  without locks. A locked layer can also be hidden; the two states are independent and both saved.
- **Compact left column**: the Layers list rows are one short line each (eye, name, padlock; buttons at
  least 20 × 20 px), and the Tools-strip group gap is smaller, so at 1280 × 720 the Layers list and the
  View and Terrain groups are visible without scrolling; the Tools strip still scrolls for the later groups.

## Manual browser check for layer locks (L2)

1. Open http://localhost:4800 in a 1280 × 720 window. With the Tools strip scrolled to the top, take a
   screenshot of the left column: the whole Layers list (five one-line rows, each with an eye, the name and
   a padlock) and the View and Terrain groups are visible without scrolling. Note the Tools strip's
   `scrollHeight` and `clientHeight`.
2. Click **Generate…**, **Generate**, then **Close**. Place a symbol (Place symbol) and add a label (Add
   label). Screenshot.
3. Click **Lock Symbols**. With **Select symbol** try to drag the symbol, and with **Place symbol** click to
   place a new one: nothing changes and the status line ends with ` · Symbols layer locked`. Screenshot.
4. Click **Lock Land**, choose the **Sea** brush and paint across land: the land stays. Screenshot.
5. Open **Generate…** and press **Generate**: no confirmation appears and the status line reads
   `Map not generated: the Land layer is locked.` Close the dialog.
6. Click **Unlock Symbols** and **Unlock Land** and repeat steps 3 and 4: the symbol moves, a new one
   appears and the Sea brush removes land. Screenshot.

## Layer order (L3)

The **Labels**, **Symbols**, **Paths** and **Regions** rows of the Layers list can be reordered with their **Move <Layer>
up** / **Move <Layer> down** buttons (keyboard: Tab to the button, Enter or Space). Land and Water stay at
the bottom, in that order. The row order is the drawing order: the top row is drawn last, in front.

- **Drawing rule** (canvas and Export PNG, through `itemDrawSteps` in `layer-order.ts`): terrain raster,
  coastline with the paper look, then the item layers bottom to top, with the **compass rose directly under
  the topmost item layer** and the **margin paper of the border frame directly under the labels**, then the
  **frame lines on top**. On screen the overlay (selection outlines, path draft markers, handles) stays above
  everything. M2 adds Regions as the bottom item in the default order:
  Labels, Symbols, Paths, Regions → regions, paths, symbols, compass, margin, labels.
  All four item layers can move. A valid older three-item order, in a file or passed directly to a
  runtime helper, has Regions appended at the bottom without rearranging its other items.
  The Resources layer adds a fifth movable item, directly above Symbols by default (regions, paths,
  symbols, resources, compass, margin, labels); orders without it get it directly above Symbols, and the
  compass is placed as if Resources were absent (see *Resources layer*). The Crests layer adds a sixth,
  directly above Resources by default, with the same rules (see *Crests layer*).
- Consequence: an item layer above the Labels is drawn over the margin paper in the frame band (for example
  a road running into the margin stays visible there with Paths on top), while the default order hides
  paths and symbols under the margin paper.
- Hidden item layers are skipped at their step; the compass and margin keep their rule positions.
- On the canvas (since D3a) the paths, symbols, compass, margin and labels are Konva groups inside one
  items layer, with the frame-lines group always on top; the compass and margin have groups of their own,
  so each can sit at its place and hiding an item layer never hides them. A move only restacks the groups
  (`moveToTop` on each group in `itemGroupOrder` order, in `applyLayerOrder`; no Konva layer moves) and
  redraws the items layer; it rebuilds no raster, coastline, paper look or texture pattern.
- A move is not an undo step: undo and redo never change the order, New gives the default and Open the
  file's order. Hit-testing is unchanged: each Select or Erase tool hits only its own kind, and
  Delete/Backspace still deletes the selected symbol, else path, else label. The Generate dialog, lock
  messages and hidden-layer status notes are unchanged.
- The left column is 1rem wider than in L2 (the Layers list and the Tools strip together), so a row fits
  the eye, the full name, the move pair and the padlock, all at least 20 × 20 px.

## Manual browser check for layer order (L3)

1. Open http://localhost:4800. Click **Generate…**, **Generate**, then **Close**.
2. Place a symbol (Place symbol), draw a road across it (Draw path, Path kind Road, Enter), and add a label
   over both (Add label).
3. Press **Move Paths up** twice (order Paths, Labels, Symbols): the road is drawn in front of the symbol
   and the label. Screenshot.
4. Press **Move Labels up** (order Labels, Paths, Symbols): the label is in front of the road, the road still
   in front of the symbol. Screenshot. Save, Open the file again: the order is kept.
5. In a 1280 × 720 window with the Tools strip scrolled to the top, take a screenshot of the left column:
   the whole Layers list (one line per row, full names, eye, move and lock buttons, the top *up* and bottom
   *down* disabled) and the View and Terrain groups are visible without scrolling.

## Export dialog (X1)

- **Where**: **Export…** in the menu bar, directly after **Export PNG** and before **Generate…**. It opens the
  modal **Export map** dialog, built like the Generate dialog: focus moves to the first enabled control,
  Tab and Shift+Tab wrap inside the dialog, **Close**, the mouse-only **×** (*Close dialog*) and **Escape**
  close it and return the focus to **Export…**; clicking the backdrop does nothing. While it is open no
  editor shortcut (undo, redo, Delete/Backspace, Enter, Escape for paths) acts and the canvas ignores Space,
  the wheel and pointer presses (`modalDialogOpen` in the store gates MapEditor and MapCanvas).
- **Controls**: **Format** PNG or JPEG; **Quality** (shown only for JPEG) from 0.5 to 1 in steps of 0.05,
  as a slider and a number box (*Quality value*) kept in sync, typed values snapped and clamped
  (`normalizeExportQuality`, blank or non-numeric input keeps the previous value); **Scale** 1x, 2x or 4x
  with the output size, for example `Output size: 4096 × 4096 px` for a 2048 map at 2x.
- **Defaults and remembering**: PNG, quality 0.9, 1x. The choices live in the store: they are kept across
  Close and reopening, New and Open while the editor is open, are not undo steps and are never written to the
  project file (Save output is unchanged).
- **Cap**: at most 16384 px on a side (`MAX_EXPORT_SIDE`) and at most 100000000 pixels
  (`MAX_EXPORT_PIXELS`, 100 megapixels); exactly the cap is allowed and the side cap is checked first. A scale
  over the cap for the current map is disabled, with its reason under the Scale radios, for example
  `4x would be 16384 × 16384 px, more than 100000000 pixels` on a 4096 map. A 2048 map allows 4x
  (8192 × 8192); an 8192 map allows only 1x. If the remembered scale is refused for the current map, the
  status line shows the reason and **Export** is disabled until an allowed scale is chosen; the remembered
  scale is not changed. The encoder checks the same rule again before it creates any canvas.
- **Picture**: the same shared pure drawing code as Export PNG, with every current feature (theme and paper
  look, textures, icons, curved labels, frame, compass, hidden layers left out, the layer order); on-screen
  highlights never appear. Above 1x the terrain raster is rendered at 1 px per map unit into a scratch
  canvas and magnified **nearest-neighbour** (`imageSmoothingEnabled = false`), so cells stay sharp; every
  later step is drawn in map units under `scale(s, s)`, so the coastline, paper grain, ripples, paths,
  symbols, labels, frame and compass stay crisp. Imported texture patterns are magnified with the map
  (smoothing on), so the tiles sit where they sit at 1x.
- **JPEG**: no transparency; the whole image is first filled with opaque white `#ffffff`. A browser that
  returns another type than `image/jpeg` is reported as `this browser cannot encode JPEG images`.
- **File names**: the project-based name as today, `.png` or `.jpg`, with `@2x` or `@4x` before the
  extension above 1x: `untitled-map.png`, `untitled-map.jpg`, `untitled-map@2x.png`, `my-kingdom@4x.jpg`.
- **Running and status**: **Export** sets the status line to `Exporting…` and disables Export and the
  options until the export ends (Close stays enabled); the drawing starts after one macrotask so the status is
  painted first. Success: `Exported <file> (<W> × <H> px).`, the dialog stays open. Failure:
  `Could not export image: <reason>.` in the status line, nothing is downloaded. Closing during an export
  keeps it running; its file still downloads and reopening shows `Exporting…` or the final status (kept in
  the store until the next Export).
- **Picture at the press**: `PngEncoder.encode` copies the project (rasters, symbols, paths, labels,
  settings, icons, textures) as soon as it is called, before it waits for icons and textures, so edits
  made after closing the dialog during an export do not reach the image. Export PNG uses the same copy.
- **Styles**: both modal dialogs share `src/app/editor/_modal-dialog.scss` (shell, slider, notes and
  action-button mixins); each dialog stylesheet adds only its own rules.
- **Large exports**: drawing and encoding run on the main thread, so a 4x export of a 2048 map (8192 × 8192,
  a 256 MiB canvas plus a 16 MiB scratch canvas) freezes the editor for its duration. A worker with
  OffscreenCanvas is later work if needed.
- **Not in X1, X2 or X3**: print sizes, DPI metadata, PDF and other formats. SVG export is X3 (see below).

## Manual browser check for the Export dialog (X1)

1. Open http://localhost:4800 in a 1280 × 720 window. Click **Generate…**, **Generate**, then **Close**.
   Switch **Theme** to **Parchment** and tick **Border frame** and **Compass rose**.
2. The menu bar is one row (about 34 px high) and **Export…** sits between **Export PNG** and **Generate…**,
   with no control clipped or wrapped.
3. Click **Export…**, choose **JPEG**, set quality **0.8**, choose **2x** and press **Export**: the status line
   reads `Exporting…`, then `Exported untitled-map@2x.jpg (4096 × 4096 px).`, and a 4096 × 4096 JPEG with
   that name downloads; no error shows.
4. Choose **4x**: the dialog shows `Output size: 8192 × 8192 px`. Screenshot.
5. Press **Escape** (the focus returns to **Export…**), then click **Export PNG**: `untitled-map.png`
   downloads at 2048 × 2048 and no dialog opens.

## Export dialog: tiles (X2)

- **Controls**: after the Scale group and its `Output size` line, the **Layout** group has the native radios
  **Single image** (default) and **Tiles**. With Tiles chosen, the **Tile size** group (**2048 px**,
  **4096 px**, default 4096) follows, then the grid line, for example `2 × 2 tiles of 4096 px` or
  `1 × 1 tile of 4096 px`, and the Scale group also offers **8x**. All are disabled while an export runs.
  There is still no checkbox in the dialog. Layout and Tile size are remembered like the X1 choices
  (across Close, New and Open), are not undo steps and are never saved in project files.
- **Single image** is the X1 export, unchanged. A remembered 8x (chosen in Tiles) stays chosen when the
  layout goes back to Single image; the status line then reads `8x is available only for tiles` and
  Export is disabled until an allowed scale or Tiles is chosen.
- **Limits in Tiles**: at most 1073741824 pixels in total (2^30, for example 32768 × 32768; exactly that
  many is allowed), at most 256 tiles (exactly 256 is allowed), checked in that order; no cap on a single
  side. A refused scale is disabled with its reason as a linked hint, for example
  `8x would be 65536 × 65536 px, more than 1073741824 pixels` or
  `8x in tiles of 2048 px would need 272 tiles, more than 256`. The archive may hold at most 2 GiB
  (entry data plus headers), checked after each tile (`the tiles would be larger than 2 GiB together`).
  Examples: a 2048 map at 8x is 4 × 4 tiles of 4096 px; an 8192 map at 4x is 64 tiles of 4096 px or exactly
  256 of 2048 px; an 8192 map at 8x is refused.
- **Delivery**: one download, a store-only (uncompressed) ZIP named `<base>@<s>x-tiles.zip`
  (`<base>-tiles.zip` at 1x), for example `untitled-map@4x-tiles.zip`, so the browser never asks about
  multiple downloads. No ZIP64, no encryption, ASCII names, entry times from the export start (local time).
  All entries sit at the archive root: `manifest.json` first, then the tiles in row-major order named
  `<base>@<s>x-r<row>c<column>.png` (or `.jpg`; no `@1x` at 1x), rows and columns from 1, zero-padded to
  the digits of the row and column counts (12 columns give `c01` to `c12`). A single 1 × 1 tile is still
  a ZIP.
- **manifest.json**: UTF-8 JSON with the keys, in order, `format` (`fantasy-map-generator/tiles`),
  `version` (1), `image` (`{width, height}` of the full output), `scale`, `tileSize`, `columns`, `rows`,
  `fileFormat` (`png` or `jpeg`) and `tiles` (row-major `{file, row, column, x, y, width, height}` in
  output pixels).
- **Drawing**: each tile is drawn on its own canvas of exactly its size by the same pipeline as the
  single image (theme and paper look, textures, icons, curved labels, frame, margin and compass, hidden
  layers, layer order) under `translate(-x, -y)`; the raster is magnified nearest-neighbour from one map-size
  scratch raster, also at 1x, so tiles join without gaps or overlaps. JPEG tiles start opaque white and use
  the chosen quality. Nothing is culled per tile.
- **Statuses**: `Exporting…` at the press, `Exporting tile k of N…` before each tile,
  `Exported <archive> (<C> × <R> tiles, <W> × <H> px).` on success,
  `Could not export image: tile k of N (row r, column c): <reason>.` when a tile fails (nothing is
  downloaded), and the X1 form `Could not export image: <reason>.` for a failure before the first tile
  (size, format, icons, textures, raster, coastline) or in the download.
- **Cancel**: a **Cancel** button between Export and Close, only while a tiled export runs. Pressing it
  shows `Cancelling…`, disables it and moves the focus to Close; the run stops after the current tile and
  ends with `Export cancelled.` with nothing downloaded. Close, × and Escape close the dialog without
  cancelling; reopening shows the progress with Cancel, or the final status.
- **Memory**: one tile canvas at a time (released before the next is made) plus one map-size scratch
  raster, released at the end, after a failure and after a cancel. The encoded tile blobs are kept until
  the archive is downloaded, so a large export may hold up to the 2 GiB cap in the browser's blob storage.
  Only Chromium was checked.
- **Main thread**: every tile repeats the whole-map drawing on the main thread; one macrotask passes between
  tiles so the editor stays responsive, but each tile freezes it briefly, and an 8x export of a large map may
  take minutes. Per-tile culling or a worker is later work.
- **Bundle**: the grid, names, manifest, ZIP writer, tile encoder and runner live in the lazy Export dialog
  chunk; the store imports only `export-tile-choices.ts`.

## Manual browser check for the tiled export (X2)

1. Open http://localhost:4800, click **Generate…**, **Generate**, then **Close**. Switch **Theme** to
   **Parchment** and tick **Border frame**.
2. Click **Export…**, choose **PNG**, **Tiles**, **4096 px** and **4x**: the dialog shows
   `Output size: 8192 × 8192 px` and `2 × 2 tiles of 4096 px`.
3. Press **Export**: the status line shows `Exporting tile k of 4…` and **Cancel** while it runs, then
   `Exported untitled-map@4x-tiles.zip (2 × 2 tiles, 8192 × 8192 px).`. Take a screenshot of the dialog.
4. In a separate shell, outside the repository, read the ZIP with `python3 -I` and `zipfile`: `testzip()`
   returns None, the entries are `manifest.json`, then `untitled-map@4x-r1c1.png`, `-r1c2`, `-r2c1`,
   `-r2c2`, and each tile's PNG IHDR (bytes 16–24) gives 4096 × 4096.
5. Export again and press **Cancel** during the run: the status ends with `Export cancelled.` and nothing
   downloads.

## Export dialog: SVG (X3)

- **Where**: **Export…** → **Format** has the radios **PNG**, **JPEG** and **SVG** (`#export-format-svg`), in
  that order. The choice lives in the store (`exportFormat()` is now `'png' | 'jpeg' | 'svg'`, set through
  `isExportDialogFormat`), is remembered while the editor is open, is not an undo step and is never saved.
- **What it hides**: with SVG chosen the dialog renders no Quality, Scale, Layout or Tile size control and
  shows the hint *SVG is exported once at the map size and scales without loss; scale, layout and quality do
  not apply.* The remembered quality, scale (also 8x), layout and tile size are kept and come back when PNG or
  JPEG is chosen again. **Output size** is the map size, Export is enabled whenever no export runs, no scale
  or tile refusal is shown, and there is no Cancel.
- **File**: one `image/svg+xml` file named like the PNG with `.svg` (`untitled-map.svg`, `northmere.svg`),
  never with `@<n>x`. The status ends with `Exported <file> (<W> × <H> px).` with the map size.
- **Same drawing**: `MapImageExporter.run` branches on SVG before the Tiles branch (`runSvg`: snapshot at the
  press, one macrotask, `SvgEncoder.encode`, one download). The encoder draws through `drawMapLayers` – the
  same function as Export PNG and the tiles – on `SvgRecordingContext`, so theme, paper look, textures, icons,
  curved labels, frame and compass, hidden layers and the layer order all apply, and on-screen highlights
  never appear. `MapDrawing` has one new optional `drawGrain` hook used for the coastline and margin grain;
  without it the PNG calls are unchanged.
- **Vector**: the coastline fringe fills, inner shading, ripples and ink outline, the paths (rivers as
  continuous ink and water compound fills, as on the canvas; sea routes dashed), the built-in symbols, the labels (straight labels as a halo
  `<text>` then a filled `<text>`; curved labels one rotated `<text>` per character), the compass rose and its
  `N`, the margin paper and both frame lines. Each painting call of the shared drawing becomes one `<path>`,
  `<rect>` or `<text>`; transforms are written as `matrix(…)`, clips as untransformed nested
  `<g clip-path>` groups, `globalAlpha` as `opacity`, miter joins get `stroke-miterlimit="10"`.
- **Embedded** (data URLs): the terrain raster, first, at 1 px per map unit with a nearest-neighbour hint
  (`image-rendering="optimizeSpeed"` plus `style="image-rendering:pixelated"`; Chromium honours it, other
  viewers may smooth the cells); one 256 × 256 paper-grain tile drawn by `drawPaperGrain` and used as a
  `<pattern>` (Parchment and Monochrome only); each imported texture as a `<pattern>` (Parchment: the stored
  data URL; Monochrome: the grey copy re-encoded as PNG) at the texture opacity 0.4; each used icon once in
  `<defs>` as an `<image>` with its stored PNG or SVG data URL, placed with `<use>`.
- **Size cap**: 16 MiB of UTF-8 (`MAX_SVG_EXPORT_BYTES`; exactly 16 MiB is allowed). The writer counts bytes
  while it builds and stops at once; the status is `Could not export image: the SVG would be larger than
  16 MiB.` and nothing downloads. Rivers on very detailed maps are the largest vector part.
- **Fonts**: label text refers to the same font family names as the canvas (`LABEL_FONT_CATALOG`).
  N1 embeds visible bundled faces with trusted font-only CSS and measured baseline alignment. System
  fonts are not embedded and may be substituted on another machine. Curved glyphs and K1 banners use
  shared Canvas measurements. Normal rasterization differences between viewers remain.
- **Safety**: XML 1.0 with a declaration, no DOCTYPE or entities, `version="1.1"`, `width`/`height` and
  `viewBox="0 0 <W> <H>"` in map units, a `<title>` with the project name (or `Untitled map`). All user text
  (label text, project name) is escaped and forbidden characters become U+FFFD. No script,
  foreignObject or event-handler attribute; the only style element is trusted bundled-font CSS.
  Every `href` is a base64 PNG or SVG data URL or an internal
  `#id`, every `url()` points to an id in the document, ids come from counters. Imported SVG icons are only
  ever an `<image>` with a data URL, never inlined markup; icon names are not written.
- **Errors**: the PNG reasons are kept (coastline, paper texture, paths, symbols, labels, border frame,
  compass rose, icon, texture, `this browser cannot draw the image`, `the map is too large to draw`); a raster
  that does not encode gives `the terrain image could not be encoded`, a grain tile that does not encode
  `the paper texture could not be drawn`.
- **Main thread**: the document is built synchronously after the `Exporting…` paint, like X1.
- **Bundle**: the writer, recorder, encoder and constants are in the lazy Export dialog chunk; only
  `export-format-choices.ts` reaches the initial bundle.
- **Not in X3**: importing SVG maps, editable layer groups, system-font embedding, PDF or print, a raster resolution
  choice, scaled or tiled SVG.

## Manual browser check for the SVG export (X3)

1. Open http://localhost:4800, **Generate…**, **Generate**, **Close**; switch **Theme** to **Parchment** and
   tick **Border frame** and **Compass rose**. Add a label with **Curve** set (for example 60) and place an
   imported icon (**Place symbol**, **Import icons…**).
2. **Export…**, choose **SVG**: Quality, Scale, Layout and Tile size disappear, the hint shows and the output
   size is the map size. Press **Export**; the status reads `Exported untitled-map.svg (2048 × 2048 px).`.
3. Save the download outside the repository and, in a separate shell, check it with `python3 -I` and
   `xml.etree.ElementTree`: it parses; the root `viewBox` is `0 0 2048 2048` and `width`/`height` are 2048;
   there is at least one `path`; a `text` holds the label characters; every image `href` is a `data:` URL;
   there is no `script` element and no attribute starting with `on`.
4. Open the SVG in Chromium and take a screenshot next to a screenshot of the canvas (or the PNG export) of
   the same map: land, sea, coastline with ripples, frame, compass, label and icon should look the same,
   apart from font rendering.
5. Optional: in Monochrome with an imported land texture, Paths moved above Labels and Symbols hidden, export
   SVG again: grey textured land, paths over the label text, no symbols.

## Manual browser check for imported textures (A2)

1. In a temporary folder outside the repository, create a small PNG texture (for example a 64 x 64
   striped or checkered image).
2. Open http://localhost:4800 at a 1280 px wide window, click **Generate…**, **Generate**, then **Close**.
3. Switch the **Theme** to **Parchment**, click the **Textures** summary in the Properties panel, then
   **Import land texture…** and choose the PNG. Take a screenshot: the texture is tiled over the land,
   the sea still shows the procedural grain, the Land state shows the file name, and the menu bar is on
   one row.
4. Switch the Theme to **Monochrome**: the land texture is drawn in greys only. Switch back to Parchment.
5. Click **Remove land texture** and take a screenshot: the land shows the procedural grain again, the
   Land state reads **No texture** and Remove land texture is disabled.

## Reference look roadmap

The layout follows the owner's reference arrangement (S2a). The finished look is planned like this:

- **Coastlines** (S5c, done): smooth Land/non-Land edges with a thin ink outline in the flat
  catalog colours.
- **Parchment look** (done): T1 adds the **Theme** select with flat Coloured, Parchment and
  Monochrome palettes for terrain, biomes, coastline, paths and symbol ink. T2 adds the procedural
  paper grain on land and sea, the inner coast shading and the ripple lines (Parchment, and a grey
  version in Monochrome). T3 adds the decorative **Border frame** and the **Compass rose**.
- **Symbols** (S3) are original hand-drawn-style vector path data built into the app, placed, moved
  and erased on the map canvas and drawn into PNG exports.
- **Importing the owner's own icons** is done in A1 (single PNG and SVG files, see *Imported icons*);
  importing the owner's own PNG textures for Land and for Sea and water is done in A2 (see *Imported
  textures*); asset pack files (ZIP or folders) are not planned.
- No third-party artwork, textures or other assets are copied into the app.
- **P1 status** (after D5): every P1 ticket of the owner's plan is merged: THEME (T1-T3), CURVE (C1, C2),
  ASSET (A1, A2), LAYERS (L1-L3), EXPORT (X1-X3) and DEBT (D1, D2, D2b, D3a, D3b, D4, D5, plus U1), so P1
  is complete. The biome borders and the land side of the coast are smooth since D5. Still out: asset
  pack files, Advanced generation, D3c and the P2 items.

## Manual browser check for the path layer (S4a2)

The Konva paths group (items layer, D3a) cannot be built under the jsdom unit tests, so check it by hand at
http://localhost:4800: the paths sit between the terrain and the symbols and follow pan and zoom;
the draft preview shows in the current style with dots at the draft points; the selected path shows
a highlight and handles that keep their screen size while zooming; an exported PNG contains the
paths but no highlight, handles or draft; a Space+double-click or middle-button double-click pans
and does not finish the draft.

## Manual browser check for the label layer (S4b2b)

The Konva labels group (items layer, D3a) cannot be built under the jsdom unit tests, so check it by hand at
http://localhost:4800: labels sit above the symbols and follow pan and zoom; the selected label's
dashed outline keeps its screen size while zooming and follows a drag; restyling a selected label
redraws it; typing in Label text and then clicking the map commits the text first; labels from an
opened file appear; an exported PNG contains the labels but no outline.

## Manual browser check for curved labels (C1)

Check in a browser at http://localhost:4800:
1. Open **Generate…**, press **Generate** and close the dialog. Choose **Add label**, set **Curve** to
   90 and click the map: the label text is arched, with its ends lower than its middle. Take a
   screenshot. Switch to **Select label** and click on the curved text near one end (away from the
   straight box): the label is selected and the dashed yellow outline follows the curved text. Take a
   screenshot. Curve −90 bends the text the other way; Curve 0 draws it straight as before.
2. In a 1280 × 720 window with a new map, take a screenshot of the menu bar: it is one row, every
   button label (including **Export PNG**, **Generate…**, **Zoom out**, **Zoom in** and **Reset view**)
   is on one line, and the **Border frame** and **Compass rose** checkboxes sit directly next to their
   labels.

## Manual browser check for label colour swatches (C2)

Check in a browser at http://localhost:4800:
1. Open **Generate…**, press **Generate** and close the dialog. Choose **Add label** and click the map,
   then choose **Select label** and click the label. In the Properties panel click the **Red** swatch:
   the label turns red on the canvas.
2. Press Tab until a Colour swatch has focus (a blue focus ring shows), then press the arrow keys until
   **Blue** is chosen: the label turns blue (each arrow move is one undo step).
3. Take a screenshot of the Properties panel: the Blue swatch has the yellow ring and the check mark,
   and the Ink and White swatches are visibly ringed on the dark panel.

## Manual browser check for the Generate dialog (S5b)

Under jsdom the canvas registers no pointer listeners and the Worker does not exist, so check by hand
at http://localhost:4800: with the dialog open, presses, drags, the mouse wheel and Space+drag over the
map paint, place and pan nothing; **Generate** shows *Generating…*, then the new landmass appears on
the canvas and **Map generated.** in the dialog; one **Undo** after closing restores the previous
terrain; Escape and **Close** return focus to **Generate…**; Tab stays inside the dialog.

## Manual browser check for Keep existing (S5d)

At http://localhost:4800:
1. Place a castle, draw a road and add a label, open **Generate…** with **Keep existing symbols, paths
   and labels** unticked: **Generate** asks with *… are removed too. Undo restores the previous map.*;
   **Replace terrain** removes the items from the canvas; after Close, one Ctrl/Cmd+Z restores the
   previous terrain, castle, road and label.
2. Press **Generate** several times with Decorations on: the trees and mountains are replaced, not piled up.
3. Tick the box: items are kept, and on painted terrain the text is *… are kept. Undo restores the previous terrain.*

## Manual browser check for coastlines (S5c)

The Konva coastline layer cannot be built under the jsdom unit tests, so check it by hand at
http://localhost:4800: painted and generated coasts and lakes show smooth edges with a thin dark ink
outline and no cell steps sticking out at 100% zoom; biome colours reach the smoothed edge; Sea/Water
edges and the map frame have no outline; the coastline sits under paths, symbols and labels and
follows pan and zoom; it updates while painting (diagonal strips stay joined) and after Undo, Redo,
Generate, New and Open; an exported PNG shows the same coastline; an all-Sea map shows none.

## Manual browser check for themes (T1)

The Konva layers cannot be built under the jsdom unit tests, so check the themes in a browser at
http://localhost:4800:
1. Open the app, open **Generate…**, press **Generate** (confirm with **Replace terrain** if asked)
   and close the dialog.
2. Switch **Theme** to **Parchment** and take a screenshot: tan land and biomes, blue-grey sea and
   water, a dark-brown coastline outline.
3. Switch **Theme** to **Monochrome** and take a screenshot: grey land, sea and biomes and a black
   coastline outline.
4. Confirm that the land, sea and coastline colours visibly change between Coloured, Parchment and
   Monochrome; trees and mountains follow (Monochrome all grey), labels keep their colours.
5. Also: **Export PNG** in Parchment shows the same colours; **Save**, **New** (back to Coloured) and
   **Open** of the saved file restore Parchment; pan, zoom, painting, Undo and Redo keep working and
   never change the theme.

## Manual browser check for the paper look (T2)

Check the paper look in a browser at http://localhost:4800:
1. Open the app, open **Generate…**, press **Generate** (confirm with **Replace terrain** if asked)
   and close the dialog.
2. Switch **Theme** to **Parchment**, zoom in on a coast and take a screenshot: fine paper grain on
   land and sea, a darker shaded band just inside the coastline (also around lakes), and thin ripple
   lines in the sea that follow the coast and fade outward.
3. Switch **Theme** to **Monochrome**: the same look in greys.
4. Switch **Theme** to **Coloured** and take a screenshot: the flat T1 colours again, with no grain,
   shading or ripples.
5. Also: pan and zoom stay as smooth as in Coloured; painting land moves the shading and ripples
   with the coast but never shifts the grain; **Export PNG** in Parchment shows the same look.

## Map decorations: layout and draw order (T3)

- s = min(width, height). Below 128 units neither the frame nor the compass is drawn; both settings
  stay saved and checked.
- Frame: margin m = 0.03 × s (not rounded), outer line min(4, m / 4) flush with the map edge, inner
  line min(1.5, m / 10) at depth m. At s = 2048: m = 61.44, lines 4 and 1.5.
- Compass: diameter min(0.12 × s, 320), padding 0.02 × s, bottom-right corner, inside the inner frame
  line when the frame is on. At 2048 × 2048: diameter 245.76, centre (1822.72, 1822.72) with the frame
  and (1884.16, 1884.16) without.
- Draw order (canvas and Export PNG): terrain raster, coastline with the paper look, paths (with the
  draft path line), symbols, compass rose, margin paper, labels, frame lines. On screen only, an
  overlay layer above everything holds the selected symbol and label outlines, the path draft point
  markers and the selected path highlight and handles; it never appears in Export PNG. On the canvas
  (D3a) the Konva layers are terrain, coastline, items and overlay; the items layer holds the groups
  paths, symbols, compass, margin, labels and frame in this default order (see *Layer order (L3)* for
  the others and *Canvas layers and redraws (D3a)*). A toggle redraws the whole map through `redrawWholeMap`.

## Manual browser check for the border frame and compass rose (T3)

Check the map decorations in a browser at http://localhost:4800:
1. Open the app, open **Generate…**, press **Generate** and close the dialog. Switch **Theme** to
   **Parchment**, tick **Border frame** and **Compass rose**, press **Reset view** and take a
   screenshot of the whole map: a paper-coloured grained margin inside the map edge with a heavy outer
   and a thin inner dark-brown line, and an eight-point compass rose with an **N** in the bottom-right
   corner inside the inner line.
2. Switch **Theme** to **Monochrome** and take a screenshot: the margin, both lines and the compass are
   drawn only in greys and black.
3. Place a symbol near the map edge, select it with **Select symbol**: its dashed yellow outline shows
   above the frame lines. Untick **Border frame** and **Compass rose**: the margin, the lines and the
   compass disappear. Undo and Redo never change either checkbox; **Export PNG** with both ticked shows
   the same frame and compass.

## Raster cells at the map edge (D1)

- Rule: on the editor canvas, in Export PNG, in the tiled export and in the SVG raster, every terrain
  cell covers exactly `CELL_SIZE` (4) map units. On a map whose width or height is not a multiple of 4
  the last cell column and row are cropped at the map edge, so the raster, the coastline, the paths and
  the frame line up at every zoom.
- Canvas: `MapCanvas.rebuildRaster` sizes the Konva raster image with `rasterDisplay` (columns × 4 by
  rows × 4) and, only when `cropped` is true, clips the raster layer to the map rectangle in map units
  (the stage carries pan and zoom, so the clip follows both). The hidden-layer grey masks
  (`createTerrainMask`) use the same size and sit on the same clipped layer. Maps whose size is a
  multiple of 4 get no clip and draw exactly as before. A replaced project clears an old clip by setting
  `clipX`, `clipY`, `clipWidth` and `clipHeight` to undefined (a 0 × 0 clip would hide the raster).
- Specs added in D1 for behaviour that earlier slices built without a dedicated spec:
  `src/app/map/raster-display.spec.ts` (the rule above), `src/app/map/svg-recording-context.spec.ts`
  (the SVG recorder on its own: colours, transforms and stroke widths, full arcs, `lineTo` without a
  current point, nested clips, dashes, alpha, text, images and patterns through the resolver, and that
  nothing unsafe is emitted), `src/app/editor/tile-encoder.spec.ts` (one canvas of the exact tile size
  per tile, the per-tile translation, one shared nearest-neighbour raster render, and every canvas
  released on success and on failure) and `src/app/editor/png-export-snapshot.spec.ts` (edits made to
  the live project while icons and textures load never reach the encoded image).
- Fix found by the recorder spec: `SvgRecordingContext.drawImage` remembered an image id before its
  definition was built, so a second draw of the same unsafe source emitted a `<use>` pointing at a
  definition that was never written. The definition is now built first, so every unsafe draw throws
  and emits nothing.

## Hidden terrain mask failures (D2)

- When the grey mask of a hidden **Land** or **Water** area cannot be allocated on the editor canvas
  (the canvas cannot be created, it has no 2D context, `getContext`, `createImageData`, the first render
  or `putImageData` throws, or the Konva image node cannot be added), the canvas shows that area in its
  normal colours and keeps working: painting, undo, redo, selection and layer toggles go on as before.
- The layer stays hidden in the store (`hiddenLayers`, the eye button) and in the saved file
  (`settings.hiddenLayers`); **Export PNG** and the Export dialog still paint the area grey, because
  they do not use the canvas masks.
- The failure is reported once in the menu-bar alert as
  `Could not show the hidden <Layer> layer: <reason>.` The canvas does not retry that area for the
  current project, so toggles, theme switches and decoration changes do not report it again; **New**
  and **Open** clear the message and try again on the next hide.
- The report goes through `EditorStore` (`CanvasProblemReport`: `canvasMessage`, `reportCanvasProblem`),
  because MapCanvas and the Toolbar are siblings; the Toolbar copies a new non-empty message into its
  single role=alert element.
- (U1) The banner's **Dismiss message** button also calls `dismissCanvasProblem()` (`CanvasProblemDismissal`),
  which sets `canvasMessage` back to `''`, so the same problem reported again after a dismiss shows again.
  Known limit: a canvas problem that another message (for example a Save failure) replaced and that is
  reported again unchanged stays hidden until a dismiss, New or Open, because the signal did not change.
- Mask buffers are not reused across projects (A8): a mask exists only while its area is hidden, is
  rendered fresh for its project, and its canvas is released to 0 × 0 when the raster is rebuilt.

## Image cache rule (D2)

- Decoded icons (`IconImages`) and textures (`TextureImages`) that are not used are evicted at once:
  a texture import rejected for its decoded size, or made stale by New or Open during or after its
  decode (D2b); an icon import whose icons the store refuses to add, or that is made stale by a
  replaced project; and an Open that stops after it decoded images (an icon or texture that cannot be
  decoded, a texture that is too large, a newer Open, or a project that fails to load (D2b)). Data that the current project still uses (an asset, or the land or sea
  texture) is never evicted.
- Accepted imports and successful Opens keep their images cached as before; `retain` on project
  replacement, accepted imports and removals is unchanged, and a failed decode still removes itself.

## Manual browser check for memory limits (D2)

1. **Generate…** a 2048 map, then press **Generate** about 10 times with the dialog's defaults, Close
   the dialog and paint a few **Land** and **Forest** strokes.
2. Undo and redo several steps: each step visibly changes the map back and forward. Take a screenshot
   before and after; the console shows no errors.
3. Hide **Land**, then **Water**, in the Layers list: the hidden areas turn flat grey (the masks), and
   showing them again brings the colours back. Take a screenshot in each state; the console shows no
   errors and the menu bar shows no `Could not show the hidden` alert. The mask failure path is covered
   by unit specs, not forced in the browser.

## Manual browser check for raster cells at the map edge (D1)

1. **Generate…** a map with **Decorations** off, Close the dialog and **Save** it. Copy the JSON to a
   temporary folder outside the repository and change only the top-level `width` to 2046 and `height`
   to 2045. `columns` and `rows` stay 512, which Open requires (columns = ceil(width / 4),
   rows = ceil(height / 4)). A height of 2042 would need `rows` 511 and shorter rasters, so a copy
   with only width 2046 and height 2042 changed is rejected with `rows must be 511 for a height of 2042`.
2. **Open** the copy, zoom to about 800% on the bottom-right corner and take a screenshot: the last
   cell column and row are narrower and end exactly at the map edge, and the coastline lines up with
   the raster cells.
3. Hide **Water** (then **Land**) in the Layers list: the grey cells sit exactly on the raster cells and
   end at the map edge.
4. **Export PNG**: the image is 2046 × 2045 px (width × height of the file).
5. **New**, Generate a map and zoom to the bottom-right corner: the raster reaches the map edge with no
   gap or leftover clip, as before D1.

## Canvas layers and redraws (D3a)

- Layers, bottom to top (`canvasLayerPlan` in `src/app/editor/map-canvas/canvas-layer-plan.ts`, created
  once in `MapCanvas.init`; never added, removed or moved afterwards):
  1. **terrain**: the raster image and the hidden Land and Water mask images. `imageSmoothingEnabled`
     false, so cells stay crisp; the only layer with the D1 clip (cleared with `undefined`).
  2. **coastline**: the coastline with the paper look (grain, inner shading, ripples, textures). Smoothed.
  3. **items**: one Konva group per draw step, stacked by `itemDrawSteps(layerOrder)` (paths with the
     draft line, symbols, compass, margin paper, labels in the default order), then the frame-lines group
     always on top. Smoothed.
  4. **overlay**: selection outlines, draft point markers and path handles (on screen only). Smoothed.
- 4 layers instead of 9, so Konva (which warns from `Stage.add` above 5 layers) logs no layer-count
  warning and pan and zoom composite 4 canvases instead of 9. The fifth slot is still free (D3b added no layer).
- No group is cached or isolated (no Konva `cache()`), so the pixels stay the same at every zoom.
- Redraws per kind of change (before D3a → after D3a; `canvasRedrawTargets`):

| Change | Before D3a | After D3a |
| --- | --- | --- |
| Brush stroke, stroke undo or redo, Generate (region) | raster layer now, coastline once per frame | terrain layer now, coastline once per frame; since D3b on grids above 262144 cells a stroke rebuilds the coastline only once, on the frame after it ends (`coastline-schedule.ts`) |
| Symbol change (place, drag, erase, delete, scale) | symbol layer + overlay | items layer (all item groups) + overlay |
| Path change (incl. draft) | path layer + overlay | items layer (all item groups) + overlay |
| Label change | label layer + overlay | items layer (all item groups) + overlay |
| Icon decode | symbol layer | items layer |
| Texture import or removal | coastline + margin layers | coastline + items layers |
| Hide or show a layer | raster, coastline, path, symbol, label and overlay layers | all 4 layers (from cached data) |
| Lock or unlock | no direct redraw (only through the item streams when a drag or selection ends) | the same |
| Layer move (reorder) | `stage.batchDraw` (all 9 layers) after restacking layers | items layer after restacking groups |
| Theme, Border frame or Compass rose, New or Open | `redrawWholeMap` (raster and coastline rebuilt, every layer drawn) | the same content through `redrawWholeMap` |
| Pan, zoom, resize | `stage.batchDraw` (9 canvases) | `stage.batchDraw` (4 canvases) |

- Cost accepted with D3a: an item edit (including each pointer move of a drag) now repaints every item
  group, the margin paper pattern fill and the frame lines, instead of one kind. The raster and the
  coastline are never repainted or rebuilt for an item edit.

## Manual browser check for canvas layers (D3a)

1. Open http://localhost:4800, **Generate…** a 2048 map and close the dialog. Switch **Theme** to
   Parchment and tick **Border frame** and **Compass rose**. Screenshot: the look is unchanged.
2. Paint a Land stroke, place a symbol, add a label, hide and show **Paths**, move **Labels** below
   **Symbols** in the Layers list, zoom in and pan, with a screenshot after each step. After the move,
   symbols are drawn over labels; the compass and margin paper sit where `itemDrawSteps` puts them.
3. Zoom to about 800% at a coast and hide **Land**: the raster cells and the grey mask have crisp,
   unsmoothed edges, while the coastline, paths and symbols stay smooth. Show Land again; a selected
   symbol's outline is drawn above the frame lines.
4. The console shows no errors and no `Recommended maximum number of layers` warning; at most 5 (4
   expected) canvas elements sit inside `.konvajs-content`.

## P1 notes for coastlines

- Theme palettes (Coloured, Parchment, Monochrome) are done in T1, the paper grain, inner shading and ripple lines in T2, and the border frame and compass rose in T3, so the P1 **Themes** work is done.
- **Smooth inner shading (D4)**: done. The shading strokes follow smoothed shading-only lines (see 'Paper look (T2)'), so the band has no cell steps on diagonal and curved coasts; the outline is unchanged. Node measurements from the plan (one loaded machine, not a browser): building the lines adds about 0.5 ms on a generated 2048 map, about 1.7 ms on a generated 8192 map and about 1.2 ms on the at-cap 2048 checkerboard, whose contours are all kept as they are; the canvas and exports pass the coastline they have just built, so no second coastline build runs. Each shading stroke replays about 0.43x the contour vertices (4367 instead of 10232 on the generated 2048 map, 17526 instead of 40912 on 8192).
- **Smooth biome borders (D5)**: done; see [Smooth biome borders (D5)](#smooth-biome-borders-d5). With D5 the P1 **DEBT** ticket (D1, D2 with D2b, D3a, D3b, D4, D5, plus the polish slice U1) is complete, and with it every P1 ticket of the owner's plan (THEME, CURVE, ASSET, LAYERS, EXPORT, DEBT). Not built: D3c (Export PNG grain speckles), which the owner left out.
- Raster cells on every map size (D1): see [Raster cells at the map edge (D1)](#raster-cells-at-the-map-edge-d1).
- **Strokes on very large maps (D3b)**: on grids of at most 262144 cells (every map up to 2048 x 2048)
  the coastline and paper look are still rebuilt live, at most once per animation frame. On larger grids
  (up to 8192 x 8192, 2048 x 2048 cells) a terrain stroke paints the raster live while the coastline
  layer keeps its previous build (the old outline, ripples and shading stay visible over the new
  paint), and the whole map is rebuilt once on the frame after the stroke ends. The store reports the
  stroke through `StrokeActivity` (`strokeActive`, `strokeEnded`; `editor-store.ts`). Undo, redo and an
  applied Generate end an open stroke first and rebuild on the next frame; New, Open, a theme switch,
  Border frame and Compass rose rebuild at once (`refreshCoastline`), dropping any deferral; textures
  and hide/show redraw the cached build (they do not change the terrain), and a deferral still open
  then is rebuilt at the stroke end. The final result is exactly a full rebuild of the final terrain.
- **Measured costs (Node 20 outside the browser, a generated continents map, seed 12345)**: on 8192 x
  8192 `buildCoastline` about 133 ms, `buildPaperLook` about 160 ms (of which `buildLandDistance` about
  105 ms), so before D3b each stroke frame in Parchment or Monochrome cost about 290 ms (Coloured about
  133 ms). That map has 20449 coastal cells, 7 contours, about 41 000 contour points and 124 000 ripple
  points. On 2048 x 2048 the builds take about 23 to 41 ms and 10 to 19 ms. The rebuild after a large
  stroke, undo or redo still runs once on the main thread (about 0.3 to 0.4 s, estimate; a worker is a
  possible follow-up).
- **Coastline cap (D3b)**: the measure is the coastal cell count as `buildCoastline` defines its fringe
  (a cell with an in-map 8-neighbour of different Land-ness), limit `MAX_COASTAL_CELLS` 262144, the
  fallback applies strictly above it. A 2048 x 2048 checkerboard (262144) stays under the cap; grids of
  at most 262144 cells are never scanned. The count takes about 55 ms on the generated 8192 map (Node).
- **Fallback above the cap**: raster-aligned terrain, optionally with T1 biome textures. The coastline
  effects draw nothing (no fringe, outline, inner
  shading, ripples, land or sea grain, land or sea texture); Land and Sea show as the stepped theme
  raster (or enabled built-in biome patterns), and the frame margin is plain theme Land colour. The canvas (`buildCoastlineLayers`) and Export
  PNG, tiled export and SVG export (`buildMapLayers`) share the same decision, independent of the theme,
  hidden layers, locks and textures.
- **Message**: the menu-bar alert shows *The coastline is too detailed to draw: this map has more than
  262144 coastal cells, so the coast ink, soft coast, paper, shading and ripples are omitted.* once per
  project, the first time the canvas uses the fallback; theme switches, hide/show, undo, redo, Generate
  and strokes do not repeat it. New and Open reset it. Exports never send it.
- **Pan and zoom (follow-up)**: a coastline-layer redraw replays every fringe rect, every contour once
  (the outline) plus four strokes of the D4 shading lines (about 0.43x the contour vertices each) and
  every ripple line with no culling: about 256 000 path operations on the generated 8192 map (about
  350 000 before D4), an estimated 10 to 40 ms per frame (not measured in a browser),
  and much more near the cap. Not fixed in D3b; options are chunked coastline paths with per-chunk bounds
  for culling, or an owner-approved bitmap cache (D3a A2 still caches no group).
- **Possible D3c**: Export PNG of a large paper-theme map issues one `fillRect` per grain speckle (about
  370 000 on a 2048 x 2048 map); the canvas uses one pattern fill.

## Manual browser check for large maps (D3b)

1. Outside the repository, write an 8192 x 8192 project file (columns = rows = 2048, terrain and biome
   of 4194304 bytes each, for example a generated map scaled up) and open it. In Parchment, paint a long
   Land stroke across the sea and the coast while recording `requestAnimationFrame` deltas; report the
   longest gap during the stroke and the release frame separately. After release the outline and ripples
   follow the new coast. Undo and redo the stroke, each with the matching coastline.
2. Open an 8192 x 8192 checkerboard file. Pan, zoom and a short stroke stay responsive; the map shows
   only the stepped raster, the frame margin is plain with the frame on, the menu-bar alert shows the
   message once and not again after switching Parchment to Monochrome, and Export PNG downloads an image.
3. On a default 2048 x 2048 map in Parchment, paint a Land stroke into the sea: the outline and ripples
   follow the brush live, as before D3b. The console shows no errors.

## Manual browser check for smooth inner shading (D4)

1. Generate a 2048 x 2048 map and choose **Parchment**. Zoom to about 700 % (and once to 1600 %) on a
   diagonal coast, then on a curved coast or a lake shore: the shading band on the land side has no
   cell-sized steps or squares, its inland edge and opacity steps follow the ink outline, and no band
   runs along the map frame.
2. Switch to **Monochrome** and repeat: the band is black and grey and equally smooth.
3. **Export PNG** and look at the same coast in the image at full size: the band matches the canvas.
4. Back in Parchment, paint a Land stroke into the sea: the outline and the smooth shading follow the
   brush live. Pan and zoom stay smooth. The console shows no errors.

## Smooth biome borders (D5)

The borders between Land biomes are drawn by `src/app/map/biome-borders.ts` and the coastline drawing,
on the canvas and in Export PNG (every scale), the tiled export and the SVG export (vector `path`
elements inside the existing clip), through the shared pure building (`buildCoastline`, so both build
sites, `buildCoastlineLayers` and `png-export.ts` `buildMapLayers`, share it) and drawing
(`drawCoastline`, `drawVisibleCoastline`). The terrain raster, painting, picking, undo entries and the
project file are unchanged; every cell keeps its biome.

- **Classes**: a Land cell's class is its biome code 1..7, else 0 (None and unknown codes, drawn in the
  Land colour). Non-Land cells next to land (the land-side coast fringe) take the class with the largest
  weight among their in-map Land 8-neighbours (2 for up, left, right, down; 1 for the diagonals; ties
  to the earliest tied neighbour in the order up, left, right, down, up-left, up-right, down-left,
  down-right), so the smoothed land up to the outline shows biome colours, without the cell squares of
  the old first-neighbour rule (assumption A8).
- **Geometry**: marching squares on the cell centres with one ring of edge-cell copies and a sentinel
  ring. A square with two classes is cut between edge midpoints; a three-way junction or a saddle (two
  same-class cells touching only at a corner) is cut through its centre, a pinned cell corner, so
  junctions meet at a point and a checkerboard stays square (A10). Two corner-cutting passes keep the
  pinned corners, so neighbouring regions share bit-identical edges (no gap, no overlap); exactly
  collinear non-pinned points are then dropped (decided from their neighbours before the drop, so
  both regions of a border drop the same points; coordinates are multiples of 1/8, so the test is
  exact). Borders turn by at most 45 degrees on gentle borders and
  stay within about one cell of the cell edges between the classes.
- **Drawing**: inside the map clip, after the coastline fringe fills and in the same even-odd clip to the
  smoothed land (lakes are holes; on an all-Land map with no coast, the map clip alone), one even-odd
  fill per region in ascending class order in `cellColor(Land, class, theme)`. Then, as before, the grain
  or imported textures (a land texture still draws over the biome colours at 0.4), the inner shading,
  the ripples and the ink outline. A map whose land has no border between classes (for example all
  Grass) draws exactly as before D5 (A1'). The sea and water side of the coast is unchanged: Sea/Water
  borders stay cell-stepped (A3). With **Land** hidden no biome colour is drawn; with **Water** hidden the
  biome fills are drawn and the water side is grey. Export failures in this step end with
  `the coastline could not be drawn.` (A6).
- **Cap and fallback**: above `MAX_BIOME_BORDER_CELLS` 131072 biome-border cells (Land cells with an
  in-map Land 8-neighbour of another class; grids of at most 131072 cells are never counted) no biome
  regions are built: the biome borders show the stepped raster and the coast fringe its cell squares,
  as before D5, while the smooth coastline stays (A4'). No message is shown (A5). Above the D3b coastal
  cap the raster-only fallback is unchanged.
- **Updates**: built with the coastline in the same build (live once per frame on grids of at most
  512 x 512 cells, on the frame after the stroke on larger ones, at once on New, Open and a theme change,
  and on undo, redo and Generate as the coastline); pan, zoom, resize and item edits redraw from the
  cached geometry. On grids above 512 x 512 cells, the first terrain change of a deferred stroke drops
  the cached smooth biome fills from the canvas (one coastline-layer redraw). Each later rendered
  update clears only the exact edited cells of obsolete texture and fringe coverage, showing their
  current raster colour while neighbouring coverage stays visible. Full view redraws reapply the
  accumulated cell mask; the end-of-stroke rebuild restores settled coverage and smooth borders
  (A12; MapCanvas `hideStaleBiomes` and `DeferredBiomeMask`).
- **Known limits**: a water cell between lands of two biomes takes one biome, so a small wedge of one
  biome can show on the other's coast; a three-way junction or checker saddle shows a crisp point at the
  cell corner by design; one pixel at a junction may blend a third colour through antialiasing.
- **Pale trail** (D4 browser report): not caused by per-cell colouring. The pure regression test
  'shows only Grass in the new land and keeps the old biomes beside it' (`coastline-biome-render.spec.ts`)
  paints a Land stroke into the sea beside a Forest/Sand coast and finds only Grass across the new land.
  Possible causes, not confirmed in a browser: Land painted on Sea always becomes Grass/Plains, which
  shows as a paler band along the old coast; and in Parchment and Monochrome a land strip about 24 to 28
  units wide has an unshaded centre line between its two 12-unit shading bands.
- **Measurements** (Node 20, esbuild bundle, one loaded machine, warm median of 5 after 2 warm-up runs,
  compared with the base builders in the same process; not a browser): generated 2048 map (seed 12345,
  continents, land 0.4): 12715 border cells, 22018 ring points, biome build 4.8 ms; buildCoastline
  12.6 ms with biomes against 8.3 ms at base (+4.3 ms, limit +10 ms); buildPaperLook 16.7 ms;
  coastline-layer path operations per redraw 95595 -> 117671 in Parchment (1.23x, limit 1.5x) and
  35824 -> 57900 in Coloured (1.62x, limit 2x). Generated 8192 map: 52176 border cells, 86478 ring
  points, biome build 46.3 ms; buildCoastline 169.5 ms against 117.0 ms (+52.5 ms, limit +100 ms);
  buildPaperLook 269.4 ms; path operations 378469 -> 465010 in Parchment (1.23x) and 143208 -> 229749
  in Coloured (1.60x). A 2048 all-Land checkerboard of 2 x 2 blocks (262140 border cells, above the
  cap) returns in 0.7 ms (capped) and took 264 ms with the cap lifted, so a map just under the cap may
  cost about 130 ms per live frame.

## Manual browser check for smooth biome borders (D5)

1. Generate a 2048 x 2048 map. In **Coloured**, zoom to about 700 % and then 1600 % on a curved biome
   border (for example Forest next to Grass) and on the diagonal coast of the D4 check: the biome
   borders are smooth curves or diagonals without cell steps, and there are no cell-sized squares of
   another land tint beside the ink outline.
2. Repeat in **Parchment** and **Monochrome** (grain, shading and ripples over the same smooth borders).
3. **Export PNG** and compare the same places at full size: they match the canvas.
4. In Parchment, paint a Forest stroke across Grass and a Land stroke into the sea: the borders and the
   coast follow the brush live. Undo and Redo restore each state. Look at the stroke centre at about
   700 % for the reported pale trail and note what it is. The console shows no errors.

## Manual browser check for the message banner (U1)

1. At 1280 x 720, record the bounding box of the map canvas. Choose **Parchment**, open **Textures**
   and import a 2000 x 16 PNG as the Land texture. The banner directly under the menu bar shows the full
   rejection message (no ellipsis, no hover); the menu-bar controls stay on one row; the canvas bounding
   box is unchanged. A click on the map outside the banner (for example Place symbol) works. Press
   **Dismiss message**: the banner goes away, and a click where it was works on the map.
2. Open a 2052 x 2048 checkerboard project file (513 x 512 cells, built outside the repository, biome 0
   on non-Land cells): the full coastline-cap message is readable in the banner; **Generate…** and
   **Export…** show their dialog and backdrop above the banner.
3. At a window width of about 900 px, repeat the texture rejection: the banner text wraps over several
   lines and stays readable, and the canvas box keeps its size. The console shows no errors.
4. Known limit: while the banner is shown its box behaves like the area outside the map, so a stroke or
   drag that moves onto it ends as at the canvas edge.

## Map details and place notes (P2 META M1)

**Map details…** in the menu bar, visually after Theme and before Undo, opens the modal
**Map details** form. **Title** edits the existing project name (default **Untitled map**);
**Description** is plain multi-line text. Each field commits on blur; Title also commits on Enter.
Escape in a field discards its draft; Escape outside the fields or **Close** closes the dialog.
Tab and Shift+Tab stay inside it, backdrop clicks do not close it, and canvas input and editor
shortcuts are blocked, including any drag that was already active.

With **Select symbol** or **Select label**, select an item to reveal **Place notes** in the right
Properties panel. Every built-in symbol, imported icon and label supports optional **Name** and
**Description**. Each field commits on blur or Enter; Shift+Enter can insert a description line
break. Escape discards the draft. Names and titles accept at most 200 characters, without control
characters or line breaks; descriptions accept at most 20000 characters, preserving line breaks
and tabs. Empty notes remove the corresponding keys. Unchanged commits add no history.

Undo/Redo restore each committed metadata field, and moves, deletes, label style/curve edits and
their undo steps preserve notes. Undo/Redo clear selection: reselect the item to read its notes.
Locked Symbols/Labels block note editing; hiding a layer keeps its notes. New clears metadata.
Generate with **Keep existing** retains kept items' notes; with it off, Undo restores removed items
and their notes. Generation does not change the map title or description.

M1 introduced version 2; Save now writes version 3 (M2): optional `settings.description` after name/theme, and optional item `name`
and `description` after existing symbol/label fields, only when non-empty. Version 1 still opens
with empty metadata and upgrades through ordinary Save. Metadata keys in a version-1 file are
rejected as unknown keys. Pre-M2 builds reject version-3 files; there is no downgrade writer.
Keep the original P1 file if older-build compatibility is needed. Notes and descriptions never
change canvas, PNG, JPEG, tiled or SVG drawing. Existing title-based filenames and SVG document
titles remain unchanged. Hover-name tooltips are deferred to M3.

The dialog and notes component are deferred chunks, not part of the initial bundle.

Save refuses projects above 16 MiB of serialized UTF-8 JSON without changing the map, view or
history. The menu-bar alert reports the measured size and limit to one decimal, for example
**Could not save file: the project is 17.3 MiB, above the 16.0 MiB limit.**
It lists imported textures, imported icons and notes when each contributes at least 2% of
the file's serialized bytes, largest first (ties: textures, icons, notes). Stored unused icons
count too; notes include map description and item names/descriptions, not the title or label
display text. The limit uses unrounded bytes, so a one-byte excess is refused even when both
displayed sizes round to 16.0 MiB. Files exactly at the limit still save and open.

### Manual browser check (M1)

At 1280 px, confirm the menu stays on one row. Open **Map details…**, enter a title and a two-line
description, close and reopen to confirm both. Place a castle and city, select each and enter a
name and description. Add and select a label, then enter its notes. Undo and redo one edit,
reselecting after each action. Save, New, Open the saved file and confirm all values.
From the editor page, fetch the owner's CORS-enabled genuine P1 fixture at
http://localhost:4899/p1-project.json, wrap it in a File named `p1-project.json`, and deliver it to
the Open input using DataTransfer. Confirm **P1 Old Realm**, empty map description and empty symbol
notes, with no alert. Save it and open that saved file again. Do not substitute a version-2 file
whose version number was changed. Check the console for errors and take screenshots of the
Map details form and Properties panel.

## Regions and kingdoms (P2 META M2)

Find **Regions** in the left Tools strip immediately after Paths and before Labels.
**Draw region** adds control points with primary clicks inside the map. Enter or a click on the
first point closes a smooth cyclic outline with 3 to 500 points, without a duplicate closing point.
Escape cancels; Enter discards a draft with fewer than three points. Space+drag pans without adding
points. There are at most 500 regions; deleting one makes room. A normal tool switch or Undo/Redo
finishes a valid draft; New/Open discard it.

**Select region** picks the topmost curved interior or border, including a dashed gap. Drag a
selected handle to move just that point, clamped within the map. Interior dragging does not move
the whole region. Delete or Backspace removes the selection outside typing fields and modal dialogs.
Drafts, point previews and handles are on-screen only: Save and exports capture committed data.
Releasing a changed point, closing a draft, deletion and each changed property or note commit are
individual undo steps. Undo/Redo clear selection; reselect before reading or editing properties.

The right Properties panel offers the same style controls in **Draw region**, before the first point,
and **Select region**. Selection additionally offers **Kind** (Kingdom, Province, Region)
and the reused **Place notes**. The eight **Colour** swatches remain available in both tools.
**Border style** offers Solid, Dashed, Dotted, Dash-dot and None. **Border colour** selects
Theme default or Custom; **Fill colour** selects Palette colour or Custom. Custom modes reveal
native colour pickers; merely revealing a picker does not edit the document.
**Border width** accepts fractional values from 1 to 32 map units (default 2).
**Fill opacity** accepts fractional percentages from 0 to 100 (default 20).
Invalid numeric commits retain the last valid value without history.
New regions start as Region, Violet, Solid. Changing Kind applies its default border in that same
undo step: solid for Region, dashed [10, 6] for Kingdom, round-capped short dashes [1, 5] for Province.
A later border override is independent. The stable swatches are Violet `#602D80`, Berry `#873065`,
Rose `#B54058`, Copper `#C4613A`, Gold `#D19E35`, Indigo `#375796`, Petrol `#287C83`, Slate `#5B6375`.
Coloured and Parchment share them; Monochrome converts them and both custom colours to Rec. 601
greyscale for display only, preserving the original RGB for other themes.
Drawing preferences survive tool switches independently of selected styles and reset on New/Open.
They do not dirty the map or add history; a renderable draft previews them, and finishing adds
one undoable region. Selected style commits each add one undo step.

Name and Description use M1's 200/20000-character limits and validation. Enter or blur commits;
Shift+Enter inserts a description line break without committing; Escape reverts a draft.
Empty values remove their keys, invalid input keeps the old value, and unchanged edits add no history.
Names and descriptions never draw automatically: use Labels for text on the map.

By default, regions fill at 20% opacity with a fully opaque 2-map-unit border blended from
65% theme ink and 35% themed palette swatch. Custom fill does not change the default border;
custom border does not change the fill. Returning either colour mode to its default removes
only that override. At 0% opacity there is no fill; None disables the border; together they paint
nothing but retain the region's selection and containment geometry.
Round-capped dash lengths and gaps scale with map-unit width, not viewport zoom.
Both fill and border follow the same curve and are clipped to the **map rectangle, not Land**.
They remain visible over Water/Sea and when coastline rendering is capped. Stored points do not
change when terrain is regenerated. Regions uses a group in the existing items Konva layer;
point-array geometry is cached independently of pan, zoom, theme, terrain and stacking.

In **Layers**, Regions defaults below Paths and above terrain. Its eye hides drawing and editing
marks, cancels a draft and clears selection, without deleting contents. Its padlock resolves an
open edit, clears selection and refuses further edits. Move up/down preserves visibility and lock
state. Layer-setting changes add no history entry. Compass, margin paper and frame keep their
existing stacking rules.

**Generate…** has **Keep existing symbols, paths, labels and regions**, off by default. On keeps
every region and note; off confirms even on a regions-only map, removes them with the other items,
and one Undo restores everything. Lock Regions blocks keep-off generation at dispatch and apply,
but allows keep-on. Programmatic generation keeps regions. New clears them.

Save writes a required top-level `regions` array in **version 3**, after labels and before settings.
Each entry stores kind, colour ID, border style, ordered x/y points and nonempty optional notes.
RG1 optionally stores `borderColor` and `fillColor` as six-digit RGB, `borderWidth` in map units
and `fillOpacity` in percentage points. Save omits default width/opacity and colours equal
(case-insensitively) to their derived defaults, but preserves zero opacity and distinct RGB.
Legacy regions save unchanged. Open validates these fields and the five border IDs in versions
3 and 4, rejecting invalid values or unknown keys without replacing the active map or history.
There is no file-version bump or migration; files using RG1 fields or new border IDs require
an RG1-capable reader even when that reader already supports versions 3 and 4.
Version 1 and 2 files open with no regions; ordinary Save upgrades them. Keep originals for older
builds, which reject v3. No downgrade writer or backend migration is included. Open and Save retain
the aggregate 16 MiB limit. PNG/JPEG at every scale, tiles and SVG share the region drawing; SVG
keeps vector fills/borders. Hidden regions are omitted, visible locked regions are included.
Failed region preparation or drawing reports **the regions could not be drawn** without a download.
Region Properties is deferred out of the initial bundle.

### Manual browser check (M2)

At 1280 × 720, generate a 2048 map. Draw a Kingdom over part of a continent and a Province inside
it, select each and give it a name, description and distinct colour. Move one handle, then Undo
and Redo. Hide, lock and reorder Regions, confirming drawing and edit restrictions. Save, New and
Open that exact download; verify both outlines, styles, notes and layer settings. Show Regions
and compare PNG and SVG with the canvas, without editing marks or automatic names.
Fetch the genuine CORS-enabled P1 project at http://localhost:4899/p1-project.json and Open it:
no regions and no alert. Do not relabel a newer file. Check the console and capture the canvas,
Properties and Layers. Gazetteer/search, automatic region labels and shared-border snapping
remain out of M2.

## Places gazetteer and hover names (P2 META M3)

Open **Places…** after **Map details…** in the menu bar. The non-modal, lazily loaded dock
sits between the canvas and Properties; Layers and Tools remain available on the left.
The last five menu-bar buttons stay Undo, Redo, Zoom out, Zoom in and Reset view.
Close the dock with **Close** or the same menu button; closing returns focus to the launcher.

Each symbol, label and region with a saved, non-empty **Name** has its own row, including
duplicate names. Drawn label text, an unnamed symbol's catalog name and Description alone
do not create rows. Names sort in locale-aware, case-insensitive order. Kinds are the built-in
symbol catalog name, the imported icon's asset name, Label, Kingdom, Province or Region.
**Search places** matches a case-insensitive substring of Name or Description as you type.
**Kind** offers All, Symbols, Labels and Regions. These filters combine; a miss shows
**No places match**. The complete list is filtered before pagination: at most 50 rows appear
on each scrollable page, with **Previous** and **Next** to reach the rest.

Symbol and label rows also show the smallest region containing their saved anchor, independent
of zoom and hidden layers. Membership includes the sampled smooth boundary, without pointer
hit tolerance. Area is the full even-odd filled area, including self-crossing lobes; equal-area
ties choose the later region in project order. An unnamed winning region shows its kind,
not a larger named region. Membership updates after committed moves and boundary edits.

Click a row, or focus it and press Enter, to centre the usable canvas on its exact item and
activate the matching **Select symbol**, **Select label** or **Select region** tool.
Properties shows that item's notes. Symbols and labels centre on their saved anchor; regions
centre on the midpoint of their outline bounds. Zoom never increases automatically: it stays
unchanged if the footprint fits, otherwise decreases only enough to fit, down to 5%.
An item too large at 5% stays centred. An off-screen position alone does not change zoom.

Hidden rows remain searchable and say **Hidden**. Activating one centres without unhiding
its layer or changing the current tool or selection. Visible locked items can be selected
for viewing: Name and Description are read-only, label/region controls are disabled, and
locked regions show an outline without editable point handles. Existing lock protections
still refuse edits, moves and deletion. While a path or region draft is open, activation
leaves the draft, view, tool, selection and history alone and asks you to finish or cancel
the draft first. The hint disappears automatically when that draft is finished or cancelled,
without closing Places or activating another row; a new draft does not revive it.
Active strokes and item drags likewise must finish before navigation.

With **Select symbol**, **Select label** or **Select region**, hover a visible named item
of that kind to see its Name near the pointer. Locked items also show names. Only the topmost
hit counts: an unnamed item never reveals the name underneath. The plain-text tooltip clears
on a miss, canvas exit, press/drag, tool or view change, hiding the layer or opening a modal.
It never changes selection and is not included in exports.

Places follows committed edits, Undo/Redo, New, successful Open and Generate's keep/clear
choice. Opening, searching, paging, navigating and hovering do not add history, clear redo
or alter saved project data. Save remains version 3; Open accepts versions 1, 2 and 3.
META is complete. Gazetteer export, automatic name drawing and editing notes in the list
are not part of M3.

### Manual M3 browser checks

At 1280 x 720, open the genuine P1 file from `http://localhost:4899/p1-project.json`
(report unavailable rather than substituting a relabelled file). Generate a 2048 map,
name two castles, a city and a label, then draw and name a Kingdom around the castles.
Open Places, verify names/kinds/membership, combine a partial search and kind filter,
activate a row and verify centring and Properties, then hover a named castle with Select
symbol. Undo the last naming and confirm the list updates. Capture panel and tooltip
screenshots and check the browser console.

For performance, save a fresh v3 map and derive a fixture with a 25 x 20 grid of named
four-point regions, four individually named castles and one named label per region.
Open it and verify responsive display, scrolling and paging; search for Castle 2000
and switch kinds to confirm that matches beyond the first page remain reachable.
During a path or region draft, focus a row and press Enter: the draft stays open with
the finish-or-cancel hint. Cancel it and retry; verify hover clears on drag and Map details.

### P2 roadmap

| Ticket | Scope and status |
| --- | --- |
| META M1 | Map details and place notes: activated |
| META M2 | Regions and kingdoms: activated |
| META M3 | Places gazetteer, search, navigation and hover-name tooltips: activated; META complete |
| DETAIL DT1 | Regional detail maps from a larger world: activated |
| DESKTOP DK1 | Unsigned Apple silicon macOS app with Electron: activated; Windows, Linux and Intel Mac builds remain later work |
| CLEANUP CL1 / CL2 | Behaviour fixes and test-only cleanup: complete; the coverage limitations below remain documented |

All features remain local-first, without a backend. CLOUD was dropped from P2.
Advanced generation remains out of scope.

### DESKTOP DK1: macOS application

After `npm ci`, use `npm run desktop` to build the production editor and launch
Electron. No development server, account or backend is needed. The window starts at
1440 x 900 with a 1024 x 700 minimum. `npm start` still runs the unchanged browser editor
on port 4800.

Use `npm run desktop:dist` to build the unsigned Apple silicon application at
`release/mac-arm64/Fantasy Map Generator.app` and
`release/Fantasy Map Generator-0.0.0-arm64-mac.zip`. There is no signing identity or
notarization. On older macOS versions that support the exception, right-click the app
and choose Open for first launch. On macOS Sequoia, use **System Settings > Privacy &
Security** and the available Open Anyway approval after attempting to launch. Follow
your device policy; do not disable Gatekeeper. Windows, Linux and Intel Mac packages,
auto-update, recent files, file associations and double-click project opening are not
part of DK1.

The existing menu-bar **Open**, **Save**, **Export PNG** and **Export...** actions use
native dialogs in the desktop app. The native **File** menu also offers New (Cmd+N),
Open (Cmd+O), Save (Cmd+S), **Save As...** (Shift+Cmd+S) and Export. Save As is available
only in that native menu. Save reuses the current project file; without one it asks
for a destination. Save As always asks. Open adopts a file only after validation and
image decoding succeed. New uses the same size picker and unsaved-discard protection
as the toolbar and starts clean without a file. Same-size Generate edits in place
and keeps its file; changed-size Generate asks before discarding unsaved work and,
only on success, starts an unsaved document whose first Save requests a destination.
Open's existing behavior is unchanged.

The title follows the map title and has a bullet when persisted content changed.
Successful Save or Open sets a clean checkpoint; Undo back to saved contents stays
marked changed until the next successful Save. View changes, tools, selections,
drafts and uncommitted region previews do not mark changes. Save and close commit
focused text fields through their ordinary blur handlers, but do not finish drawing
drafts. Closing or quitting a changed map asks **Save**, **Don't Save** or **Cancel**.
A cancelled or failed Save, or a newer edit during Save, leaves the window open.
Native Edit Undo/Redo acts on map history when the map has focus and on text when
a text control has focus; map history remains blocked under an editor modal.

PNG/JPEG, tiled ZIP and SVG exports keep their suggested names and use native save
dialogs. The desktop encoded-image/ZIP limit is **128 MiB**, checked before reading
the Blob for IPC or opening a dialog; existing format limits still apply. Project
Open, Save, Save As and detail JSON have the existing **16 MiB** actual-byte limit.
Cancellation is not export success. None of these limits changes browser downloads.
Detail creation saves before optional installation: with Open now off, the world,
view, history, file and dirty state stay unchanged. With it on, only a successful,
still-current delivery installs a clean detail associated with that saved file.
Save first remains a separate Save of the world.

Browser file inputs, synchronous download errors and JSON versions are unchanged
when the desktop API is absent. Desktop paths, file references and checkpoints are
never serialized. There is no autosave or disk persistence without an explicit Save.
The renderer has no Node or filesystem API. The isolated, sandboxed preload exposes
named operations only; main authorizes files through native dialogs and opaque
references, refuses navigation, popups and permissions, and opens no external links.
Production resources, lazy dialogs and both workers use the local `app://fmg/` origin.
Global styles are served without Angular's inline loader so they apply under the
unchanged script CSP.

Implementation: `desktop/main.cjs`, `preload.cjs`, `app-protocol.cjs`,
`file-access.cjs`, `window-actions.cjs`; `editor/desktop-bridge.ts`,
lazy `desktop-session.ts`, document revisions in `EditorStore`, and the existing
Toolbar / FileDownload / export / detail delivery seams.

#### Owner desktop smoke check (after merge)

1. Run `npm run desktop:dist`; inspect the arm64 app and ZIP. Launch the packaged app
   with no dev server. Check the starting/minimum window size, map title, standard
   App/Edit/View/Window menus and the last five in-editor menu buttons.
2. Generate a map, name it, Save, edit, Save again without a dialog, and reopen it.
   Try Save As and cancelled Open/Save As. Confirm the title bullet and retained file
   association. Test native shortcuts with map focus and with a focused title field,
   including Undo/Redo once per action and a pending title committed by Cmd+S.
3. Export PNG, then try JPEG, SVG and tiles from the lazy Export dialog. Cancel a
   native save panel and force a failed write (for example a read-only destination);
   check that cancellation is not success and write errors appear in the existing UI.
4. Open the lazy Detail map dialog and build a 2x coastal detail using its worker.
   Test Open now off, then on; Save the installed detail again without a picker.
   This and Generate check both module workers and their production chunks.
5. Test clean close, dirty close and quit with Save, Don't Save and Cancel. Cancel
   Save and verify the window stays open. Repeat with a focused uncommitted title,
   a live stroke and a path/region draft; no draft should become an item merely to close.

The CommonJS boundary needs separate checks; fake-preload Vitest tests do not prove
packaged Electron behavior. In a disposable directory, exercise `serveApp` against a
fixture root: index, JavaScript MIME, lazy chunks, a safe unknown route, another host,
encoded traversal and an out-of-root symlink. With stub dialogs, exercise `ProjectFiles`
at the inclusive 16/128 MiB limits and one byte over, invalid names/bytes/references,
cancelled panels, regular-file reads, failed writes preserving the old destination,
reference release and teardown. Check `trustedSender` with another window, a child
frame and an external origin. Check duplicate/stale close replies through
`WindowActions`. In the packaged app, confirm CSP/resource loading and refusal of
navigation, new windows, external links and permission requests. These are native
smoke checks, not a Nest browser-check scenario.

### DETAIL DT1: regional detail maps

Use **Detail map…** in the menu bar, after Places and before Undo. Each opening proposes
the currently visible canvas area, intersected with the world and rounded outward to
whole map units. Enter X, Y, Width and Height, or choose **Fit to region** to use a region's
rendered bounds. Both source sides must be at least 64 units. Choose **2x** or **4x**;
neither result side may exceed 8192 units. Cells remain 4 units wide.

The new terrain samples the world's smooth land and biome outlines, including lakes.
**Add coastline detail**, on by default, adds deterministic seeded roughness within one
detail cell of the real coast, never along an artificial crop edge. The seed is saved.
Symbols and labels with anchors inside or on the area boundary are copied, scaled and
translated. Fully contained paths and regions retain their editable curves; crossing
paths become separate clipped editable straight fragments. Crossing regions become
editable straight rings, preserving disconnected pieces and holes with even-odd fill.
Coincident boundary spans cancel in pairs, including reversed or differently subdivided
edges, so crop-boundary holes stay empty and odd overlaps remain filled.
Items retain their notes and styles, and sizes are clamped to the existing limits.
Hidden and locked items are eligible. Used icons, all textures, description, theme,
frame, compass and layer settings are copied without changing the world.

**Create** downloads one separately editable JSON project named after the Name field.
**Open the detail map now**, on by default, then replaces the current map and empties
Undo and Redo. Uncheck it to keep the world, its view and its history. **Save first**
downloads the world through normal Save; there is no automatic world backup.
Terrain edits during staged detail opening invalidate the prepared rendering snapshot.
The raster, hidden-terrain masks and coastline then follow current terrain; large grids
still defer the coastline rebuild until the active stroke ends.
Map details shows the immediate parent title and source rectangle read-only.
Ordinary saves remain version 3; detail files use version 4. Versions 1–4 open in this
editor, but earlier editors do not support version-4 detail files.

Creation uses a lazy Web Worker and shows a busy state; duplicate creation and dismissal
are disabled while running. Geometry above rendering caps, ambiguous crop topology,
too many clipped points, worker errors and files over 16 MiB are reported instead of
discarding geometry or replacing the world. A result for a replaced world is ignored.
There are no world detail frames, back navigation, synchronization or regeneration.
Implementation: `map/detail-{options,terrain,item-clipping,project,provenance}.ts`,
`editor/detail-map/` and the one-use `editor/detail-render-data.ts` canvas handoff.

Manual visual check: generate a 2048 x 2048 Continents map with seed 12345, land amount
0.4, Decorations on and Keep existing items off. Name it Northreach, draw and annotate
Amber Kingdom around a coast, and place two named castles at scale 1 inside it.
Fit a 2x detail to the Kingdom, name it Amber Coast and create with Open now on.
Inspect the download, doubled castle scales and translated coordinates, retained notes,
empty history and the source line in Map details. Inspect the coast at 350–450% zoom;
save and reopen the detail. Open the genuine legacy version-1 project at
`http://localhost:4899/p1-project.json`. Check the console and capture the dialog,
world area, detail and zoomed coast.

Manual maximum-size check: generate the same 2048 x 2048 Continents fixture (seed 12345,
land amount 0.4, Decorations on, Keep existing items off, Coloured theme), choose the
full world at X=0, Y=0, Width=2048, Height=2048 and 4x. Keep roughness and Open now on.
Record main-thread tasks before Create through the single download and usable
8192 x 8192 canvas. Check the busy state and no duplicate download, then pan or zoom.
The responsiveness target is about 300 ms per task (450 ms tolerance on a loaded
verification machine); report actual measurements, not only worker duration.

## Test coverage

P1 test audit `20261119-173343-1235710` gaps 3 (biome parity across PNG, tiles
and SVG) and 5 (combined layer visibility, locking, order, texture and theme state
in exports) are covered by `src/app/editor/export-draw-parity.spec.ts` through
recorded drawing operations, not pixels. The M2 high-zoom region picking regression
is covered by `src/app/map/region-geometry-high-zoom.spec.ts`.

Gaps 1 (MapCanvas Konva wiring), 2 (D3b/D5 deferral glue in MapCanvas) and 4
(banner layout) remain open. The configured jsdom setup cannot initialize Konva
or verify CSS layout; these checks need a canvas-capable or real-browser setup.

The heavy shading cases in `src/app/map/paper-look-shading.spec.ts` use lighter
sampling, and the low-land-share Continents case in `src/app/map/landmass-shape.spec.ts`
uses fewer seeds and a smaller map. Their existing reach, smoothness and land-share
bounds remain unchanged. The 8192 x 8192 round trip in `src/app/map/project-file.spec.ts`
retains its full-size fixture with a 600000 ms per-test timeout.

### Test coverage (P3)

CL3 regression tests protect curved fantasy-label ink-corner selection and outline
containment; banner re-enabling after straightening an opened fractional curve
without reselection; translucent biome PNG inward-fringe coverage and neighboring
biome ownership across canvas, PNG, tiled PNG and SVG; unsupported-version-5 Open
rejection without changing the active document or history; and mounted randomised
PNG anchoring through pan and non-unit zoom. These tests use mounted DOM state and
recording contexts as interaction, geometry and paint-operation evidence, not
browser-pixel parity or packaged-font rendering evidence.

## Map legend (LG1 / LG2 / LG3)

Each project may hold one optional root `legend` record: `visible`, `style` (`aged`, `torn`,
`double-frame`), `title`, `titleFont`, map-space `x`/`y`, requested `width`/`height`, and ordered
`{kind, label}` entries. No legend is created by default. The menu-bar **Legend** checkbox creates
the default aged card with Serif title **Legend**, then shows/hides the same retained panel.
Deferred Legend Properties provides style, title/font, a grouped built-in symbol chooser, row
add/replace/reorder/remove, and a position/size editing button. Selectors display saved style,
title font and ordered row kinds after edits, Undo/Redo and Open; row choices remain drafts until
Save entry. New entry symbol defaults to City and retains its local choice while the panel stays
mounted, independently of the file. Rows default to 22-map-unit Serif lettering with a
30-map-unit title. **Title size** and **Entry size** independently accept finite values from
8 through 96 map units, including fractions. Entry size also scales ordinary and compact icons.
Icons clear the measured row capital height, with compact markers scaled by their painted height,
not their empty design box. Symbols retain neutral transforms; artwork follows the theme through
`drawSymbol`. Custom icons and path samples are not supported. Symbol-placement settings and user
Layers are unchanged.

Titles and labels share `isLabelText`: nonblank single-line text, at most 100 UTF-16 code units,
with the same forbidden characters as map labels. There are at most 50 rows. Requested dimensions
are finite, positive and at most 8192 per axis. Text ink extents, overhang, ascent and descent
determine the derived content floor; panel size is the maximum of that floor and the requested
size. A native untransformed measurement context is shared by editor and export preparation.
Bundled title fonts load independently of the Labels layer and refit without a document edit.

**Columns** offers Auto and fixed 1, 2, 3 or 4. New panels use Auto; absent `columns` in an old
record means 1. Fixed columns contain consecutive entries with balanced row counts and extra rows
on the left; unused columns are omitted. Auto packs measured rows into the requested height and
adds as many columns as needed, including more than four. Its height floor fits the title and
the tallest single row, plus padding and the decorative minimum. Width grows to fit all columns
and contracts as height increases without overwriting requested dimensions.

Movement uses map-space pointer deltas. The fitted panel stays inside the map while moving or
resizing, flush against any edge or corner without a margin. Each anchor axis is clamped from zero
through the map extent minus the fitted panel extent. An oversized axis is pinned to zero; its
overflow is clipped without shrinking the layout or changing content. The visible panel and resize
grip remain editable; clipped overflow has no legend hit targets. Editor and exports clip all
artwork, including decorative ink at flush edges and inside export margins.
Fit frames only the map; entering **Edit position / size** reveals a panned-away panel at the
current zoom without a document edit. Finishing removes handles, not artwork.
Resizing uses the shared content floor and fits the current Auto reflow, committing size and
position together in one history step. Content and lettering growth shift the anchor only as far
as needed, within the same undoable edit. Bundled-font settlement refits without a separate history
step, revision or dirty change. Gesture previews are separate from project data and committed once
on primary release; cancellation, blur, history, replacement, tool changes and dialogs discard
previews. Unchanged gestures preserve Redo. Pan gestures retain precedence.

Creation and all completed legend changes share document Undo/Redo and dirty tracking, including
the absent state. Rejected or unchanged edits preserve revision and Redo. Hidden records retain
all data and lose their hit targets. Same-size generation retains the legend with Keep on or off,
including through generation history. New, resized Generate and Detail produce no legend; the
parent of a Detail remains unchanged. Existing discard prompts include legend-only changes.

`project-file.ts` omits the optional field when absent, preserves v3/v4 selection, and rejects
unknown keys, missing required nested keys, invalid style/font/coordinates/sizes/text, over-limit rows and
non-built-in kinds with field/index errors before installation. Visible and hidden records
use the existing Web and Desktop routes. Valid legacy off-map coordinates open clamped, including
hidden records, without a history entry or dirty change solely for normalization. The next Save
writes the fitted x/y, preserving requested dimensions and optional-field omissions. Save captures
request-time content and waits for bundled title fonts, including hidden legends, before fitting.
Legacy input validation still accepts finite x from -1,000,000 through map width + 1,000,000
and y from -1,000,000 through map height + 1,000,000, inclusively; malformed fields are not repaired
by placement. Supported old files require no migration;
files with legend data require an LG1-capable reader (older readers reject the unknown field).
LG2 `columns`, `titleSize` and `entrySize` are independently optional and strictly validated.
Missing sizes retain 30/22; opening and saving does not add omitted fields. Explicit LG2 fields
or off-map coordinates may be rejected by pre-LG2 readers; file-version selection is unchanged.

The fixed canvas `legend` group follows every reorderable item and precedes `frame`; it is not
a reorderable or lockable layer. Export snapshots own entry copies. `buildMapLayers` prepares
one map-space layout, even on the raster-only coastline-cap path, and `drawMapLayers` paints it
before frame lines. PNG, PNG tiles and SVG share deterministic vector art and clipping; editor
affordances are excluded. Absent/hidden legends skip export measurement, paint and legend-only font
embedding. Text is emitted through the SVG recorder's escaping rather than raw markup.

Implementation: `map-legend.ts`, `legend-layout.ts`, `legend-render.ts`, `legend-text-measure.ts`,
`project-history.ts`, `editor-store.ts`, `map-canvas/`, `legend-properties/`, and `toolbar/`.

## Not yet activated

| Slice | Feature | Status |
| --- | --- | --- |
| S4b | Labels | done: S4b1 (model, geometry, drawing, history entries, project files and PNG export), S4b2a (label tools and store editing) and S4b2b (Labels tool group, Properties controls, keyboard and the canvas label layer); all activated, see above |
| S5 | Landmass generation (continents and islands) | activated (S5b) through the **Generate…** menu button and the Generate map dialog, on top of the S5a1 generation core (`prng.ts`, `noise.ts`, `generation-options.ts`, `landmass.ts`) and S5a2 (the generation Web Worker, its client, `EditorStore.generateMap` and the `generate` undo step); S5d adds the **Keep existing symbols, paths and labels** checkbox (off by default: a dialog generation removes symbols, paths and labels in the same undo step; `generateMap(options)` outside the dialog keeps everything); see the activated features above. World relief, climate, rivers, settlements, roads and naming are activated above. Still out: tracking auto-placed symbols, partial removal (for example only items on water), saving the keep choice, heightmap import/export and erosion simulation; the seed and generation options are not saved in the project file |
| S5 | Coastline rendering | activated (S5c): smooth, ink-outlined Land/non-Land edges on the canvas and in Export PNG; see the activated features above. P0 S5 is done (S5a1, S5a2, S5b, S5c). Theme palettes, including Parchment, are done in T1, and the paper grain, inner shading and ripples in T2. The border frame and compass rose are activated in T3 |
