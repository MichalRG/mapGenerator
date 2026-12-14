# Fantasy Map Generator: user guide

This guide describes every feature of the editor by what you do with it. For the exact controls, limits,
file format details and the source files behind each feature, see [FEATURES.md](FEATURES.md).

The editor runs in the browser (`npm start`, then http://localhost:4800) or as a macOS desktop app
(`npm run desktop`). Everything works locally: there is no account, server or cloud storage.

## The editor at a glance

- **Menu bar** (top): New, Open, Save, Export PNG, Export…, Generate…, Theme, Border frame, Compass rose,
  Legend, Scale bar, Grid, Map details…, Places…, Detail map…, Export settlements, Undo, Redo, Zoom out, Zoom in, Reset view and the zoom percentage.
- **Layers list** (top left): Labels, Crests, Resources, Symbols, Paths, Regions, Land and Water, each with
  show/hide and lock; the six item layers can also be moved up and down.
- **Tools strip** (left): View (Pan and Measure), Terrain, Biomes, Symbols, Resources (Resource and
  Crest), Paths, Regions and Labels tools.
- **Map canvas** (centre) with pan and zoom.
- **Properties panel** (right): the settings of the active tool or the selected item, including place notes.
- **Status bar** (bottom): the active tool and its settings, and the pointer's map coordinates.
- Errors appear in a banner under the menu bar with a **Dismiss message** (×) button.

## Creating a map

### Start or generate

- **New** opens a size picker, initially **2048 × 2048** on every opening. Choose a preset
  (1024 × 1024, 2048 × 2048, 4096 × 4096 or 4096 × 2048), or enter **Width** and **Height**
  independently in map units. Each must be an integer from **1 to 8192**, inclusive. **Create map**
  starts an empty all-Sea/None map with default settings and empty history, fitted to the viewport.
  Unsaved changes require **Discard changes** confirmation, including focused fields committed on blur.
  **Back** declines; **Cancel** or Escape closes without replacing the map. Focus returns to New.
- **Generate…** creates land automatically: choose a **Style** (Continents, Islands, Archipelago or
  Pangaea), the **Land amount** and a **Seed**. **Decorations** (on by default) adds biome-specific
  symbols and a sparse sprinkling in open seas; turn it off to suppress decorations, not World settlements.
  **Mirror decorations** starts on and flips some generated decorations horizontally, including
  hills and dunes. The same seed and options reproduce the same orientations.
  Its size picker has the same presets, units and bounds as New, but starts at the active
  map's exact dimensions every time. Drag the **Generate map** title to move the panel, or focus the
  title and use the arrow keys. The panel stays open after generation. Drag the exposed map to pan
  and use the editor's zoom controls, or collapse the panel for more room. **New seed** picks a seed.
  Press **Generate** or **Generate atlas** to see it on the map.
- Choose **Themed atlases** in **Generate…** to create an editable **1600 × 1120** map. The **Atlas
  style** sets the type of geography, climate, symbols, and decorations. **New seed** creates new
  terrain and settlements in the same style. Use **Map palette** to change the colours. The same
  style and seed reproduce the map's layout. Unsaved changes require confirmation before the atlas
  replaces the current map.
  **Lanternwake Isles** charts curved, dashed sea routes between public harbours on different islands.
  Some seeds scatter wave symbols over open sea. About two in three seeds
  have a foggy pirate bay whose harbour is the island's only settlement. When the bay appears,
  there is a 30% chance of one Kraken or Leviathan in nearby open water. Dragon Isle has its own
  30% chance and takes a separate, uninhabited island whenever both landmarks appear. Its dragon
  can be flying or perched. **Places** lists these landmarks and **Select symbol** can edit the artwork.
- **Generator** offers **World** (the new default) and **Classic**. Classic reproduces the previous
  algorithm for the same seed, dimensions and options. Both retain all four landmass styles,
  Mountain style, size, Land amount, Seed, New seed, Decorations and Keep existing.
  World separates the coastline from relief: seeded, noisy mountain ranges can run anywhere on
  Land, including near coasts, rather than always peaking at the landmass centre.
  World biome boundaries use seeded domain warping scaled to the shorter map side, including on
  8192-unit maps and rectangular maps. Mountain ridges wind laterally and vary in width, with Snow
  and Rocks following the high ground. These shapes are stored in the generated raster and shared
  by the editor, PNG and SVG exports. Regenerating an old World seed can change biomes and dependent
  decorations, rivers, settlements, roads and names. Open keeps an existing project's saved rasters and objects intact, without regeneration
  or migration.
- World adds **Mountains** (None, Few, Normal, Many; default Normal), **Mountain passes** (None, Some,
  Many; default Some) and **Coastline** (Mixed, Smooth, Normal, Rugged; default Mixed).
  Mountains changes ridge count and length. None removes Rocks and, with default Temperate and
  Cold north off, Snow, but keeps gentle Hills;
  Hills may still receive Mountain artwork under the existing decoration policy.
  Passes cut low crossings through ridges where there is room, without creating rivers or roads;
  they have no effect with Mountains None. Neither relief control changes the coastline.
  Mixed creates broad curves and adds irregular detail in patches, so one shoreline can have both
  soft bays and rough headlands. This applies to Standard and Narrow coastal sea layouts.
  Choose Smooth for softer curves throughout or Rugged for more jagged edges.
  The separate Soft coast setting controls how the shoreline is drawn.
  **Sea coverage** offers Standard, Narrow coastal sea along one seeded edge, Central sea, Varied,
  and No sea. **Central sea** winds between landmasses that reach the map frame, with bays and
  islands. **Varied** chooses Central sea for roughly one in four seeds and Standard for the others.
  Regional layouts extend land to the map frame and let **Lakes** control inland water.
  **Brush shape** applies the editor's Hard circle, Soft or Rough terrain brush along the generated sea
  shoreline. **Soft and rough** mixes them in patches. **Original** keeps the standard generator output.
  The brush can add a small amount of land at the shoreline.
  **Climate zones** under World’s **Climate preset** places snowy regions in the north,
  forests across the middle, and warmer deserts farther south. Selecting it from Standard
  switches Sea coverage to No sea so the zones fill the map.
  In Standard, Land amount targets Land plus enclosed Water; the nearest attainable threshold can differ from
  the requested share when a bay closes into a lake.
  Classic hides all World-only controls. Switching back to World restores their choices.
  Generator and World choices survive reopening, New and Open for this editor session, but are
  not saved and do not edit the map by themselves. Generate captures them before confirmation;
  controls are disabled during confirmation and generation. Project files store the final
  terrain, biomes and items plus the generation settings described below; no file migration is needed.
- **Custom generation settings are saved with the map.** Every applied World or Classic result (same size or
  resized, and the `generateMap` API) records the generator version and every option, seed
  included, in the project file. Undo of that generation restores the previous settings; later
  manual edits keep them. **Map details** shows "Generated with seed S (generator vN)". In the
  Generate dialog, **Use this map's settings** (shown only for maps that have them) sets every
  option and the Seed field back to those values, so pressing Generate at the same size rebuilds
  the same terrain. A result identical to the current map changes nothing, including the settings.
- **Presets** (in the Generate dialog, under Keep existing) save named sets of options, seed
  included: choose **Save as…**, type a name (1–40 characters, trimmed) and press **Save**; saving
  with an existing name replaces that preset. Pick a preset and press **Apply** to set every
  option and the Seed field, or **Delete** to remove it. Presets never change the map size. Up to
  **20** presets are kept in this browser profile or desktop app (`localStorage`), never in map
  files; at 20, Save is disabled for a new name with "Delete a preset first (20 max)." If storage
  is unavailable the preset is "kept for this session only". When applied settings were made
  with another generator version the dialog says "Made with generator version N; the result may
  differ."
- World **Climate preset** offers Temperate (default), Arid, Lush, Cold, Swampy and Custom.
  Target percentages for Plains (Grass), Forest, inland Sand/Desert, Swamp and Snow are:

  | Preset    | Plains | Forest | Desert | Swamp | Snow |
  | --------- | ------ | ------ | ------ | ----- | ---- |
  | Temperate | 55     | 31     | 7      | 3     | 4    |
  | Arid      | 29     | 12     | 53     | 5     | 1    |
  | Lush      | 24     | 61     | 5      | 8     | 2    |
  | Cold      | 26     | 19     | 6      | 4     | 45   |
  | Swampy    | 32     | 28     | 7      | 30    | 3    |

  Custom shows five keyboard-operable sliders from 0 to 100, in steps of 1, displaying their values.
  It starts with Temperate's mix. Values need not add up to 100: they are normalized over Land
  excluding protected beaches, Rocks and Hills. Whole-cell quotas round down; remaining cells go
  to the largest fractional remainders, ties in table-column order. Inactive Custom values are
  remembered but do not affect presets.

- World **Rivers** offers None, Few, Some and Many; **Some** is the default. Rivers start on
  high wet hills or mountains where possible, prefer colder or wetter ground, join tributaries
  and drain to Sea or an existing lake. Few targets **2-4 main systems**, Some **4-8** and
  Many **8-14**, regardless of map size or climate, including Arid. A main system has its
  own water mouth; its tributaries do not count as additional systems. Unsuitable terrain
  may support fewer.
  Most main systems favor mountain passes and nearby high ground when suitable routes exist.
  Mountain passes that cannot support a downhill course are skipped, and Mountains None still permits
  hill sources. Lakes can receive a river at its mouth. None generates no new
  rivers; with Settlements also None there are no new settlement roads or names. It preserves
  terrain for the same request, not the biomes or decorations produced by older algorithm versions.
  Classic never generates rivers.
  Eight-neighbour, distance-aware routing and seeded alternating meanders replace grid
  stair-steps with rounded courses. Meanders grow downstream and weaken in mountains,
  using connected Land around the routed cells. Diagonals require
  dry Land on both sides, and rivers enter receiving water only at their mouth.
  Entire courses stay at least **3% of the shorter map side or six cells (24 map units)**
  apart, whichever is greater, except locally at their declared confluences.
  Each reach is at least 8% of the shorter side; longer reaches are at least 1.15 times
  their endpoint distance, bend in both directions and have no near-straight run longer
  than 4% of that side. Narrow ground that cannot support a legal shape emits no stub.
  A system has at most three tributaries, or four for a main course at least half
  the shorter map side long.
  Nearby land becomes wetter for climate assignment, favouring Forest and Swamp rather than
  inland Desert when permitted, without changing terrain, beaches or relief reservations.
  New decoration centres avoid rivers; retained symbols and paths remain unchanged and do not
  affect the generated network. Decorations and Mountain style do not change river geometry.
  Rivers is remembered for this session across reopening, Classic, New and Open; changing it
  does not edit the project. Controls are disabled during confirmation and generation.
  Generated rivers are ordinary editable paths: select and move their points, Save/Open them,
  or export the same taper, joins and estuaries to PNG or SVG.
  Existing saved projects need no migration or regeneration. Generating again with an old seed
  can produce different rivers, nearby biomes and decorations; retained and manually drawn
  paths are never rerouted automatically.
  Same-size Keep existing appends rivers after retained paths; Keep off replaces paths.
  Resizing starts a fresh map containing only generated paths. Paths locks block same-size
  World generation with Rivers other than None, even if locked while generation is pending.
  The 2000-path limit keeps all retained paths and adds only a downstream-connected prefix
  that fits, reporting omitted rivers even with no space. Clipping affects placed paths only,
  not the already generated biome raster or decoration choices. Generate, Undo and Redo
  restore path order together with the other map changes.

- World **Settlements** offers None, Few, Some and Many, default **Some**. Targets are **3-6**,
  **6-12** and **12-20** settlements per map, not per unit of area. Small, fragmented or unsuitable
  land can support fewer or none without an error. None also suppresses new roads and settlement names.
  Sites favour coasts, sheltered harbours, river banks, confluences, mouths and gentle land.
  They avoid Rocks, Snow, Swamp and river centrelines. Minimum spacing is
  **max(32 map units, 5.5% of the shorter map side)**. Hills require adjacent Land relief differences
  no greater than **6000**. Inland Desert needs wetness **700 or more** and inland Water or a
  generated river within **8 units**, independent of Decorations; coastal Sand within **12 units**
  of Sea remains eligible. Water access is scored within **12 units**, with **24-unit** flank probes
  for sheltered shores. The visibly largest capital favours the land centre or a major river.
  Settlement centres stay at least **4% of the shorter side** from the frame (**6%** for
  the capital). Suitable inland alternatives balance crowded coastal quadrants; unsuitable
  ground is never used just to fill a region.
- **Settlement style** defaults to **Illustrated**: Cathedral city/Castle town, Market town/Walled
  town/Town, Village/Hamlet/Manor, and coastal Harbour town/Port. **Markers** uses Star circle for
  the capital, Ringed dot for large, Big dot for medium and Dot for small. **3D** uses the 3D
  settlements by size: 3D city for cities and castle towns, 3D town for towns, market and walled
  towns and manors, 3D village, 3D hamlet, and 3D port on the coast. Tier scales are
  **1.6/1.3/1/0.75**. Switching style keeps sites, sizes, roads and names unchanged.
  New tree, mountain and hill decorations are cleared within **24 units** of each settlement.
  Existing kept symbols and all new decorations outside the clearings remain unchanged.
- **Roads** defaults to **Main**, connecting the capital to reachable large and medium new
  settlements using Solid roads, **3 units** wide. **All** also gives small settlements Dashed
  tracks, **2 units** wide, to their nearest neighbour. If that neighbour is on disconnected land,
  a nearest reachable fallback must be within **twice** the nearest distance; otherwise no track
  is added. Duplicate links are omitted. **None** adds no roads, without suppressing rivers.
  Roads work with Rivers None, prefer plains, gentle slopes, passes and narrow river crossings,
  and stay on Land, including between saved vertices. Rounded bends replace grid stair-steps.
  Long links use consecutive editable paths with at most **500 points** each, admitted in full.
  Seeded gentle bends make the routes less mechanical. Nearby connections can share one
  trunk and exact junction, so a road need not be a direct settlement-to-settlement path.
  Tracks can reuse solid roads without drawing the trunk twice.
  Generated shared interiors also merge when trunks have different subdivisions or directions.
  Only new generated roads are normalized; Open and Keep preserve existing roads.
  Narrow passages may keep a locally straighter legal course after alternate routes are checked,
  never a water shortcut.
- **Name settlements** is checked by default and creates nearby ordinary straight labels
  with deterministic fantasy names. Unchecking it does not move settlements or roads.
  Measured text and halo bounds keep new names inside the map and clear of new settlement
  artwork and other names. Generation tries alternate nearby positions and suitable sites;
  if none fit, it produces fewer settlements, possibly none, with naming either on or off.
  A reduced layout rebalances eligible sites across viable quadrants and adjusts their tiers
  before fitting names again, rather than keeping a crowded prefix.
  Existing kept labels and decorations do not move.
  These four World choices survive reopening, New, Open and switching to Classic and back,
  without editing the map; Classic hides them and adds no settlements, roads or names.
  Confirmation captures the choices and disables controls during confirmation and generation.
  Same-size Symbols, Paths and Labels locks block requested settlements, roads and names,
  respectively, both before dispatch and if locked while waiting. Keep existing preserves old
  items and appends new ones; Undo/Redo restores the complete generation, including names.
  Resize creates a fresh map; failed or stale results do not replace the current document.
  Generated items use existing selection/editing tools and Save/Open without migration.
  Canvas, PNG and SVG share their symbols, depth order, road styles and label placement.
  At the **10000-symbol**, **2000-path** or **2000-label** limits, retained items are never evicted.
  Capital and settlements have priority over decorations, rivers over main roads, and main roads
  over tracks. A settlement that cannot fit receives no label or dependent road; full path or label
  layers do not remove settlements. The status reports omitted items.

- **Desert areas** and **Swamp areas** independently offer None, Few, Some and Many (both default Some):
  targets of 0, 1, 3 and 6 separate connected patches. None removes that biome's inland share before
  normalization, even if its preset or slider asks for more; Desert None does not remove beaches.
  A positive area choice does not force a zero-share biome. If all allowed shares are zero, the
  allowed Temperate mix is used. Shares are approximate (within five percentage points on suitable
  connected ground). Small or fragmented land may support fewer regions or smaller shares.
  Regions start with at least four connected cells, reuse their own unplaced quota where possible,
  then leave remaining ground as Plains rather than scattering isolated cells.
- **Cold north** is on when selecting Cold and off when selecting any other preset. Override it
  after choosing a preset if desired. Temperature falls toward the map's top and with height,
  creating northern snowfields and high snow caps. Default Temperate without Cold north keeps Snow
  on eligible ridges; other climates, or Cold north on, permit broader snow below ridge height,
  including with Mountains None. Deserts prefer warm dry interiors and rain-shadow ground;
  Swamps favour low wet land near water; Forest favours wetness and inland lakes.
  Kept user rivers do not affect the climate. Preset changes preserve area choices and Custom
  values; all climate preferences survive reopening, New, Open and switching Classic/World,
  without dirtying the map, adding undo steps or saving climate fields.
- **Mountain style** in Generate offers **Blended** (the default for fresh settings), **Classic**,
  **Sketched**, **3D** and **3D outlined**. Blended substitutes Blended peak for Mountain, Blended range for Mountain trio and
  Mountain range, and Foothills for Hill, including in Snow, Hills and Rocks. Sketched substitutes
  Sketched peak for Mountain, Sketched range for Mountain trio and Mountain range, and Sketched ridge
  for Hill. 3D substitutes 3D peak for Mountain, 3D snowy peak for Snowy peak, 3D mountain range
  for Mountain trio and Mountain range, and 3D hill for Hill; 3D outlined does the same with the
  outlined 3D kinds (3D peak (outlined) and so on). Blended and Sketched keep the snowy cap
  on Snowy peak, whose base is now rounded and uninked. Shaded peak is manual-only. Positions, scales,
  spacing, counts, terrain and biomes stay identical for the same seed and other options. With
  Decorations off no mountain style adds decorations.
  The choice alone does not edit the map. It is remembered across dialog reopening, New and Open
  for this editor session, not saved. Generate captures it at the press, including during
  confirmation; the select is disabled during confirmation and generation. Keep existing retains
  placed symbols with their original kinds rather than converting them.
- The **Extras** section of Generate (after Decorations) adds the newer map features, for both
  generators. A fresh editor starts with **Cliffs** Some, **Wilds** Light, **Tree style** Classic,
  **Sea creatures** on, **Resources** Some, **Resource placement** Whole map and **Crests** Cities; the dialog remembers your last choices for the session, like the other
  controls, and presets, *Use this map's settings* and the map's generation record keep them.
  - **Symbols** (2D/3D, first in Extras, a fresh editor starts with **2D**) chooses 2D or 3D objects
    for the whole generated map in one step. **3D** turns every generated symbol that has a 3D version
    into it after generation: mountains, ranges, snowy peaks, hills and foothills (also the blended,
    sketched and flat variants), trees, settlements by size class, castles, bastions, towers, landmarks
    (ruins, temple, cave, mine, bridge, oasis), ships and clouds. Positions, names, roads, rivers,
    resources and crests stay exactly as with 2D; symbols without a 3D version (markers, creatures,
    dead, jungle and palm trees, bushes, fog, big fish, whirlpools) stay as they are, and **Markers**
    settlements stay markers. While 3D is chosen, **Mountain style**, **Tree style** and **Settlement
    style** are disabled with the hint *Set by Symbols: 3D*; their values are kept and apply again when
    you switch back to 2D. Presets and the map's generation record keep the choice; older ones load as 2D.
  - **Cliffs** (None/Few/Some/Many) draws ordinary, editable Cliff paths: coastal cliffs along high
    coastline runs with the drop facing the sea, and inland escarpments along strong steps at the edges
    of Hills and Rocks with the drop facing the lower ground. Each is 60–260 map units long, keeps clear
    of generated rivers and roads and away from settlements. A 1024 × 768 map gets about 2–4 (Few),
    5–8 (Some) or 9–14 (Many), scaled with the map area and limited by suitable ground; cliffs only
    use the path capacity left after rivers and roads. While the **Paths** layer is locked, Generate
    skips cliffs and keeps the existing paths.
  - **Wilds** (None/Light/Heavy) paints the Wilds overlay in organic patches on Land, never on Snow:
    about 10% (Light) or 25% (Heavy) of the Land, mostly *Tufts and dust* with some *Dust only* and
    *Tufts only*. Generated Wilds replace the map's earlier Wilds in the same undo step.
  - **Tree style** **Flat** or **3D** swaps generated Conifer, Conifer group, Deciduous and Deciduous
    group for their flat banner or 3D versions at the same positions; other trees stay unchanged.
  - **Sea creatures** places 1–3 Sea serpents and Sea snakes in open sea (well away from Land and the
    other symbols), more on larger seas, when Decorations is on.
  - **Resources** (None/Few/Some/Many, a fresh editor starts with **Some**) places resource badges on
    the [Resources layer](#resources) where the land under the whole badge and the mountains and hills
    around suit them: Gold (rarer) and Diamond (rarest, deep in the mountains or by snowy peaks) among
    mountains; Iron and Stone among mountains or hills; Coal among hills or at the foot of mountains;
    Wood in thick forest; Wheat and Cattle on open plains away from mountains (often by rivers); Horses
    on open plains without forest or mountains nearby; Sheep on grass or hill pasture away from swamps
    and mountains; Pigs at forest edges; Rice in swamps or on wet lowland by water, not in a cold
    north; Grapes on warm (southern) grass and hills away from swamps, forest, snow and mountains; Salt in
    deserts and on sandy coasts; Fish in the water just off a coast. Land resources never hang over the
    sea, and a kind the map has no place for is left out. A 1024 × 768 map with the default land gets
    about 4–7 (Few), 8–14 (Some) or 15–24 (Many), scaled with the amount of Land. Resources keep at least 80 map units apart and clear of
    settlements and the other generated symbols. A locked **Resources** layer blocks a generation that
    adds resources, like a locked Symbols layer blocks decorations.
  - **Resource placement** (next to Resources, disabled while Resources is None) chooses where the
    resources go. **Whole map** (the default) scatters them as described above. **Near settlements**
    gives each generated settlement its own resources 40–150 map units around it, on ground that suits
    them (fish by coastal towns, wood by forest towns …), a different kind for each where the ground
    allows: Few gives 1 each to the largest settlements (as many as Few would place on the whole map),
    Some 1–2 and Many 2–3, cities and castle towns getting the higher number. The same spacing applies.
    Near settlements needs the **World** generator with settlements: otherwise no resources are placed
    and the dialog says *Needs the World generator with settlements*.
  - **Crests** (**Off / Cities / Regions**, Cities in a fresh editor) places built-in [crests](#crests).
    **Cities** puts one next to each of the 3–6 largest settlements of a **World** map (cities and
    castle towns first), each a different crest, to the upper right of the town and clear of its name
    where possible; the Classic generator and World maps without settlements place none. **Regions** puts
    one crest at the visual centre of each of the map's [regions](#regions-and-kingdoms) that the generation keeps
    (with **Keep existing** on), each a different crest (past ten regions the ten crests repeat in a
    shuffled order), at 70% size, moved off settlement names, towns and other crests where a nearby spot
    is clear and kept on the map. Without kept regions (Keep existing off, or a map without regions)
    Regions crowns the landmasses instead: one crest at the centre of each connected Land area holding
    at least about 2% of the map's land, largest first, at most ten. Regions works with both generators.
    A locked **Crests** layer blocks a generation that adds crests. Maps, presets and generation records
    saved when Crests was a checkbox (on) load as **Cities**.
  Each extra uses its own random stream, so turning one on or off never changes the terrain, biomes,
  rivers, settlements, roads, names or other decorations for the same seed. Maps, presets and
  generation records made before the Extras load as before, with every extra off.
- Snow gets mostly Snowy peak and some Mountain; Hills mostly Hill and some Mountain. Rocks mixes
  Mountain, Mountain trio and occasional Mountain range. Forest mixes Conifer, Deciduous, Conifer group,
  Deciduous group and occasional Dead tree; Swamp gets occasional Dead tree. Sand/Desert gets sparse
  Desert bush (5% of candidates) and rare Oasis, only within a complete 17 x 17-cell Land/Sand square.
  Generate adds at most two oases; with Keep existing on, every retained oasis counts toward that
  limit, and none is removed if you already have more than two. Manual placement has no oasis limit.
  **Lakes** is available in both Classic and World. **Natural** keeps the enclosed basins formed by
  the coastline, **None** fills them, and **Few**, **Some**, and **Many** add progressively more
  inland Water where a lake and its shore fit. In World maps with rivers on, these settings reserve
  some river routes for lake inlets when suitable drainage exists, favoring sources in the mountains.
  **Hills and dunes** adds sparse green Hill pairs and Hill ranges to Grass, Forest and Hills, and Dunes,
  Dune pairs and Dune fields to interior Sand. The new accents use spare decoration space and can
  coexist with resources. This choice is on for fresh editor settings, and saved generation settings
  that predate it retain their original placements until you turn it on.
  The generator leaves space for the full size of each land decoration beside rivers and lake shores.
  Existing generated artwork takes priority for spacing and capacity. Open Sea may get up to five Ship, Sailing ship, Big fish or Whirlpool symbols,
  at least 48 map units from Land cell centres, never on inland Water lakes. All generated centres
  stay at least 24 units apart. Generate adds at most **3000 decorations** per run, distinct from the
  **10000 symbols per project** limit; with Keep existing on, only the remaining capacity is available.
- At **the same size**, Generate edits the current document: layer locks and replacement confirmations
  apply; **Keep existing symbols, paths, labels and regions** keeps your items, otherwise they are removed.
  A changed result is one undo step and retains settings and the current desktop file.
- Changing **either dimension** generates a **fresh document**. No source items, settings, locks, history
  or save destination carry over; Keep existing does not apply. Unsaved source changes require explicit
  discard confirmation before dispatch. The source remains active until generation succeeds; a failure
  preserves it. Closing after dispatch does not cancel. A late result cannot replace another document
  or discard persisted edits made after dispatch. The new generated map is unsaved and fitted to view;
  its first desktop Save asks for a destination.
- One map unit is one pixel in a 1× PNG; terrain cells cover 4 × 4 map units and partial edge cells
  are clipped to the exact size. Grids with fewer than three rows or columns generate Sea/None and
  no decorations. Larger valid maps still have the existing project-file, image-export, SVG and
  coastline limits; not every export scale or format fits. Browser Save downloads do not clear
  the unsaved-changes checkpoint.

The maximum-size World budget is **10 seconds per 8192 x 8192 run**, from Generate (or the final
confirmation) to visible applied success. The worker failure timeout remains **30 seconds**.
GN2b candidate measurements on 2026-11-30 with Apple M4 Pro, Node 20.19.4 and HeadlessChrome 158
against `ng serve` at `127.0.0.1:4802`, 8192 x 8192, seed 541923 and Decorations on:

| GN2b World profile | Fresh worker | Repeat |
| --- | --- | --- |
| Defaults | 3.402 s | 3.573 s |
| Pangaea, 70% Land, Many mountains/passes/rivers/settlements, All roads | 6.946 s | 6.809 s |

Each time includes a new applied result and two painted frames after dispatch/final confirmation.
These candidate timings are not guarantees for other hardware or workloads. Very detailed biome
rasters can still use the existing stepped-border rendering fallback: the seed-42 maximum-size
geometry fixture exceeds the unchanged smoothing cap. Canvas, PNG and SVG use the same saved
biome coverage; the 1024-unit ridge fixture was checked at aligned export coordinates.

Historical GN1 measurements on 2026-11-28 with Apple M4 Pro, HeadlessChrome 158.0.0.0 and the Angular development server
(`ng serve`, port 4801 because 4800 was occupied), with seed 42, Decorations on and Classic
Mountain style:

| World profile | Fresh worker | Repeat |
| --- | --- | --- |
| Continents, 40% Land, Normal mountains, Some passes, Normal coastline | 0.973 s | 1.148 s |
| Archipelago, 70% Land, Many mountains, Many passes, Rugged coastline | 1.877 s | 1.999 s |

These are GN1 measurements, not GN2 performance evidence or a guarantee for other hardware or browser workloads.

GN2 measured on the same Apple M4 Pro and browser under `ng serve` (port 4803), 8192 x 8192,
seed 42, Decorations on and Classic Mountain style:

| GN2 World profile | Fresh worker | Repeat |
| --- | --- | --- |
| Defaults: Temperate, Some Desert/Swamp areas, Cold north off | 2.065 s | 2.298 s |
| Pangaea, 70% Land, Many mountains/passes, Rugged coast, Custom 18/18/23/20/21, Many Desert/Swamp areas, Cold north on | 2.681 s | 2.865 s |

Each time includes fresh visible application and its rendered frame, beginning at Generate or
final confirmation. These candidate measurements are not guarantees for other hardware or load.

### Paint terrain and biomes

- Terrain brushes: **Land**, **Water** (lakes) and **Sea**. Painting land on water gives Grass/Plains;
  painting water removes land and its biome.
- Biome brushes (only on land): **Grass/Plains**, **Sand/Desert**, **Rocks**, **Forest**, **Snow**,
  **Swamp** and **Hills**.
- Select a Terrain or Biome material, then choose **Bucket fill** in the **Paint mode** selector
  in Properties. Click once to fill a matching region; dragging does not fill more regions.
  Terrain fill matches the clicked cell's original terrain (Sea and Water are distinct), ignoring
  biome differences. New Land gets Grass/Plains; Water and Sea clear the biome. Selecting Land on
  existing Land leaves its biome unchanged.
- Biome fill matches the clicked Land cell's original biome, including None, and cannot cross water
  or another biome. Both fills connect only horizontally and vertically, never diagonally.
  For example, outline an enclosed Sea region with Land, then Bucket-fill the inside with Land.
- A fill is **one Undo step**. Locks on either the source or destination terrain area block it:
  Sea and Water use the Water lock, and biome edits use the Land lock. Hidden layers are not locked.
  A matching target or blocked click changes nothing and preserves Undo and Redo.
- Choose **Brush** to resume click-and-drag painting. Bucket fill disables size and shape and hides
  the brush preview, but retains their values. Paint mode is shared across paint materials and
  survives New, Open and Generate for this editor session; it is not saved in project files.
  Filled rasters appear in canvas and exports through the same existing coastline and biome-border
  rendering, including Soft coast and the large-grid coastline limits.
- **Brush size** (4–256 map units) is in the Properties panel. Hold **Command** while pinching on the
  trackpad or scrolling the mouse wheel over the map to resize the brush or Scatter radius.
  Hold **Shift** during a brush drag to preview a straight
  segment from the last painted point. Release Shift or the pointer to paint the segment.
- **Brush shape** beside size offers **Hard circle** (default), **Soft** and **Rough**.
  Soft feathers coverage with fewer whole cells toward the rim, not translucent paint.
  Rough makes a spatially irregular edge. Both keep a solid center and stay within the selected radius.
  The pointer preview shows the size and edge style, including under zoom and pan.
  Shape is shared by terrain and biome brushes for this editor session and survives New, Open and Generate.
  A stroke keeps the size and shape it started with and remains one Undo step.
  Saved projects and PNG/SVG exports contain the painted result, not the preference or cursor.
  Shapes do not change coastline rendering or the existing large-grid coastline limits (D3b).
- By default, coastlines and biome borders are drawn smooth with an ink outline at every zoom, on screen and in exports.

#### Wilds (dust, grass tufts and cracks)

- **Wilds** is the last button of the **Biomes** group. It paints an overlay over Land without changing
  the biome underneath: dirty, mottled dust (dark olive-brown blotches and fine grit; sepia on Parchment,
  grey in Monochrome) that darkens the ground, and small ink grass tufts and specks scattered on some
  cells. The dust fades out over a ragged edge, so painted areas blend into the ground around them.
- **Effect** selects **Dust and tufts** (the default) or **Cracks**, in both Add and Erase.
  Cracks add ground fissures independently: painting or erasing either effect preserves the other.
  Painting cracks on bare Land adds no dust or tufts. Repeated painting creates no extra undo step.
- The **Wilds** fieldset in Properties has **Mode** (**Add** or **Erase**) and **Style** (**Tufts and dust**,
  **Dust only** or **Tufts only**; disabled in Erase mode). Add paints the chosen effect (using Style for dust/tufts); Erase removes only that effect.
- Wilds use the usual **Brush size** and **Brush shape**; they paint with the brush only, so Paint mode is
  hidden and Bucket fill does not apply. Each stroke is one Undo step.
- Wilds only stay on Land: Sea, Water and lakes are never painted, and painting Water or Sea (brush,
  Bucket fill or Generate) over Wilds removes them in the same Undo step. New clears them.
  Land biome changes preserve cracks. Generate preserves cracks on surviving Land, even when it
  replaces dust and tufts; Undo and Redo restore both effects together.
- They are drawn over biome colours and textures and under the coastline, paths, symbols and labels, at map
  scale. Hiding the **Land** layer hides them; locking it blocks Wilds strokes like the biome brushes.
  Saved projects, detail maps and every PNG, JPEG, tile and SVG export keep them. The look is fixed by the
  cell position, so redraws and exports are identical. Above the large-map coastline limit (D3b) only the
  raster is drawn, so Wilds are not shown there either.

### Symbols

- **Place symbol**: open a category in the **Symbol palette**, choose an artwork preview, then click
  the map in the default **Single** placement mode. Categories appear in order: **Mountains** (Mountain, Mountain range, Mountain trio,
  Snowy peak, Hill, Blended peak, Blended range, Foothills, Shaded peak, Sketched peak, Sketched range,
  Sketched ridge, 3D peak, 3D peak (outlined), 3D snowy peak, 3D snowy peak (outlined), 3D mountain
  range, 3D mountain range (outlined), 3D hill, 3D hill (outlined), 3D foothills, 3D foothills
  (outlined); the plain 3D mountains and hills blend into the ground, the outlined ones are inked all
  round on a crisp shadow),
  **Trees** (Conifer tree, Deciduous tree, Conifer group, Deciduous group, Dead tree, Jungle tree, Palm
  tree, Bush, Desert bush, Fruit tree, Orchard, Flat conifer, Flat conifer group, Flat deciduous tree, Flat deciduous group;
  the four Flat trees use the simple style of the README banner, followed by 3D deciduous tree, 3D
  deciduous trees, 3D conifer and 3D conifers),
  **Settlements** (City, Village, Camp, Port, Hamlet, Town, Walled town, Castle town, Cathedral city,
  Market town, Manor, Harbour town, Stone cottages, Round walled town, 3D hamlet, 3D village,
  3D town, 3D city, 3D castle, 3D port, and black-and-white variants; the
  **3D** symbols are small isometric models lit from the upper left, with lit and shaded walls and
  roofs and a soft ground shadow, and the 3D trees have sculpted, rounded crowns and two-tone cones),
  **Markers** (Dot, Big dot, Ringed dot, Double ring, Star circle, Square dot, Battle, Skull, Pickaxe,
  Axe, Scythe, Hammer, Bow, Shield, Flag, Treasure, X marks the spot, Campfire, Quest, Unknown),
  **Fortifications** (castle, bastion, tower, Stone watchtower, 3D tower, 3D bastion, and
  black-and-white variants),
  **Landmarks** (Ancient ruins, Temple, Cave entrance, Mine, Volcano, Bridge, Oasis, Crater, 3D ruins, 3D temple, 3D
  cave, 3D cave (outlined), 3D mine, 3D mine (outlined), 3D bridge, 3D oasis),
  **Sea** (Ship, Sailing ship, Big fish, Whirlpool, 3D ship, 3D sailing ship), **Weather** (Fog, Cloud,
  Storm cloud, Tornado, Sea waves, 3D cloud; the 3D mountains are faceted rock lit on the left and shaded on the right, the ships cast
  a darker reflection on the water and the cloud a faint shadow on the ground),
  **Creatures** (Kraken, Leviathan, Perched Dragon, Deer, Wolf, Brown bear, Polar bear, Camel, Horse, Wild horses, Woolly sheep, Cow, Beaver, Flying dragon, Griffin, Eagle, Sea serpent, Sea snake),
  **People** (Farmer (man), Farmer (woman), Farmer (child), Warrior (man), Warrior (woman), Shield warrior
  (man), Shield warrior (woman), Bowman, Bowwoman, Lord, Lady, Siege engine),
  **Beastfolk** (Beast farmer (male), Beast farmer (female), Beast farmer (cub), Beast warrior (male),
  Beast warrior (female), Beast shield warrior (male), Beast shield warrior (female), Beast archer (male),
  Beast archer (female), Beast chieftain, Beast chieftess).
  **Custom**, when imported icons are present, stays last after these eleven built-in categories.
  **Symbol scale** goes from 0.25 to 4.
- Open **Mountains** and choose **Peaks**, **Hills**, **Dunes**, or **Mixed** to narrow the previews.
  **Ice Mountains** and **Rock Mountains** under **Peaks** draw layered ridges with fading bases.
  **All** shows the full category. Use **Hill pair** or **Hill range** across green terrain,
  **Desert hill** for low, rounded sandy ground, and **Dune**, **Dune pair**, or **Dune field**
  for wind-shaped sand ridges. **Mountains and hills** and **Mountains and dunes** layer taller
  rocky peaks behind lower terrain. Use **Symbol scale** to blend from larger clusters to smaller
  shapes around the edges.
- The nature additions are original vector art: broad jungle leaves with hanging fronds, a spreading
  palm, a low rounded green shrub with overlapping leafy lobes, ink leaf strokes and a short ground
  shadow, spiky desert scrub and a pool ringed by palms. Weather offers drifting
  feathered, translucent Fog mist in overlapping horizontal banks with transparent edges and tips,
  no ink outline, and visible terrain and symbols beneath. Existing Fog placements adopt the new
  appearance automatically without file migration; the opaque puffy Cloud is unchanged.
  Fog and the blending mountain artwork use partial
  transparency, including thumbnails; all artwork follows theme colours and centre-based symbol depth.
- **Blending mountains** add four original vector designs: **Blended peak** has one peak and short
  foothill hatches; **Blended range** has three overlapping peaks; **Foothills** has low rounded humps
  and fading hatching; **Shaded peak** has a lit face and a hatched shadow face. Their ink slopes
  give way to progressively fainter short hatches, with no bottom ink line. Slightly translucent
  bodies let terrain show faintly through, and the lower roughly 40% fades smoothly to full
  transparency without bands. Existing saved blending mountains adopt this look when opened,
  without changing their placements or the project format.
- **Sketched mountains** are three original hand-drawn-style designs: broad, low **Sketched peak**,
  **Sketched range** with three overlapping peaks of different heights, and **Sketched ridge**, a long
  low ridge with soft bumps that works as foothills. Each has soft curved slopes, a thin ink ridge line
  along the top only (the base stays open), a light stone face, a darker shadow face with short brown
  hatches and a few ground strokes; no snow caps.
  All mountains support Single, Scatter, independent randomisation, Shade, depth, names and notes.
  Random variant samples all twelve Mountains choices from any Mountains selection, independent of
  Generate's Mountain style. Canvas, PNG, joined tiles and SVG share artwork, fades and transforms.
- **Pictogram markers** are bold little map pictograms for story and strategy maps, about the size of
  the Star circle: crossed swords for a battle, a skull and crossbones, a pickaxe, an axe, a scythe, a
  smith's hammer, a bow with an arrow, a shield, a flag on a pole, a treasure chest heaped with gold, a
  red X marking the spot, a campfire, and an exclamation mark (Quest) or question mark (Unknown) in a
  circle. Coloured gives them steel, wood, gold and red accents; Parchment and Monochrome recolour them
  like other symbols. They are not settlements, so **Export settlements** leaves them out.
- **Creatures** are original ink-outlined vector pictures: an antlered stag, howling wolf, brown bear,
  light polar bear outlined for snow, single-hump caravan camel, a chestnut horse with a flowing dark mane and tail, a herd of three
  wild horses (grey, chestnut and bay), a woolly white sheep with a dark face and legs, a black-and-white
  cow with horns and flat-tailed beaver beside a log.
  Flying dragon spreads its wings above a faint shadow; Griffin has an eagle head, feathered wing
  and lion body; Eagle soars with spread wings; Sea serpent raises coils above waves; Sea snake is a slim
  teal serpent with a finned head swimming in low arches above short water lines.
  The terrestrial creatures and Griffin are side views, readable at scale 1 (64 map units).
  They support Single, Scatter, all four independent randomisation controls, Shade, Random shade,
  undoable shade edits, depth and Places. Flying creatures use ordinary symbol depth, not another
  layer. Random variant for a vector creature picks from the fifteen vector creatures, including your chosen kind, even while
  browsing another category. Canvas, PNG, joined tiles and vector SVG share their artwork and shadow.
  At the top of **Creatures**, select **Kraken**, **Leviathan**, or **Dragon**, then click the map
  to place it. Their Coloured, Parchment, and Monochrome artwork follows the map theme in the picker,
  on the canvas, and in exports. Kraken and Leviathan use warm ink on Parchment and keep their
  original colours on Parchment (tinted). **Dragon** opens three pose thumbnails and colour swatches. Choose
  Copper, Forest Green, or Ice Blue to browse each dragon's own artwork. Choose a resting, flying, or
  breath attack pose. Copper breathes fire, Forest Green breathes acid, and Ice Blue breathes frost.
  The placed dragon shows the chosen colour in Coloured and Parchment (tinted).
  The project embeds the original stamp like an imported icon.
  **Sea creatures** in Generate's Extras adds Sea serpents and Sea snakes. The **Lanternwake Isles**
  atlas can also generate the three illustrated creatures as encounters.
  To scatter Sea serpent, Sea snake, Flying dragon, Griffin or Eagle over sea, explicitly uncheck **Only on land**.
  Selecting a creature never changes that checkbox. With it on, every creature skips Sea and Water;
  with it off, Random variant still picks any of the fifteen kinds, without habitat filtering.
- **People** are standing figures in three-quarter view for story and strategy maps, about as tall as
  the Deer and in the same ink-outlined style: a farmer in a straw hat with a pitchfork, a farmer woman
  in a headscarf and apron with a basket of grain, a farmer child with a sheaf of wheat, a helmeted
  warrior and a braided warrior woman with raised swords, shield warriors with a round or kite shield
  and a spear, a hooded bowman and bowwoman with longbows and quivers, a crowned lord in an
  ermine-trimmed cloak with a sceptre, a lady with a circlet, gown and cloak, and a wooden siege engine
  (a trebuchet on wheels). With **Place symbol** and a person chosen, Properties shows a **Skin tone**
  row of six swatches (Light, Fair, Medium, Olive, Brown, Dark; Medium by default): the chosen tone is
  used for the next people you place, by click or scatter, and remembered. With **Select symbol**,
  the same row changes the selected person's tone as one undo step. The siege engine has no skin tone.
  Faces and hands are drawn in the tone on the canvas and in every export; Parchment and Monochrome
  turn the tones into lighter and darker paper or grey steps. Random variant picks from all twelve People.
  Generate never places them, and they are not settlements, so **Export settlements** leaves them out.
- **Beastfolk** are the People's roles as upright animal-folk with paws and a tail: farmers (male,
  female and a cub), warriors, shield warriors and archers (male and female), a chieftain with a crown,
  a pelt, a bone-fang necklace and a horned staff, and a chieftess with a circlet and a gold collar. With
  **Place symbol** and a beast chosen, Properties shows a **Species** row of six heads (Wolf, Bear, Fox,
  Boar, Cat, Lizard; Wolf by default, the name shows on hover): the chosen species is used for the next
  beasts you place, by click or scatter, and remembered. With **Select symbol**, the same row changes the
  selected beast's species as one undo step. Helmets, hats and hoods sit between or behind the ears, and
  every export draws the same species; in Parchment and Monochrome the species stay apart by their heads
  and tails. Random variant picks from all eleven Beastfolk. Generate never places them, and they are
  not settlements.
- **Attribute rows**: each row in Properties shows only while its category is the open picker category
  with **Place symbol** (People, Beastfolk, Settlements, Sea, Trees), or while the item selected with
  **Select symbol** has the attribute. A choice applies to the next items you place, by click or scatter,
  and is remembered; editing a selected item is one undo step. Every export draws the same colours, and
  Parchment and Monochrome convert them by their usual rules.
- **Roof colour**: with a roofed settlement chosen in the Settlements category, a **Roof colour** row offers Mixed (default, the
  red and blue roofs), Red, Blue, Slate, Green, Brown, Ochre, Purple and Black. A colour repaints every
  roof of the settlement, classic or 3D, keeping lit and shaded roof planes apart; the Port's warehouse
  gets a roof in the chosen colour. The Camp's tents have no roof colour.
- **Sail colour**: with a ship chosen in the Sea category, a **Sail colour** row offers White (default), Cream, Red,
  Black, Blue, Green and Striped (red and white vertical stripes) for the Ship, Sailing ship, 3D ship and
  3D sailing ship; the 3D sails keep their highlights and folds. Boats inside ports keep white sails.
- **Fruit tree** and **Orchard** (three fruit trees) are round-crowned trees in the deciduous trees'
  style with small fruits in the crown. With one of them chosen in Trees, a **Fruit** row offers Apple
  (default, red), Pear (yellow-green, pear-shaped), Citrus (orange), Lemon (yellow), Cherry (dark red
  pairs) and Plum (purple). Random variant in Trees can pick them too. Generate never places them.
- **Sea waves** in Weather depicts breaking waves; **Crater** in Landmarks depicts a raised rim
  around a shaded depression. They use the existing placement size and random rotation/mirror
  controls, selection, movement, deletion and Undo/Redo, and do not change terrain or water textures.
  Both symbols and cracks survive Save/Open, detail maps and image exports. Existing projects need no
  migration; older editors may reject files containing these symbol kinds or the optional crack raster.
- **Mine** is a Landmarks picture of a dark mine entrance dug into a small rocky hillside, framed by
  two timber posts and a lintel, with an ore cart on short rails and a pick leaning by the entrance.
- **Volcano** is a Landmarks cone of dark rock with a crater, glowing lava running down one side and a
  smoke plume. **Storm cloud** (a dark thundercloud with a yellow lightning bolt and rain) and
  **Tornado** (a grey swirling funnel narrowing to a dust swirl on the ground) join Fog and Cloud in
  Weather. Generate never places these, the Woolly sheep or the Cow.
- **Illustrated settlements** add six original three-quarter-view pictures with red pitched roofs,
  cream walls, stone greys and ink outlines: **Walled town** has houses inside a curved wall and
  gate tower; **Castle town** has a hilltop keep and towers above houses; **Cathedral city** has a
  tall spire, several towers and many roofs; **Market town** has dense houses around a square and
  small tower; **Manor** has a dominant house, outbuildings and a fence; **Harbour town** has quay
  houses, a lighthouse and a moored boat. They support Single, Scatter, all four independent
  randomisation controls, Shade and Random shade, undoable shade edits, depth and Places.
  The **black and white** variants in Settlements and Fortifications use the same artwork in
  grayscale across all map themes.
  Random variant includes the full Settlements palette, even when you browse another category.
  Canvas, PNG, tiled PNG and vector SVG share their theme colours, shade and artwork.
  World Generate can use these kinds for Illustrated settlements. Same-size **Keep existing** preserves
  manual placements unchanged; replacement and resized generation do not retain them.
- **Settlement markers** are crisp geometric alternatives to pictures: Dot for a hamlet or village,
  Big dot for a town, Ringed dot for a city, Double ring for a fortress or port town, Star circle
  for a capital, and Square dot for a castle or keep. At scale 1 their overall widths are respectively
  9, 14, 17.5, 20.5, 22.5 and 10 map units, centred on the placement point. Ink follows the theme;
  only Star circle has a light backing. Ring gaps and the Double ring centre are transparent.
  Previews alone are magnified. Symbol scale scales artwork and strokes together.
  Single, Scatter, all four randomisation controls, depth, Undo/Redo, names, notes and Places work
  as for other symbols; Random variant stays within Markers. World Generate can create markers:
  Keep existing retains manual markers, while replacement removes them.
- **Mirror horizontally** flips the next symbol left to right across its vertical axis. Press **M**
  to toggle it while placing, or to flip a symbol you have selected as an undoable edit.
  The translucent cursor preview shows the chosen design, scale and orientation before placement.
- **Random size**, **Random rotation**, **Random mirror** and **Random variant** are independent
  checkboxes, all unchecked by default, for both Single and Scatter.
  Random size varies **Symbol scale** by up to 15% (limited to 0.25–4, without rounding to the control step).
  Random rotation varies the angle by up to 8 degrees. Random mirror gives each symbol a 50% chance
  of a horizontal flip. Choosing manual mirroring turns Random mirror off. Random variant picks artwork from the selected symbol's category, including
  the selected kind. Browsing another category does not change this pool.
  Only Random variant is disabled for custom icons: they have no variants. Its checked state is
  remembered when you return to built-in artwork. R2 keeps custom icons' asset and colours;
  the other three controls still work independently.
  With all four off, symbols keep the chosen artwork and scale, without rotation or mirroring.
  Tab reaches each enabled checkbox and Space toggles only that checkbox.
  In Single, one press places one symbol, even if dragged; the chosen preview and Symbol scale stay unchanged.
- **Shade**: with **Random shade** unchecked (the default), the Shade slider applies one value to
  every new symbol. Zero keeps the original colours; negative darkens and positive lightens.
  Check **Random shade** beside the four R2 checkboxes to show **Shade range** instead:
  **Darkest** defaults to -0.4 and **Lightest** to +0.4. Each Single or Scatter placement gets its
  own seeded sample; equal endpoints give a constant shade. The four R2 choices remain independent.
  Values accept fractions from -1 to +1 without rounding; blank, invalid, out-of-range or crossed
  endpoint edits keep the last valid value. Switching modes remembers both sets of values.
  These are editor preferences, not saved settings or history: they survive New, Open and Generate
  in this session but do not change existing symbols or generated decorations. Scatter captures
  them at press; Undo/Redo restores the original sampled shades without rerolling.
  Built-in fills shift up to 28% toward black or white after theme colouring, leaving ink strokes
  unchanged (stroke-only Parchment symbols shade their ink instead). Parchment changes ink wash
  tone, not hue; Monochrome stays grey. Custom icons use whole-image brightness, including any painted
  outlines, without changing transparency or the source asset; themes still do not recolour icons.
- **Edit an existing shade**: choose **Select symbol**, click a symbol or custom icon, then change
  its **Shade** slider. Release commits one undoable change to that symbol only, not a placement
  preference. Unchanged values add no history. Hidden or locked symbols cannot be edited.
  Undo/Redo deselects; reselect to see the restored value. Shade is retained in copies, detail maps,
  canvas, PNG, tiled PNG and SVG. Save stores nonzero shade per symbol, omitting neutral shade;
  old shade-free files stay unchanged. **Files with nonzero shade require an R3-capable reader**,
  even though the usual file-version rules have not changed.
- **Scatter**: choose **Scatter** in the keyboard-operable **Placement mode** select, then drag to
  paint symbols. **Scatter radius** is independent of the terrain brush: 4-256 map units, default 32.
  **Density** is a target of 1-16 symbols per 4,096 square map units, default 4. Each circle targets
  that density; crowded areas may accept fewer. Circles are sampled at press and every radius of
  travel, including gaps between pointer events; holding still does not spray more.
  Extra points along the same straight run do not change its saved symbols; the live tail may
  adjust as you extend it, while release and Redo keep its exact records.
  Size-aware minimum spacing applies against all symbols, while allowing dense artwork overlap.
  **Only on land** is checked by default: it skips Sea and Water regardless of biome or visibility.
  Uncheck **Only on land** to scatter Sea, Weather or Creatures symbols over Sea or Water; selecting that artwork does not
  change this checkbox. On a blank Sea map, paint land first or uncheck it. Symbol anchors stay
  inside the map, but artwork may cross its edges. The four randomisation checkboxes apply
  independently using the rules above.
  All unchecked keeps the chosen artwork and scale. Preferences are captured at press;
  changes during a drag apply to the next drag.
  One Undo removes a whole nonempty stroke; Redo restores exactly those symbols. The Symbols lock
  blocks Scatter and ends a stroke. Release, leave, cancellation, blur, dialogs, tool or mode changes
  and Undo/Redo also end it. At 10,000 symbols per map, new placements stop with a limit message;
  the current straight-run tail can still adjust until release or a turn.
  The circular cursor shows the radius at the current zoom and is never exported.
- **Placement preferences**: mode, radius, density, land filter and all four randomisation choices survive tool switches, New, Generate, Open, Undo and Redo in the
  same editor, but are not saved to files and do not mark the map changed. Each placed result is
  stored: Undo/Redo, moving, copying to a detail map and exports do not reroll it. There are no
  manual rotation or mirroring controls for existing symbols.
- **Browse and keyboard**: **Back to categories** returns to the list. Tab reaches categories and
  previews; Enter or Space activates buttons. Arrow keys move and select previews, wrapping at either
  end; Tab leaves the previews. Opening a category focuses Back without selecting artwork; Back restores
  focus to that category. Browsing does not edit the map or change the placement choice or scale.
  Re-entering Place symbol, New and successful Open return to categories; kind and scale are retained.
- **Automatic depth**: built-in symbols and custom icons lower on the map cover higher ones, using
  their stored centres, regardless of scale or icon size. At equal height, the rightmost symbol is in
  front; only identical centres use placement order (later placements in front). Canvas, PNG, tile
  and SVG exports use this same order. Saved project files keep the original placement order.
- **Select symbol**: click to select the depth-front symbol whose design box contains the pointer,
  including its edges. The square box and screen-only selection outline rotate with the symbol,
  rather than using a larger axis-aligned box. Drag to move the symbol.
  Markers instead use only their painted footprint, including stroke edges: empty corners, ring
  gaps and the Double ring centre let selection, erasure and hover names reach symbols behind.
  Their screen-only selection outline still shows the full design box and does not expand hits.
  Empty space clears selection. Hold **Command** or **Ctrl** and click to add or remove a symbol
  from the selection. **Scale** in Properties resizes the full selection in one Undo step.
  **Delete** or **Backspace** removes the full selection in one Undo step.
- **Erase symbol**: click to remove only that depth-front matching symbol. Undo restores its original
  saved position in the symbol array and its automatic depth.
- **S2 file compatibility**: pre-S2 editors reject files containing Mountain trio, Snowy peak, Hill,
  Conifer group, Deciduous group, Dead tree, Hamlet or Town as unknown symbol kinds. The file version
  is unchanged: ordinary projects save as v3 and detail projects as v4, and this editor opens v1–v4.
  Files without S2 kinds acquire no new fields and have no new compatibility restriction.
- **S9 file compatibility is one-way**: valid older v1-v4 files still open without migration.
  Pre-S9 readers reject files containing `deer`, `wolf`, `brown-bear`, `polar-bear`, `camel`, `beaver`,
  `flying-dragon`, `griffin`, `eagle` or `sea-serpent`, even at a recognized file version.
  Files without those IDs gain no S9-specific restriction. Save stores ordinary symbol records,
  not artwork, assets or creature-specific fields. No new fields or version rules are added:
  ordinary Save stays v3 unless detail provenance or a linear path requires v4.
- **S7 file compatibility is one-way**: valid older v1-v4 files still open without migration.
  Pre-S7 readers reject `blended-peak`, `blended-range`, `foothills` and `shaded-peak` as unknown
  kinds even when they recognize the file version. Files without these IDs gain no S7 restriction.
  Save stores kind IDs and ordinary symbol properties, not vector artwork or Mountain style.
  No new fields or version rules are added: ordinary Save stays v3; detail provenance or a linear
  path requires v4.
- **S6 file compatibility is one-way**: this editor opens valid older v1-v4 files without migration.
  Pre-S6 readers reject files containing `walled-town`, `castle-town`, `cathedral-city`, `market-town`,
  `manor` or `harbour-town`, even at a recognized file version. Files without those IDs gain no
  S6-specific restriction. No artwork, new fields or new versions are stored; ordinary Save remains
  v3 unless detail provenance or a linear path requires v4. Open and Undo/Redo never reroll artwork.
- **S5 file compatibility**: pre-S5 readers reject files containing `dot`, `big-dot`, `ringed-dot`,
  `double-ring`, `star-circle` or `square-dot` as unknown kinds. Files without those IDs gain no
  S5-specific compatibility restriction. Valid older v1-v4 files still open without migration;
  no new symbol fields or file version are introduced. Ordinary Save stays v3; detail provenance
  or a linear path requires v4. Canvas, PNG, tiled PNG and vector SVG use the same marker artwork.
- **S4 file compatibility**: this editor opens valid older v1-v4 files without migration. A file
  containing Jungle tree, Palm tree, Bush, Desert bush, Oasis, Fog or Cloud needs an S4-capable reader:
  older readers reject those unknown symbol kinds. No new symbol fields are saved. Ordinary Save
  remains v3; detail provenance or any linear path selects v4.
- **S3 file compatibility**: pre-S3 editors reject files containing Sailing ship, Big fish or Whirlpool
  as unknown symbol kinds. These are ordinary built-ins with the same theme colours, automatic depth,
  randomisation and canvas/PNG/tile/SVG rendering as Ship. S3 adds no fields or file version and
  changes no Save-version rules. Files without S3 kinds have no new compatibility restriction.
- **R1 file compatibility**: this editor opens old v1–v4 files unchanged. Optional rotation and
  mirror values are stored with each symbol and displayed alike on canvas and in PNG, tiles and SVG.
  Open accepts finite rotation angles from -180 to 180 degrees and boolean mirror values;
  invalid values leave the active map untouched. Ordinary files still save as v3 and detail files
  as v4. Pre-R1 editors reject records containing either new key (even 0 or false).
  Placements with Random rotation, Random mirror and Mirror horizontally unchecked add neither field;
  preferences and placement seed are never saved. These controls do not change the file format.
- **Your own icons**: **Custom** appears last only when this project has imported icons, in import
  order. **Import icons…** is available in every category and on the category list. Accepted PNG or SVG
  files are saved inside the project; a successful import opens Custom and selects the first added icon
  if Place symbol is still active. Cancelling or rejecting every file leaves your view and choice unchanged.
  **Remove icon** removes the active unused icon, unless the map or Undo/Redo still refers to it.
  An active Scatter stroke also protects its captured icon, even before a symbol is accepted.
  Removal restores the remembered built-in choice, leaving remaining Custom previews unselected; removing
  the last icon returns to categories. New/Open clear the custom choice and show only the new project's icons.

### Resources

- **Resources** mark natural resources for strategy and RPG maps: **Wood**, **Stone**, **Iron**,
  **Gold**, **Coal**, **Diamond**, **Wheat**, **Rice**, **Fish**, **Salt**, **Grapes**, **Horses**,
  **Pigs**, **Cattle** and **Sheep**.
  Each is a small round badge (about 26 map units at size 1): a light token with an ink ring and a
  pictogram inside (a log pile, stone blocks, an anvil, gold bars, coal lumps, a cut diamond, a wheat
  sheaf, a rice bowl, a fish, salt crystals, a grape bunch, a horse head, a pink pig, a black-and-white
  cow and a woolly sheep). Coloured uses resource
  colours; Parchment, Parchment (tinted) and Monochrome draw them in their ink and paper like the
  other symbols.
- Choose the **Resource** tool in the **Resources** group of the Tools strip. The Properties panel shows
  the **Resources** picker (fifteen swatches with their names; arrow keys move the choice) and **Size**
  (0.25–4). Click the map to place the chosen resource; each placement is one undo step. Nothing is
  placed while the Resources layer is hidden or locked; the status line says so.
- Resources live on their own **Resources** layer, directly above Symbols in a new map. Hide, lock or
  move it in the Layers list without touching the symbols, and the other way round. **Select symbol**
  and **Erase symbol** work on resources too (move, delete, place notes, Undo), unless the Resources
  layer is hidden or locked; where a resource covers a symbol, the layer drawn in front is picked.
- Resources are not in the Symbols palette, Scatter or the settlement export. The map legend can list
  them under the **Resources** group of **New entry symbol**. Every export (PNG, JPEG, tiles, SVG) and
  detail maps draw them exactly like the canvas. **Generate** can place them for you (Extras →
  **Resources**).
- Files: resources are saved as ordinary symbols, so maps without resources save exactly as before.
  An older layer order without Resources opens with Resources directly above Symbols. Older versions of
  the editor reject files with resources or with the Resources layer hidden, locked or moved.

### Crests

- **Crests** mark realms, houses and cities with heraldic coats of arms. Ten built-in crests are heater
  shields (about 40 × 48 map units at size 1) with a field, an optional division and a charge: **Lion**
  (gold lion on red), **Eagle** (black eagle on gold), **Dragon** (red dragon on white), **Tower**
  (silver tower on blue), **Crown** (gold crown on purple), **Swords** (crossed swords on black),
  **Stag** (stag's head on green), **Rose** (red rose on white and green), **Wolf** (grey wolf's head
  on blue and white) and **Anchor** (gold anchor on blue over waves). Parchment draws them in sepia
  tones and Monochrome in greys, keeping the divisions and charges readable.
- Choose the **Crest** tool in the **Resources** group of the Tools strip. The Properties panel shows the
  **Crests** picker (the ten crests and every image imported into the map; arrow keys move the choice),
  **Import crest…**, **Size** (0.25–4) and **Opacity** (10–100% in 5% steps, default 100%). Click the map to
  place the chosen crest at that size and opacity; each placement is one undo step. Nothing is placed
  while the Crests layer is hidden or locked; the status line says so.
- **Import crest…** imports a PNG or SVG image exactly like **Import icons…** (same file types, size
  limits and messages) and makes it the chosen crest; it is stored with the map's icons, so it is listed
  in the picker for reuse (and in the Symbols palette's Custom section). Imported crests keep their own
  colours in every theme.
- **Opacity**: select a crest with **Select symbol** to change its **Opacity** in the Properties panel;
  each change is one undo step. Translucent crests look the same on the canvas and in every export.
- Crests live on their own **Crests** layer, directly above Resources in a new map: hide, lock or move it in
  the Layers list. **Select symbol** and **Erase symbol** work on crests too (move, delete, place notes,
  Undo), unless the Crests layer is hidden or locked; where items of several layers overlap, the layer
  drawn in front is picked.
- Crests are not in the Symbols palette, Scatter or the settlement export. The map legend can list the
  built-in crests under the **Crests** group of **New entry symbol**. Every export (PNG, JPEG, tiles,
  SVG) and detail maps draw them, with their opacity, exactly like the canvas. **Generate** can place
  them for you (Extras → **Crests**).
- Files: crests are saved as ordinary symbols (an imported crest is marked `"crest": true`, an opacity
  below 100% is stored as `"opacity"`), so maps without crests save exactly as before. An older layer
  order without Crests opens with Crests directly above Resources. Open rejects an opacity outside
  0.1–1 or off the 5% steps, an opacity on anything but a crest, and `crest` on anything but an imported
  image. Older versions of the editor reject files with crests or with the Crests layer hidden, locked
  or moved.

### Rivers, roads, sea routes and cliffs

- **Draw path**: choose River, Road, Sea route or Cliff and a width (1–32), click points, then finish with a
  double-click or Enter (Escape cancels). Roads default to Solid; sea routes default to Dashed.
- In **Draw path** and **Select path** Properties, **Line style** offers **Solid**, **Dashed**,
  **Dotted**, **Slashes** (standalone diagonal marks) and **Double** (parallel lines) for roads and
  sea routes. **Path width** controls thickness or the overall cross-path span; pattern spacing
  scales with it. Rivers keep their tapered band and offer width and colour, not Line style.
- **Colour** defaults to **Theme colour**, following theme changes. Choose **Custom** to reveal
  a colour picker; only committing a colour changes the path. Choose **Theme colour** again, or
  pick the exact theme RGB, to restore inheritance. Monochrome displays custom RGB in grey without
  changing the stored colour. Custom river colour changes the water only, not the ink banks.
  Selecting a path loads its settings without an edit; committed changes are individually undoable.
  Locked Paths cannot be edited, and Erase path controls are unchanged.
- Click drafts use the preferences current at finish. Freehand previews and completed strokes
  retain the kind, width, colour and style captured at press; mid-stroke changes affect the next stroke.
  Canvas, PNG, tiled PNG and vector SVG use the same styles, with patterns aligned across tile seams.
  Save writes only non-default style and colour overrides. If a custom RGB matches the current
  theme on Save, it is omitted without changing the live map; reopening then inherits the theme.
  Legacy version 1-4 maps need no migration. Version selection stays unchanged, but files containing
  W3 override keys require a W3-capable reader.
- **Continue a river**: with River chosen, start a new stroke or click draft on the end of an
  existing river (within 12 screen pixels or half its full width, whichever is larger) and the new
  points join that river instead of starting a thin new one, so the taper runs over the whole river
  and pausing (for example to pan) leaves no narrowing. Starting at the mouth extends it downstream;
  starting at the source extends it upstream and the stroke's end becomes the new source. The
  continued river keeps its own width, colour and shape; the preview shows the combined river.
  Finishing is one undo step and Escape leaves the river unchanged. The nearest end wins (the
  topmost river on a tie). A long stroke is thinned to fit the river's 500-point limit. A new,
  separate path is drawn as before when you start mid-river or away from a river end, draw a road
  or sea route (or switch to one before finishing), the Paths layer is hidden (locked Paths
  allow no drawing at all), or the river is already at 500 points.
- Draw rivers **from source to mouth**: the first point starts at 12.5% of Path width and the last
  reaches the full width, including the thin theme-ink banks. Widening follows travelled distance,
  not point spacing, with eased growth concentrated in the upper course. The continuous interior
  uses the theme's water-blue colour (grey in Monochrome). The mouth is flat, perpendicular to the
  final direction, with no ink crossbar or round end cap on Land. For widths **2 and above**,
  rivers ending in **Sea** or lake **Water** form an estuary at their final Land-to-water crossing.
  The banks flare into the shore and the water opens the coast ink only between them. The river
  blends into the receiving terrain's base theme colour within one Path width of that crossing,
  capped by the available wet length, with only local overlap to cover the coast stroke.
  Earlier crossings remain unchanged; Sea/Water transitions do not move the mouth. Wholly wet
  rivers and width-1 rivers keep the two-width endpoint fade and fading banks. Custom river
  colours blend too. Land endings keep their flat end unchanged. Canvas, PNG, stitched PNG tiles
  and vector SVG share this appearance; tile joins do not restart the fade. No new setting,
  saved field or file migration is needed, and terrain edits update existing mouths automatically.
- **Confluences**: touching or overlapping river water merges visually, without an ink bank across
  another river's water. Exposed banks still outline the combined footprint. This does not join
  saved paths or bridge gaps where only their banks touch. Each river keeps its colour and mouth
  fade; later river water wins where water overlaps. Canvas, PNG, stitched tiles and vector SVG
  use the same order: all drawable river banks paint immediately before the first drawable river's
  water, then water and roads/sea routes paint in saved order. A road or route before that river
  stays below the banks; one between rivers covers the banks and earlier water but stays below
  later water; one after the rivers stays above them. Non-river paths keep their relative order.
- **Select path**: drag control points to reshape a path; **Erase path** removes one. Both hit the
  river's original saved band plus 6 screen pixels at any zoom, rather than its nominal mouth width.
  The saved offshore tail remains selectable and erasable even beyond the visible estuary fade.
  A selected river's highlight follows its outer perimeter; handles remain at the saved points.
  At an overlap, the later saved path wins selection or erasure, but an already selected path's
  handles take priority. Moving or erasing one river leaves the others unchanged and redraws their
  exposed banks. Hiding Paths hides both bank and water passes and blocks editing; locking visible
  Paths blocks editing without hiding either pass. The item-layer position stays unchanged.
  Roads and sea routes keep their existing hit areas and centreline highlights. Selection, erasure
  and highlights follow the original path geometry even when consecutive saved control points coincide;
  all saved handles stay in place, and later revisits to the same point remain part of the path.
- **Cliffs**: choose **Cliff** as the Path kind to draw an escarpment, inland (canyon rims, ridges)
  or along a coastline (draw along the coast with the drop facing the sea; nothing snaps to the coast).
  A cliff draws as a jagged ink top edge with short crag strokes running into a brownish shaded
  drop face. **Path width** is the depth of the face; new cliffs start at **14** (switching kind
  while the width is still the previous kind's default switches it too). Instead of Line style,
  cliffs offer **Drop side**: **Right** (default) puts the face on the right of the direction you
  drew in, **Left** on the left; flipping a selected cliff is one undo step. A custom **Colour**
  recolours the face; the edge and crags stay in theme ink. The jagged look is repeatable: the
  same cliff always draws the same way on the canvas and in every export. Cliffs select, drag,
  erase, hide and lock with the Paths layer like other paths and never continue a river.
- **Drawing** in Draw path Properties defaults to **Click points**. Choose **Freehand** to press and
  drag a River, Road, Sea route or Cliff, then release to add one editable path and one Undo step.
  The stroke captures the kind and width at press. Move more than 4 screen pixels; smaller gestures
  do nothing at any zoom. Traces are simplified to at most 500 points; a map holds at most 2,000 paths.
- In Freehand, **Wobble** offers **Off** (default), **Low** and **High**. Low and High add a small,
  repeatable sideways variation on release; the provisional trace does not show Wobble.
  These editor preferences survive tool changes, New, Generate and Open, without editing the map.
  They never affect Click points.
- A visible Paths layer shows the provisional stroke, but Save and exports omit it. Escape,
  leaving the canvas, losing focus or the pressed button, pointer cancellation, changing tool or
  Drawing mode, opening a dialog, locking Paths, Undo/Redo or replacing the map cancels it.
  Enter and double-click finish only click drafts. Hidden Paths can still be drawn; locked Paths cannot.
- Committed freehand paths use the usual selection handles, eraser, Undo/Redo and shared canvas,
  PNG, tile and SVG rendering. Click drafts, freehand previews and committed rivers share the same
  band geometry. Previews may show their own banks above committed water; on commitment the river
  joins the shared bank and water passes. Exports omit previews, highlights and handles. Tiled exports do not restart the
  taper at tile boundaries. Independently saved detail-map fragments taper over their own
  first-to-last length. Existing smooth and linear river files reopen with the new look without
  migration: saved points, order, width and drawing mode stay unchanged, with no new file fields.
  Ordinary maps containing linear
  freehand paths save as version 4 and require a W1-capable reader; maps without linear paths retain
  their existing save format.

### Labels

- **Add label**: click the map and type. Set the size, font, bold, italic, colour
  swatches, Background and letter spacing.
- **Curve** bends a label along an arc (for example along a bay).
- **Select label** moves and edits a label; **Erase label** removes one.

**Background** offers None, Halo (the initial choice), Ribbon, Scroll and Plaque. Halo keeps the
existing text outline. Straight labels can instead use an original vector parchment ribbon with
folded, forked tails, a scroll with rolled ends, or a rounded double-bordered plaque. Banners replace
the halo, fit measured text (including fantasy fonts), and use theme parchment and ink, or greys in
Monochrome. Theme changes do not recolour the text.

Curved labels offer only None and Halo; banner choices stay visible but disabled with an explanation.
Applying a nonzero Curve to a banner removes it and uses the label's retained halo setting. Returning
Curve to zero does not restore the banner; one Undo restores both the previous curve and background
on an edited label. In Add label mode these choices affect only subsequent placements.

Clicking a banner end also selects or erases its label; the selection outline includes the ends.
Canvas, PNG/JPEG, tiled PNG and SVG use the same banner art; SVG backgrounds remain vector and
exports omit editor outlines and hidden labels. Save/Open preserves each label's choice without
migrating old projects. Files with a background override require a K1-capable editor: older readers
reject that new field. Labels without the field retain their original halo appearance.

**Font** keeps Serif and Sans-serif first and adds Uncial Antiqua, MedievalSharp, IM FELL DW Pica,
Cinzel Decorative, Pirata One and Almendra. Use the keyboard to select a readable family name;
typeface previews inside native options depend on the browser and operating system. A choice edits
the selected unlocked label, or becomes the font for the next label. Undo and Redo restore edits.

These six SIL OFL fonts ship with the app: no font installation or external provider is needed.
The browser loads them from your local app server; packaged Electron can load them offline. Keep the
local server running for browser use: this does not add offline page caching. The canvas redraws when
a font becomes ready, including curved text and halos. A visible font-loading failure is reported;
PNG, JPEG and tiles wait for required fonts instead of exporting fallback lettering.

Cinzel Decorative and Almendra use real bold faces, and Almendra uses real italic. Missing styles
are synthesized. Bold+italic uses Almendra italic with synthetic bold, Cinzel Decorative bold with
synthetic italic, and regular with both synthesized for the other families.

SVG includes only the bundled faces its visible labels use, once each, as embedded font data. It
needs no font network requests when opened separately, but requires a viewer that supports embedded
SVG fonts; some viewers ignore them. Font declarations and bytes count toward the existing 16 MiB
SVG limit. This trusted font-only CSS does not permit project-supplied fonts or external references.

Existing supported projects need no migration and keep their original fonts. Saving a fantasy font
preserves its ID and bold/italic settings, but an older editor can reject that new ID.

### Regions and kingdoms

- **Draw region**: click control points around an area; press Enter or click the first point to close it.
- **Select region**: click inside or on the border to select, drag the handles to reshape, Delete to remove.
- Each region has a **Kind** (Kingdom, Province or Region), a **Colour** and a **Border style**. Regions
  are drawn as a light tint with a border, on their own **Regions** layer.

Set styles in Properties with **Draw region**, even before placing points, or select an existing
region with **Select region**. New drawing preferences start at Region, Violet, Solid, survive tool
switches independently of selection, and reset on New/Open. Preferences do not mark the map unsaved;
finishing a draft adds one undoable region. Each selected style edit is one Undo step; reselect
after Undo/Redo to see the restored controls. Kind is selection-only and resets the border to its
legacy default (Solid for Region, Dashed for Kingdom/Province), keeping other styles.

**Border style** offers Solid, Dashed, Dotted, Dash-dot and None. **Border colour** defaults to
Theme default (a fully opaque blend of 65% theme ink and 35% palette colour), or choose Custom.
**Border width** defaults to 2 map units and accepts 1–32, including fractions.
**Fill colour** defaults to Palette colour, or choose Custom. The palette stays available because
it also determines the default border. The two custom colours are independent; switch either mode
back to restore only its default. Revealing a colour picker alone does not edit the map.
**Fill opacity** defaults to 20% and accepts 0–100%, including fractions. Zero paints only the border;
None paints only the fill; together they paint nothing, but the region is still selectable and
still contains Places. Invalid numeric changes keep the previous value.

Canvas, PNG, tiles and vector SVG use the same style, including ring holes and map-edge clipping.
Monochrome displays custom colours as greyscale without changing their saved RGB; switching back
restores colour. Save includes only non-default style overrides and excludes unfinished drafts and
handles. Old projects still open without migration, and unedited legacy regions save unchanged.
Files using new styles require an RG1-capable editor despite keeping the existing file version.
Invalid style fields on Open leave your current map and Undo history intact.

## Describing the world

- **Map details…** edits the map **Title** and a multi-line **Description**. For a generated map it
  also shows the read-only line "Generated with seed S (generator vN)".
- **Place notes**: when a symbol, label or region is selected, the Properties panel shows its **Name** and
  **Description**. Notes are saved with the project but never drawn on the map or in exports.
- **Places…** opens a panel listing every named place (symbols, labels and regions), sorted by name, with
  search (name and description), a kind filter and the region each place lies in. Choosing a row centres the
  map on the place and selects it.
- With a select tool, hovering a named item shows its name in a tooltip.

## Look and layout

- **Theme**: **Coloured**, **Parchment**, **Parchment (tinted)** or
  **Monochrome**. Parchment automatically draws all placed built-in symbols in sepia ink and paper
  tones. Trees and mountains have directional shadow hatching; blended mountains retain fading
  bases, and Fog stays translucent and outline-free. Existing and generated placements update
  immediately when switching themes, in the editor and PNG, tiled PNG and vector SVG exports.
  Coloured and Monochrome artwork is unchanged. Imported Custom icons keep their colours and
  brightness shading; palette previews stay unchanged, including theme-aware Marker previews.
  Older Parchment projects acquire the ink appearance when opened, without changing their saved
  symbol records or file version. No migration or per-symbol style setting is needed.
  **Parchment (tinted)** keeps the same tan paper ground, blue-grey sea and paper effects as Parchment,
  but adds dim olive/green trees, khaki bushes, blue sea accents and natural creature colours.
  Mountains stay sepia-hatched, while cities, castles, towers and markers use near-black ink on
  light paper. Shade works as in Parchment; Custom icons remain unchanged. Inherited rivers use
  muted blue-teal, region presets and Red/Blue/Green text use muted colours, and banners keep
  Parchment artwork. Explicit path colours and independent custom region fill/border colours
  remain exact, even if they match a preset or current inherited colour; reset them with their
  existing Theme colour, Palette colour or Theme default controls. Switching enables no options.
  Save records `parchment-tinted` without changing the file version; Open restores the theme and
  explicit colours. Older projects open unchanged, but older editors that do not recognize this
  theme reject files saved with it. Saving under a legacy theme keeps its original colour normalization.
- **Textures**: in both Parchment choices and Monochrome, the Properties panel's **Textures** section imports your own
  PNG textures for Land and for Sea and water.
- **Border frame** adds a paper margin. Open **Frame design…** to set the outline, decoration,
  and colours. Choose **Rounded**, **Chamfered**, **Scalloped**, or **Ogee** and adjust **Corner depth**
  to shape the frame and its outer silhouette. Combine any outline with a decoration such as
  **Floral scrollwork**. The settings are saved with the map. Shaped corners are transparent in
  PNG and SVG exports and white in JPEG.
- **Compass rose** adds a compass in the bottom-right corner. Choose **Classic**, **Nautical**,
  **Star**, or **North arrow** next to the checkbox.
  Select **Move compass**, then drag the rose to a new spot. You can also use the arrow keys while the
  Move compass button has focus. The style and position are saved with the map and used in exports.
- **Map scale**: in **Map details…**, *Map width represents* takes a distance (0.001 to 1 000 000) and a
  unit (1 to 16 characters, for example `mi`, `km` or `leagues`): the whole width of the map spans that
  distance. The fields commit on Enter or when you leave them; clear the distance to remove the scale. A
  value that is not a positive number is refused and the field returns to the saved value.
- **Scale bar** (menu bar, available once the map has a scale) draws a bar in the bottom-left corner,
  inside the border frame, with a round length (1, 2 or 5 × a power of ten) of about 15–30 % of the map
  width and its label, for example `100 km`, in the theme ink.
- **Grid** (menu bar): **None**, **Square** or **Hex**, with a size field (16–1024 map units, the
  distance between neighbouring cell centres; other values are clamped). Hexes are flat-topped and the
  grid starts at the map's top-left corner. The grid is drawn over all items, under the legend and frame
  lines, as thin ink lines at 35 % opacity; hiding a layer never hides it.
- The scale, scale bar and grid are saved with the map, appear in every export (PNG/JPEG, tiles and
  SVG), and mark the map as changed, but are not undo steps.
- **Measure** (View tools): press and drag on the map to draw a dashed line; its length shows at the end
  of the line and in the status bar, in the scale's unit (for example `125 km`) or in `px` without a
  scale. The last measurement stays until the next press, **Escape** or a tool switch. Measuring never
  changes the map.
- **Soft coast**, in the **Coast** section of the Properties panel while the **Land**, **Water** or **Sea**
  brush is active, adds a slightly ragged ink edge, a short fading inland
  shadow and a lighter shallow-water glow in every theme. It styles all Land shores, including lakes
  and painted Water, but not Sea–Water or biome boundaries. In Parchment and Monochrome it replaces
  the usual inland shadow, while keeping ripples, grain and imported textures.
  Hide Land to hide the outline and shadow; hide Water to hide the glow.
  The canvas, PNG, joined tiles and SVG use the same effect, with no tile seam or re-randomization
  when panning, zooming or reopening.
  It is **off by default**, saved per map and inherited by detail maps. New and resized Generate
  start off; same-size Generate and theme changes keep it. Open uses the file's value.
  While it is on, two sliders adjust it from 25 % to 300 % in 5 % steps (default 100 %):
  **Strength** scales how dark the shadow and how light the glow are, and **Width** scales how far they
  reach from the coastline. The % value updates while you drag; the map redraws when you release the
  slider. Turning Soft coast off and on again in the same session restores your strength and width;
  New and Open use the file's values (or 100 %). Maps at 100 %/100 % save exactly as before.
  Toggling or changing a slider marks the map unsaved but does not add an Undo step or clear Redo.
  Old files need no migration and look unchanged. Disabled saves omit the setting; enabled saves
  may be rejected by an older editor. Open rejects a non-boolean Soft coast value and invalid soft
  coast strength/width settings without replacing your map.
  Strictly above **262,144 coastal cells**, the existing D3b raster-only fallback suppresses Soft coast
  and paper coastline effects in every output, but keeps the saved checkbox state. Maps at the cap
  and larger grids with sparse shores remain eligible.
- **Coast colours**, also in the **Coast** section: **Coastline** sets the colour of the coastline edge
  and is always shown; **Land glow** and **Water glow** set the colours of the soft coast's inland
  shadow and shallow-water glow and appear under the sliders while Soft coast is on. Each colour box
  shows the colour in use: the theme's (ink for the edge and land glow, a lightened Water colour for
  the water glow) until you pick your own. A picked colour is used exactly as chosen in every theme;
  Strength still sets the glow's transparency. **Reset** (enabled only while a colour is picked)
  returns to the theme colour. Colours are saved per map, inherited by detail maps and used by every
  export. Picking or resetting marks the map unsaved but is not an Undo step. Turning Soft coast off
  removes the glow colours from the map but remembers them for the session; the Coastline colour is
  independent of Soft coast. Maps without picked colours save and draw exactly as before. Open
  rejects colours that are not six-digit `#rrggbb` values.
- **Layers**: hide or show any layer (eye button), lock a layer against edits (padlock), and reorder Labels,
  Crests, Resources, Symbols, Paths and Regions to change what is drawn on top. Hidden layers are left out of exports.

**Biome textures** sits in the Properties panel while a biome brush is active, in the **Biome
settings** group above a separator and the **Biome look** of that biome. It is one map-wide switch
and replaces flat land colours with built-in procedural
treatments: grass speckle, dune ripples and grains, cracked stone flecks, dark forest canopy, soft snow,
swamp patches and reeds, hill contours, and faint paper grain for plain land (None). Colours follow
the theme; Monochrome stays grey. No image download is needed. Patterns stay anchored to the map
when panning, zooming and reopening, and match PNG, joined tiles and self-contained SVG.

The setting is **off by default**, saved per map and inherited by detail maps. New and resized
Generate start off; same-size Generate keeps it. Toggling marks the map unsaved without adding an
Undo step or clearing Redo. Old files open unchanged; Open rejects a non-boolean setting without
replacing your map. Older pre-T1 editors can reject enabled saves: turn it off before Save to omit
the new field, while still observing other file compatibility limits.

**Smooth biome transitions** in the same **Biome settings** group fades neighbouring land biomes
into each other at their shared edges. It works with flat colours and biome textures, is off by
default, and is saved with the map. The transition also appears in PNG and SVG exports.

Textures cover only visible Land, not Sea or inland Water. Imported land textures take priority
where Parchment or Monochrome actually draws them, keeping their existing colour base and opacity,
unless you explicitly change that biome's built-in choice as described below.
Where imported land cannot draw (for example a coastless map), built-ins still apply; Coloured
continues to ignore imported textures. Paper grain and coast effects follow the biome fill, then
coast ink, item layers and frame. Above the coastal-cell cap, built-ins stay visible on stepped
raster land, but coastline and paper effects remain omitted. Turning the setting off restores the
previous flat rendering. Texture failures are reported rather than silently exported as flat colour.
While painting on large grids, changed cells may temporarily show their current flat colour instead
of a texture. Nearby unedited textures remain visible; release restores the settled coverage.

### Choosing a biome look

Select a Biome brush to show its **Biome look** swatches in Properties. Choose **Built-in 1**, **Built-in 2**
or **Built-in 3** for three distinct procedural treatments, or **Manual colour** (the brush icon) and
commit a colour with the picker. Built-in 1 is the original texture and remains the default.
Land, Water, Sea and other tools do not show biome looks or Randomise texture. Terrain brushes
retain their ordinary controls: new Land gets Grass/Plains, and painting existing Land keeps its biome.
Manual colour updates every area of that biome, including areas painted later, and works even with
Biome textures off. Each biome keeps its own choice.

With a Built-in or PNG look selected, **Texture colour** changes the biome's main colour while
keeping the texture detail. **Reset** restores the original texture colours. With Biome textures
off, the chosen colour is shown as a flat fill. The colour saves with the map and applies to exports.

Use **+** to import a PNG up to 256 KiB and 1–1024 pixels wide and high. The PNG repeats from the
map origin at its natural size, keeping transparency. Turn on **Biome textures** to see it; turning
the toggle off keeps the image but shows the theme's flat colour. Only one PNG is stored per biome.
Switching away retains its swatch, importing again replaces it, and **Remove imported PNG** deletes
it. Removing the active PNG returns to the remembered built-in variant; removing an inactive one keeps your current choice.
Tab to a swatch and use arrow keys to change the selection; the check marks the selected look.

While a Built-in look is selected, the **Shade** slider below the swatches makes that biome
**Darker** (down to −50 %) or **Lighter** (up to +50 %) in 5 % steps. Shade keeps the biome's hue
and changes only how light it is: grass stays green and rocks grey, but snow at −50 % becomes a
grey-white. It changes the flat colour (Biome textures off), the built-in texture (any variant,
randomised too), the coastline fringe and the biome borders, on the canvas, in every export and in
detail maps; in Monochrome it shades the theme's grey. An imported global Land texture covers
built-in biomes, shaded or not, unless that biome's **override land texture** is set. The value
shows while you drag and is committed when you release; **Reset** returns to 0 %. Each change is
one Undo step. Manual colour and imported PNG looks ignore the shade but keep it, so switching back
to Built-in restores it; switching a shaded biome to Manual colour starts from the shaded colour.
The palette swatches keep the catalog colour.

Enable **Randomise texture** to reduce visible short repeats in a built-in texture or imported PNG.
It is off by default and unavailable for Manual colour. The variation stays anchored to map
coordinates across pan, zoom, Save/Open and exports, and PNG transparency is retained. Whole copies
keep their original orientation and native pixel spacing, with blending at narrow internal and outer
repeat joins: details are not stretched or downsampled. Short axes keep row phases continuous where
there is too little room for two joins. The result still repeats over a longer distance.
Each biome remembers its built-in variant and checkbox through mode switches, PNG replacement or
removal, and the map-wide toggle. You can set these preferences with Biome textures off; turn it on
to see them. Each effective variant or checkbox edit is one Undo step.
Changing a built-in variant, switching to built-in, or changing its randomisation checkbox explicitly
chooses that biome's procedural look over a visible global Land texture. This updates existing areas
without repainting and applies to later paint, while unedited biomes keep the global Land texture.
You can make the choice with textures off; enabling textures applies it, and disabling them restores
the off-state appearance without forgetting it. Returning to Built-in 1 with randomisation off still
keeps your explicit choice. Clicking an already checked swatch does nothing. Undoing the first
explicit edit restores global Land precedence; Redo reapplies it. Randomising a PNG or removing it
does not itself create built-in precedence; an earlier explicit choice survives those actions.

Every committed look change, colour, import and removal supports Undo and Redo. New and successful
Generate start with default looks; Undo restores choices cleared by same-size Generate.
Explicit colours and enabled biome PNGs take priority over an A2 Land texture in paper themes.
Monochrome displays them in grey but keeps the original colours and PNG bytes for other themes.
Canvas, PNG, tiles and SVG use the same appearance. Failed imports leave your map unchanged.

Save retains inactive PNGs and explicit built-in choices too, even with Biome textures off.
Files containing biome choices or retained biome PNGs can require a T2-aware editor; non-default T3
preferences require a T3-aware reader. Explicit precedence is saved independently for each biome
and requires a TX1-capable reader. Built-in 1 is not a reset or downgrade control.
Existing files open without migration or visual changes, including legacy non-default preferences
and saved Land+None cells and preferences. File versions are unchanged. Invalid precedence fields
are rejected on Open without replacing your current map.

### Water textures

Open sea and lakes can have a subtle procedural texture instead of flat colour. With the **Sea**
brush active, the Properties panel shows **Sea texture**; with the **Water** brush, **Lake texture**.
Each offers swatches previewing the texture in the current theme: **None** (flat colour), **Waves**
(rows of small wave crests), **Ripples** (fine wavy lines), **Currents** (long diagonal swirls) and
**Stipple** (irregular dots). The sea and the lakes are set independently; the swatches are radio
buttons you can reach with Tab and pick with the arrow keys or Space.
The textures use the theme's Sea and Water colours at low contrast, follow the smoothed coastline and
appear the same in the editor, PNG/JPEG, tiles and SVG. An imported sea texture (drawn in Parchment,
Parchment (tinted) and Monochrome) takes their place, and hiding the Water layer hides them. The choice is saved with the
map; changing it marks the map unsaved but is not an Undo step.

Under the swatches, **Randomise texture** makes that area's texture look non-repeating: instead of
one small tile repeated across the map, the marks are scattered with varied size, spacing and
strength, with calmer and busier patches, so no grid shows across large stretches of water. It is
greyed out while the area has no texture (None). The randomised pattern is fixed for the map's size,
so it looks the same every time you open the map and in every export (PNG/JPEG, tiles, SVG); on maps
larger than 2048 it repeats only every 2048 map units. Switching it on or off can be undone with
Undo and is saved with the map.

Above the swatches, **Sea colour** (Sea brush) and **Lake colour** (Water brush) let you make the
water lighter, darker or a different hue. The colour box shows the colour in use, the theme's until
you pick your own; a picked colour is used exactly as chosen in every theme, for the water itself,
its edge along the coast, the water textures and where rivers flow into it. The Lake colour also sets
the soft coast's shallow-water glow (unless you picked a Water glow colour); the Sea colour does not. **Reset** (enabled only while a colour is picked)
returns to the theme colour. The colours are saved with the map, inherited by detail maps and used by
every export; picking or resetting marks the map unsaved but is not an Undo step. The paint swatches
in the tool palette keep their usual colours, and maps without picked colours save and draw exactly
as before.

## Undo and redo

- **Undo** and **Redo** (Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z or Ctrl+Y) cover every edit: strokes, symbols,
  paths, labels, regions, notes, generation, legend edits, biome looks and water texture Randomise, up to 100 steps.
  Layer visibility, locks and ordering are not undoable.

## Navigation

- **Pan**: the Pan tool, middle-mouse drag, or hold Space and drag with any tool.
- **Zoom**: Ctrl-wheel (around the cursor) or Zoom in / Zoom out; **Reset view** fits the map.
- **Touchpad navigation**, beside the zoom percentage, defaults to **On**: non-Ctrl mouse-wheel input
  and two-finger horizontal, vertical or diagonal swipes pan in any tool, without painting.
  Ctrl-wheel, including macOS pinch input, zooms around the cursor. Select **Off** for ordinary
  wheel zoom; a saved **Off** choice is restored after reload.
- **Zoom speed**, beside the percentage, offers **0.25x**, **0.5x**, **1x** (default), **1.5x** and **2x**.
  Lower values make wheel and pinch zoom gentler. At 1x each upward step multiplies zoom by 1.25;
  other speeds use 1.25 raised to that speed, and downward steps use the reciprocal. Zoom stays
  between 5% and 1600%. Speed does not change panning or the Zoom in / Zoom out buttons.
- The status bar shows the map coordinates under the pointer.

Both choices are saved locally for the same browser origin/profile or Electron profile. They survive
reloads/relaunches and New, Open and Generate, but are not stored in map files or shared between
profiles. Missing or invalid saved values use their own defaults. If local storage cannot be read or
written, a dismissible warning appears; valid changes still work for the current session. Selecting
either option does not move the view, edit the map, change Undo/Redo, or affect exports. Canvas wheel
navigation pauses while an editor modal is open. The top bar can wrap to keep controls reachable
at smaller desktop widths.

Browsers and Electron cannot distinguish a native three-finger touchpad gesture: macOS may consume
it or deliver an ordinary primary-button drag. The macOS accessibility **Three Finger Drag** setting
produces such a drag, which, without Space, pans only in **Pan** mode; in another tool it retains that
tool's normal drag behavior. Use Touchpad navigation for detectable two-finger wheel panning instead.

## Saving and sharing

- **Save** writes a JSON project file with everything: terrain, biomes, items, notes, regions, imported
  icons and textures, theme and layer settings. **Open** loads a project file; files from all earlier
  versions of the editor still open.
- **Export PNG** saves the map as an image at 1 pixel per map unit.
- **Export…** offers **PNG** or **JPEG** (with quality), a **Scale** of 1x, 2x or 4x, **Tiles** (2048 or
  4096 px tiles in a ZIP, up to 8x, for very large prints) and **SVG** (vector paths, labels and symbols over
  the raster).
- **Export settlements** downloads `<map name>-settlements.json`: a data file for games and tools that
  lists every settlement, fortification and marker symbol (imported icons are left out) with plain facts
  about its surroundings. It never decides what can be built; your game applies its own rules. Each entry
  has its kind (3D settlements also a `sizeClass`: hamlet, village, town, city, castle or port), a name (from its place notes, else the nearest label within 96 map units × the symbol's scale),
  position, the terrain and biome under it, whether Sea (`coastal`) or Water (`nearWater`) is within 24 map units,
  the other symbols within 128 map units counted by kind, the share of land within 128 map units per biome, and how many
  roads pass within 24 map units. Ids (`s<index>`) follow the symbol order and are only stable within one export. A map without settlements still exports, with an empty list. Example:

  ```json
  {
    "format": "fantasy-map-generator.settlements",
    "version": 1,
    "map": { "name": "North Reach", "width": 2048, "height": 2048 },
    "nearbyRadius": 128,
    "coastRadius": 24,
    "settlements": [
      {
        "id": "s3", "kind": "port", "category": "settlements",
        "name": "Brod", "nameSource": "notes",
        "x": 812.5, "y": 440, "terrain": "land", "biome": "grass",
        "coastal": true, "nearWater": false,
        "nearbySymbols": { "conifer": 3, "mountain": 1 },
        "nearbyBiomes": { "forest": 0.412, "grass": 0.588 },
        "roads": 1
      }
    ]
  }
  ```

  Wheat, Stone, Wood or Iron resource symbols are not part of this editor: a game derives them from
  `nearbyBiomes` (for example forest share for Wood, grass for Wheat) and `nearbySymbols` (for example
  mountains or hills for Stone and Iron).
- Very large maps (up to 8192 × 8192 map units) are supported; on the largest maps some smooth rendering is
  replaced by the plain raster to keep editing fast. Single-image exports allow at most 16384 pixels
  per side and 100 million pixels; use Tiles for scales that do not fit. Coastline detail is capped
  separately (see the limits in FEATURES.md). Project-file and SVG complexity limits still apply.

## Autosave and recovery

- While a map has unsaved changes, the editor keeps one automatic copy of it in the browser's (or the
  desktop app's) local storage: 3 seconds after your last change, and at least every 30 seconds while
  you keep editing. It is not a project file and does not replace **Save**.
- After a crash, a closed tab or a quit app, the next start shows **Recover unsaved map?** with the
  map's name and when it was saved. **Restore** loads it as an unsaved map (save it to keep it);
  **Discard** deletes the copy and keeps the empty map. Nothing else happens until you choose.
  A restored map is not linked to its original file, so the first Save asks where to save it.
- The copy is deleted when you save, when New or Open leaves no unsaved changes, and on Discard.
  There is one copy per browser profile or desktop app, so with several tabs open the last edited
  map wins. If local storage is unavailable, autosave silently does nothing.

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
  New opens the same default size picker and discard confirmation as the toolbar. A changed-size
  generated document has no source file association; first Save asks for a new destination.
- The window title shows a bullet when the map has unsaved changes; closing asks Save, Don't Save or Cancel.

## Map legend

Check **Legend** in the menu bar to create one aged parchment panel, titled **Legend** in Serif,
with no entries. Its Properties section offers **Aged parchment**, **Torn parchment**, and
**Double frame**, an editable title and the existing label fonts, including bundled offline fonts.
The legend remains visible when Labels is hidden. Icons follow the current theme, including
Parchment ink and Parchment (tinted) artwork.

Choose a built-in symbol (or a resource or crest, in the **Resources** and **Crests** groups) from the grouped **New entry symbol** list, enter an **Entry label**,
and press **Add entry**. Duplicate symbols are allowed. Change a row's symbol or label and press
**Save entry**; **Earlier**, **Later**, and **Remove entry** affect that row only. The controls
show the saved row order and selections after Undo/Redo and Open; unsaved row drafts are discarded.
Style and title-font choices take effect immediately and display the saved choice. **New entry
symbol** starts at City and keeps your choice while the same Properties panel remains open;
it is not saved in the file. Row lettering defaults to 22 map units against a 30-map-unit title, and
icons are sized to be at least as tall as the row capitals, including small settlement markers.
These controls do not place map symbols or change symbol-placement preferences. Titles and row
labels must be nonblank single-line text of at most 100 UTF-16 code units, without control
characters; the panel accepts at most 50 entries. Invalid edits show a message and do not change
the document or history. **Title size** and **Entry size** accept 8 through 96 map units,
including fractions. Entry size also scales the icons; Title size changes only the title.

**Columns** offers **Auto**, **1**, **2**, **3**, and **4**. New legends use Auto. Fixed choices
fill top to bottom, then left to right, with balanced row counts and extra rows on the left.
Auto flows entries into more columns when you shorten the panel, widening it rather than
extending it downward. Increasing its height flows entries back into fewer columns and releases
the extra width. Auto is not limited to four columns. The minimum height fits the title and
one tallest row, with padding; all modes keep text and icons untruncated.

Press **Edit position / size** to drag the panel or its gold resize corner at any zoom. Space and
middle-button panning still work. The fitted panel stays inside the map during dragging and resizing,
and can sit flush against every edge or corner with no extra margin. If the panel is larger than
the map on an axis, it stays at the top or left edge on that axis and its overflow is clipped;
the layout and content are not shrunk. Use the resize grip in the visible corner of the panel.
Clipped artwork outside the map cannot start a legend gesture. **Reset view** (Fit)
still frames only the map. If the panel is offscreen after navigation, enter
**Edit position / size** to reveal a grabbable part at the current zoom without changing the map.
Press **Finish position / size** to remove handles and return to ordinary map interactions;
the artwork remains visible. Resizing stops at the current content floor. Requested dimensions
may be up to 8192 map units per axis, independently of map size. Saved x positions accept
-1,000,000 through map width + 1,000,000; y accepts -1,000,000 through map height + 1,000,000,
including the endpoints.

The legend draws above all item layers, but below border-frame lines, and has no Layers row.
Uncheck **Legend** to hide it and its editing handles without losing its contents or position.
Showing it restores the same panel. Creation, visibility, styles, lettering, rows, moves and
resizes are individual Undo/Redo steps; a drag is one step and unchanged edits add none.
When columns, lettering, title or entries make the panel grow past an edge, it shifts back inside
as part of that same edit. Undo/Redo restores the property and position together. Auto resizing
previews and commits the same fitted placement. When a bundled title font finishes loading,
placement adjusts without an extra history step or marking the document dirty.

Save/Open preserve visible and hidden legends in browser and desktop files. Valid LG2 files with
partly or wholly off-map legends open at the nearest fitted in-map position, without an Undo step
or an unsaved-changes mark solely for normalization. The next Save writes that position, including
for hidden legends, without changing requested size or adding omitted options. Save captures the
map when requested and waits for bundled title fonts before fitting its saved copy. Supported older files
open without migration and clear any previous legend; files containing legend data require an
LG1-capable reader, with unchanged v3/v4 selection. Old legends without Columns open with **1**
and without lettering sizes use **30** and **22**; Save preserves those omissions. Explicit LG2
fields or off-map positions may require an LG2-capable reader. Malformed legend fields are rejected without
replacing the current map or history. New, size-changing Generate and Detail maps start without
a legend; the parent is unchanged. Same-size Generate keeps the entire legend with either Keep
existing choice. Legend-only edits participate in the existing unsaved-changes prompts.

The editor and PNG/JPEG, tiled PNG and SVG share fitted placement, panel layout and themed rows.
All clip artwork to map bounds, including oversized panels and decorative ink at flush edges;
no legend ink appears in the workspace or export margins. Tile
boundaries do not restart the panel; editor handles are never exported. An export uses the state
captured when it starts. A missing or hidden legend adds no artwork or legend-only font to exports.

## Not included

- Heightmap import/export and erosion simulation. World already includes relief, climate presets and
  generated river networks.
- Asset packs as ZIP files or folders (single icons and textures can be imported).
- Cloud accounts, synchronisation and public maps.
- Windows and Linux desktop builds, code signing, auto-update, recent files and file associations.
- Frames of detail maps on the world map, and navigation between world and detail maps.
