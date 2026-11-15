# Fantasy Map Generator

A browser-based fantasy map editor built with Angular 21 (standalone components, strict TypeScript, SCSS).
See [docs/FEATURES.md](docs/FEATURES.md) for which features are active, how to activate them and where they are implemented.

## Requirements

Node ^20.19 (or a compatible Node 22.12+/24+) and npm 10.

## Install

```sh
npm ci
```

## Run

```sh
npm start
```

The dev server listens on http://localhost:4800.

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
