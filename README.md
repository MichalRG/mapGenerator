<div align="center">

![Fantasy Map Generator: a decorative fantasy coastline with mountains, forest and a settlement](docs/banner.svg)

# Fantasy Map Generator

**Build a world. Make it yours.**

Create fantasy worlds, campaign settings and game maps in a local-first editor.
Generate the foundations, shape every detail, and export a map worth exploring.

**Seeded worlds | Hand-drawn style | Editable projects | Browser + macOS**

[Quick start](#quick-start) | [Features](#features) | [Desktop app](#desktop-app-macos) |
[Development](#development) | [Roadmap](#suggested-next-features)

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

Save explicitly: local-first does not mean autosave, and image exports are not editable project files.

## Features

| Make it yours | What you can do |
| --- | --- |
| **Build the world** | Generate seeded landmasses, climate, mountain ranges, rivers, settlements and roads. |
| **Shape the landscape** | Paint or fill terrain and biomes, with smooth coastlines and editable paths. |
| **Tell its stories** | Place illustrated symbols, label landmarks, define kingdoms and keep searchable place notes. |
| **Set the atmosphere** | Switch between colour, parchment, tinted parchment and monochrome; add textures and a legend. |
| **Take it anywhere** | Save editable JSON or export PNG, JPEG, tiled images and SVG. |

### Generate a starting point, not a finished world

- **Map generation**: seeded continents, islands, archipelago or pangaea with World and Classic
  generators. World adds mountain ranges, passes, coastline controls, climate presets and custom biome
  shares, river networks, settlements, connecting roads and settlement names.
- **Your choice of detail**: optional decorations, illustrated or marker-style settlements, and controls
  for river and settlement density. Generated items remain editable.

### Craft every detail

- **Terrain and biome painting**: Land, Water and Sea brushes and bucket fill; Grass/Plains,
  Sand/Desert, Rocks, Forest, Snow, Swamp and Hills; smooth ink-outlined coastlines and biome borders.
- **Symbols**: original hand-drawn style mountains, trees, castles, bastions, towers, cities, villages, camps,
  ruins, ports, temples, caves, ships and bridges, plus markers, weather, creatures and your own imported
  PNG/SVG icons.
- **Rivers, roads and sea routes** as editable paths, with width and colour controls; roads and sea
  routes also offer Solid, Dashed, Dotted, Slashes and Double line styles.
- **Labels** with fonts, sizes, colours, halo, letter spacing and curved text.
- **Regions and kingdoms**: drawn areas with kind, colour and border style.
- **Map metadata**: map title and description, names and descriptions on every symbol, label and region, and
  a searchable **Places** panel with go-to and hover names.
- **Layers**: show/hide and lock; reorder Labels, Symbols, Paths and Regions.
- **Undo/redo** for document edits.

### Give your world its own look

- **Themes**: Coloured, Parchment (paper texture, inner shading, sea ripples), Parchment (tinted) and
  Monochrome; custom land and sea textures, biome textures, border frame and compass rose.
- **Map legend**: an editable panel with built-in symbol entries, title, fonts, columns and parchment or
  framed styles; included in project files and image, tiled and SVG exports.

### Keep the project. Share the map.

- **Save/Open** of fully editable JSON project files (all earlier file versions still open).
- **Export**: PNG or JPEG at 1x/2x/4x, tiled ZIP export up to 8x, and SVG.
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
- Project files preserve the resulting terrain, biomes and placed items, not the World-generation seed
  or options. World generation can evolve between editor versions, so keep the project file rather
  than relying on a seed alone to reproduce a map.
- Save projects explicitly. Unsaved-change prompts are not autosave or crash recovery.

## Not included

Heightmap import/export, erosion simulation, asset packs as ZIP files or folders,
cloud accounts and sharing, and Windows/Linux desktop builds are not part of the app.

## Suggested next features

Ideas for the next chapter, in suggested priority order. **These are proposals, not implemented
features or delivery commitments.**

1. **Autosave and crash recovery**: periodically save a local recovery copy and offer to restore it
   after a crash or reload, without replacing an explicitly saved project.
2. **Saved generation presets and provenance**: retain the seed, generation options and generator
   version with a project, and reuse named presets. Version information would make reproducibility
   limits explicit when generation algorithms change.
3. **Map scale, distance ruler and optional grids**: define real-world units, measure routes and
   display hex or square grids for travel planning and tabletop use.
4. **Structured settlement and building data**: attach resource, building and ownership metadata to
   settlements and export a documented game-data format, while keeping game simulation outside the
   editor.
5. **Reusable asset packs**: import and export collections of icons, textures and palettes so multiple
   maps can share a consistent visual style.

## Licensing and assets

No project-wide source license is currently declared. Public availability is not a general grant of
permission to reuse or redistribute the code or artwork.

Built-in symbols are rendered from [vector path data](src/app/map/symbol-art.ts), with
[parchment styling](src/app/map/parchment-symbol-art.ts) derived from the same shapes, rather than a
third-party icon pack. The app favicon is an [original compass design](public/favicon.svg).

Bundled fonts have their own licenses and notices; see [font provenance and notices](public/fonts/README.md).
Use only imported icons and textures that you have permission to use and share.
