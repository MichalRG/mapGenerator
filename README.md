# Fantasy Map Generator

A local-first fantasy map editor built with Angular 21 (standalone components, strict TypeScript, SCSS)
and Konva. Paint land and biomes, place symbols, draw rivers, roads and regions, label and annotate your
world, then export it as images or SVG. It runs in the browser or as a macOS desktop app, with no backend.

## Features

- **Map generation**: continents, islands, archipelago or pangaea from a seed, with optional mountain and
  tree decorations.
- **Terrain and biome painting**: Land, Water and Sea brushes; Grass/Plains, Sand/Desert, Rocks, Forest,
  Snow, Swamp and Hills; smooth ink-outlined coastlines and biome borders.
- **Symbols**: original hand-drawn style mountains, trees, castles, bastions, towers, cities, villages, camps,
  ruins, ports, temples, caves, ships and bridges, plus your own imported PNG/SVG icons.
- **Rivers, roads and sea routes** as editable curves.
- **Labels** with fonts, sizes, colours, halo, letter spacing and curved text.
- **Regions and kingdoms**: drawn areas with kind, colour and border style.
- **Map metadata**: map title and description, names and descriptions on every symbol, label and region, and
  a searchable **Places** panel with go-to and hover names.
- **Themes**: Coloured, Parchment (paper texture, inner shading, sea ripples) and Monochrome; custom land and
  sea textures; border frame and compass rose.
- **Layers**: show/hide, lock and reorder.
- **Undo/redo** for every edit.
- **Save/Open** of fully editable JSON project files (all earlier file versions still open).
- **Export**: PNG or JPEG at 1x/2x/4x, tiled ZIP export up to 8x, and SVG.
- **Detail maps**: a 2x or 4x regional map cut from a larger world, as a new editable project.
- **Desktop app (macOS)**: native Open/Save/Save As dialogs, save to the same file, File menu shortcuts and an
  unsaved-changes prompt.

See [docs/USER-GUIDE.md](docs/USER-GUIDE.md) for how to use every feature, and
[docs/FEATURES.md](docs/FEATURES.md) for the exact behaviour, limits, file format and where each feature is
implemented.

## Requirements

Node ^20.19 (or a compatible Node 22.12+/24+) and npm 10.

## Install

```sh
npm ci
```

## Run in the browser

```sh
npm start
```

The dev server listens on http://localhost:4800.

## Run as a desktop app (macOS)

```sh
npm run desktop
```

This builds the production editor and opens it in an Electron window; no dev server is needed.

To build the app:

```sh
npm run desktop:dist
```

The unsigned Apple silicon app and a zip are written to `release/` (`release/mac-arm64/Fantasy Map
Generator.app`). Because the app is unsigned, open it the first time with right-click Open, or through
**System Settings > Privacy & Security > Open Anyway**.

## Test

```sh
npm test -- --watch=false
```

Tests run headless with Vitest and jsdom, so no browser is needed.

## Build

```sh
npm run build
```

The output is written to `dist/map-generator/`.

## Not included

Advanced generation (heightmaps, erosion, climate, realistic rivers), asset packs as ZIP files or folders,
cloud accounts and sharing, and Windows/Linux desktop builds are not part of the app.
