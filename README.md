<div align="center">

![Fantasy Map Generator: a decorative fantasy coastline with mountains, forest and a settlement](docs/banner.svg)

# Fantasy Map Generator

**Build a world. Make it yours.**

Create fantasy worlds, campaign settings and game maps in a local-first editor.
Generate the foundations, shape every detail, and export a map worth exploring.

**Seeded worlds | Hand-drawn or 3D symbols | Editable projects | Browser + macOS**

[Quick start](#quick-start) | [Gallery](#gallery) | [Features](#features) | [Desktop app](#desktop-app-macos) |
[Development](#development) | [License](#license)

![The Crescent Reach beside six generated maps in Coloured, Parchment, Tinted Parchment, and Monochrome](docs/images/mosaic.jpg)

</div>

No account. No backend. No cloud dependency. Your project stays in files you control.

> **Start with a seed. Finish with your own story.**
> Generate continents, mountain ranges, rivers and settlements, then paint terrain, draw routes,
> name kingdoms and add the places that make your world yours.

## Quick start

Use Node `^20.19.0`, `^22.12.0` or `>=24.0.0`, and npm 10. The project declares `npm@10.8.2`.

From a local checkout:

```sh
npm ci
npm start
```

Open **http://localhost:4800**.

1. Choose **Generate...** and use **World** for relief, climate, rivers and settlements, or **New** for
   an empty canvas.
2. Paint terrain and biomes. Add symbols, paths, labels and regions.
3. Choose a theme, add a legend and export your map.
4. **Save** an editable JSON project so you can keep building later.

Unsaved work is autosaved locally and offered back after a crash or reload, but autosave is a safety
net: keep your maps in saved project files. Image exports are not editable project files.

## Gallery

### The Crescent Reach

![The Crescent Reach, with rivers feeding forest lakes in the west and an eastern continent enclosing the sea around Lark Isle](docs/images/map-crescent-reach.jpg)

The Crescent Reach is an editable example with a hand-shaped eastern continent that encloses
the Lark Sea. It showcases the new quays, cottages, watchtower, walled town, and ruins alongside
ice and rock mountains, dunes, craters, ground cracks, and the lava flow into Cinderfen.
It uses an olive frame with a **Botanical vine** ornament. The gallery also shows **Knotwork**,
**Nautical chart**, and **Diamond inlay** frames.
Load the [editable project](crescentReach.json) with **Open** in the editor.

### Generated examples

These six examples start from World generator seeds. Named regions, landmarks, and map styling
give each one its own character.

| | |
| --- | --- |
| ![The Sundered Realms: a central sea between a snowy north and a desert south with lakes and rivers](docs/images/map-coloured-continents.jpg) | ![Kingdom of Aurelmark: a cold kingdom with 3D mountain ranges, highland passes, and blue lakes](docs/images/map-3d-kingdom.jpg) |
| **The Sundered Realms** · Zoned climate, rough coasts, ice and rock mountains, and a sea wyrm among the waves | **Kingdom of Aurelmark** · 3D relief and settlements, the Silver Alps, inland lakes, and Frostgate |
| ![Isles of the Amber Sea: tinted parchment islands with sailing ships and harbour symbols](docs/images/map-parchment-islands.jpg) | ![Realms of Iron and Grain: a land-only strategy map with freshwater lakes, roads, and resource badges](docs/images/map-strategy-resources.jpg) |
| **Isles of the Amber Sea** · Mixed coastline brushes, the Salt Abbey, and grayscale ports along the island shores | **Realms of Iron and Grain** · Land-only generation, trade routes, a resource legend, and the walled town of Ironbridge |
| ![Marches of Varn: a tinted parchment map with winding rivers, marshes, and a hex grid](docs/images/map-tinted-hex-campaign.jpg) | ![Pangaea Obscura: a monochrome continent with sketch mountains, craters, and ruins](docs/images/map-monochrome-pangaea.jpg) |
| **Marches of Varn** · Coastal marshes, the Salt Road, a hex grid, and the watchtower at Miregate | **Pangaea Obscura** · A monochrome survey of the Ash Basin, with dunes, fissures, and the Worn Gate |

![The editor: tool palette on the left, the map with a legend and compass in the centre, legend properties on the right](docs/images/editor-screenshot.jpg)

## Features

| Make it yours | What you can do |
| --- | --- |
| **Build the world** | Generate seeded landmasses, climate, mountain ranges, rivers, settlements, roads, cliffs, resources and crests, in 2D or 3D. |
| **Shape the landscape** | Paint or fill terrain and biomes, with smooth coastlines and editable paths. |
| **Tell its stories** | Place illustrated symbols, label landmarks, define kingdoms and keep searchable place notes. |
| **Set the atmosphere** | Switch between colour, parchment, tinted parchment and monochrome; add textures and a legend. |
| **Plan the journey** | Set a map scale, measure distances and overlay square or hex grids for tabletop play. |
| **Take it anywhere** | Save editable JSON, export PNG, JPEG, tiled images and SVG, or settlement data for your game. |

### Generate a starting point, not a finished world

- **Map generation**: seeded continents, islands, archipelago or pangaea with World and Classic
  generators. World adds mountain ranges, passes, coastline controls, climate presets and custom biome
  shares, river networks, settlements, connecting roads and settlement names.
- **Your choice of detail**: optional decorations, illustrated, marker-style or 3D settlements, and controls
  for river and settlement density. **Extras** add generated cliffs, Wilds patches, flat banner or 3D trees,
  sea creatures, resources on matching terrain (over the whole map or around settlements) and crests
  by the largest settlements or for each region (or landmass). Generated items
  remain editable.
- **Reproducible worlds**: every generated map records its seed, options and generator version. Reuse
  them with **Use this map's settings**, or save your favourite setups as named **presets**.

### Craft every detail

- **Terrain and biome painting**: Land, Water and Sea brushes and bucket fill; Grass/Plains,
  Sand/Desert, Rocks, Forest, Snow, Swamp and Hills; smooth ink-outlined coastlines and biome borders.
  The **Wilds** brush paints dusty patches and grass tufts over any biome to make the ground look lived-in,
  and each biome has a **Shade** slider to make its colour lighter or darker.
- **Symbols**: original hand-drawn style mountains, trees, castles, bastions, towers, cities, villages, camps,
  ruins, ports, temples, caves, mines, volcanoes, ships and bridges (settlement roofs and ship sails in a
  colour you choose), fruit trees and orchards (apple, pear, citrus, lemon, cherry or plum), plus markers (dots and pictograms such as crossed
  swords, a skull, tools, a treasure chest and quest signs), weather (including storm clouds and
  tornadoes), creatures (including horses, sheep and cows), people (farmers, warriors, archers, a lord and a lady, each with a chosen skin tone, and a
  siege engine), beastfolk (the same roles as upright wolf, bear, fox, boar, cat or lizard folk) and your
  own imported PNG/SVG icons. **3D** settlements and trees add little isometric
  models of hamlets, villages, towns, cities, castles and ports, and sculpted round-crowned trees and
  conifers; 3D mountains, hills, a tower and a bastion, ruins, a temple, a cave, a mine, a bridge, an
  oasis, two ships and a cloud complete the set, all lit from the upper left with soft ground shadows.
  The 3D mountains, hills, cave and mine blend into the ground; each also comes as an **outlined** twin,
  inked all round on a crisp shadow. Generate's **3D** Mountain style uses the blended 3D mountains and
  hills and **3D outlined** the outlined ones, and the **Symbols** 2D / 3D switch
  in Generate's Extras turns every generated symbol with a 3D version 3D in one choice.
- **Resources**: wood, stone, iron, gold, coal, diamond, wheat, rice, fish, salt, grapes, horses,
  pigs, cattle and sheep badges for strategy and RPG maps, placed with the Resource tool on their own Resources layer.
- **Crests**: ten heraldic coats of arms (lion, eagle, dragon, tower, crown, swords, stag, rose, wolf,
  anchor) or your own imported crest images, with per-crest opacity, on their own Crests layer.
- **Rivers, roads and sea routes** as editable paths, with width and colour controls; roads and sea
  routes also offer Solid, Dashed, Dotted, Slashes and Double line styles. Continue a river from its end
  and it keeps its width.
- **Cliffs**: draw escarpments inland or along a coastline as a Cliff path, with a shaded rock face on the
  side you choose.
- **Labels** with fonts, sizes, colours, halo, letter spacing and curved text.
- **Regions and kingdoms**: drawn areas with kind, colour and border style.
- **Map metadata**: map title and description, names and descriptions on every symbol, label and region, and
  a searchable **Places** panel with go-to and hover names.
- **Layers**: show/hide and lock; reorder Labels, Crests, Resources, Symbols, Paths and Regions.
- **Undo/redo** for document edits.
- **Scale, ruler and grids**: give the map a real-world scale, measure routes with the **Measure** tool,
  and add a scale bar and a square or hex grid that also appear in exports.

### Give your world its own look

- **Themes**: Coloured, Parchment (paper texture, inner shading, sea ripples), Parchment (tinted) and
  Monochrome; custom land and sea textures, biome textures and built-in sea and lake textures with an
  optional non-repeating Randomise (set in the Properties panel of the biome, Sea and Water brushes), sea and lake colour pickers, Soft coast with
  adjustable strength and width plus coastline, land glow and water glow colours (set in the Properties
  panel of the Land, Water and Sea brushes), border frame and compass rose.
- **Map legend**: an editable panel with built-in symbol entries, title, fonts, columns and parchment or
  framed styles; included in project files and image, tiled and SVG exports.

### Keep the project. Share the map.

- **Save/Open** of fully editable JSON project files (all earlier file versions still open).
- **Autosave and crash recovery**: unsaved changes are kept locally and offered back on the next start.
- **Export**: PNG or JPEG at 1x/2x/4x, tiled ZIP export up to 8x, and SVG.
- **Settlement data export**: a documented JSON file with every settlement's name, position, terrain,
  coast access, nearby features and roads, ready for game systems such as building or economy rules.
- **Detail maps**: a 2x or 4x regional map cut from a larger world, as a new editable project.
- **Desktop app (macOS)**: native Open/Save/Save As dialogs, save to the same file, File menu shortcuts and an
  unsaved-changes prompt.

## Documentation

| Looking for... | Start here |
| --- | --- |
| A tour of the editor and its controls | [User guide](docs/USER-GUIDE.md) |
| Exact behaviour, limits, formats and implementation details | [Feature reference](docs/FEATURES.md) |

## Desktop app (macOS)

```sh
npm run desktop
```

This builds the production editor and opens it in an Electron window; no dev server is needed.

To package it:

```sh
npm run desktop:dist
```

The unsigned Apple silicon app and a zip are written to `release/` (`release/mac-arm64/Fantasy Map
Generator.app`). Because the app is unsigned, open it the first time with right-click Open, or through
**System Settings > Privacy & Security > Open Anyway**.

## Support the project

I build and maintain Fantasy Map Generator in my spare time. If it helps you bring a world to life,
consider a one-time contribution to support future development. The editor and all features are free.

[![Ko-fi](https://img.shields.io/badge/Ko--fi-Buy%20me%20a%20coffee-FF5E5B?logo=ko-fi&logoColor=white)](https://ko-fi.com/michalrg)
[![GitHub Sponsors](https://img.shields.io/badge/GitHub%20Sponsors-One--time%20support-EA4AAA?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/MichalRG?frequency=one-time)

## Development

Built with **Angular 21**, standalone components, strict TypeScript, SCSS and **Konva**. The macOS
desktop shell uses **Electron**.

### Tests

```sh
npm test -- --watch=false
```

Most tests use Vitest and jsdom. The full suite also runs a native-render regression through
`playwright-cli`, which must be on `PATH` with its browser installed. That regression currently
requires macOS (`MacIntel`), Chrome `158.0.8127.89` and the bundled Uncial Antiqua font matching the
pinned digest in [the native-render test](src/app/editor/parchment-tinted-output.spec.ts). It starts a
temporary loopback HTTP server, so the test environment must allow local port binding.

These native snapshot prerequisites are stricter than the requirements for running the editor.

### Production build

```sh
npm run build
```

The output is written to `dist/map-generator/`.

## Limits and persistence

- Map width and height can each be from 1 to 8192 map units.
- Single-image exports are limited to 16384 pixels per side and 100 million pixels; use tiled export
  for larger output.
- Project files preserve the resulting terrain, biomes and placed items, plus the seed, options and
  generator version of the last generation. World generation can evolve between editor versions; a
  version mismatch is flagged, so keep the project file rather than relying on a seed alone.
- Autosave keeps one local recovery copy per browser profile or desktop app. It complements saved
  project files; it does not replace them.

## Not included

Heightmap import/export, erosion simulation, asset packs as ZIP files or folders,
cloud accounts and sharing, and Windows/Linux desktop builds are not part of the app.

## License

The source code, built-in symbol artwork and documentation are released under the [MIT License](LICENSE).

Built-in symbols are rendered from [vector path data](src/app/map/symbol-art.ts), with
[parchment styling](src/app/map/parchment-symbol-art.ts) derived from the same shapes, rather than a
third-party icon pack. The app favicon is an [original compass design](public/favicon.svg).

Bundled fonts keep their own SIL Open Font License 1.1 notices; see
[font provenance and notices](public/fonts/README.md).
Use only imported icons and textures that you have permission to use and share.
