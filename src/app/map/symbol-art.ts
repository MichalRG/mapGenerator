import type { BaseSymbolKind } from './symbols';
import { createSettlementMarkerArt } from './settlement-markers';
import { createResourceArt } from './resource-art';
import { createCrestArt } from './crest-art';
import { createIsoArt, ISO_SLATE } from './iso-symbol-art';
import { createIsoTerrainArt } from './iso-terrain-art';
import { createIsoLandmarkArt } from './iso-landmark-art';
import { createIsoSeaArt } from './iso-sea-art';
import { createPictogramMarkerArt } from './marker-art';
import { createPeopleArt } from './people-art';
import { createBeastfolkArt } from './beastfolk-art';
import { createFruitTreeArt } from './fruit-tree-art';
import { createWeatherVolcanoLivestockArt } from './weather-volcano-livestock-art';
import { CRATER_ART, SEA_WAVES_ART } from './terrain-accent-art';
import { TERRAIN_RELIEF_ART } from './terrain-relief-art';
import { INK } from './symbol-ink';

/**
 * Built-in symbol artwork as pure vector data. Pure TypeScript: no DOM, Angular or Konva.
 * Every symbol is drawn in a 64 x 64 design box (origin top-left, base near y = 56) in an
 * ink-outline and flat-colour style. The artwork was authored for this app; it is not traced
 * from or based on any third-party asset.
 */

export type PathCommand =
  | readonly ['M', number, number]
  | readonly ['L', number, number]
  | readonly ['Q', number, number, number, number]
  | readonly ['C', number, number, number, number, number, number]
  | readonly ['Z'];

export interface SymbolShape {
  readonly path: readonly PathCommand[];
  /** Flat fill colour (#rrggbb), or null for an outline-only shape. */
  readonly fill: string | null;
  /** Stroke colour (#rrggbb), or null for a fill-only shape. */
  readonly stroke: string | null;
  /** Stroke width in design units; 2 when absent. */
  readonly width?: number;
  /** Multiplier for each fill and stroke, including fog and fading mountain bases. */
  readonly opacity?: number;
  /** Retain a muted version of this fill in the tinted parchment theme. */
  readonly tintInParchment?: true;
  /** Fill alpha fades from full to zero along the local design-space Y axis. */
  readonly fade?: { readonly from: number; readonly to: number };
  /** Maps a unit-box path and its radial feather into the design box. */
  readonly feather?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
}

export type SymbolArt = readonly SymbolShape[];

export const SYMBOL_FEATHER_STOPS = [
  { offset: 0, alpha: 1 },
  { offset: 0.35, alpha: 0.8 },
  { offset: 0.7, alpha: 0.3 },
  { offset: 1, alpha: 0 },
] as const;

export { INK };

const STONE = '#b9ad98';
const STONE_LIGHT = '#a99d88';
const ROCK_SHADOW = '#8f8370';
const SNOW = '#f4efe4';
const CONIFER = '#4f6b3a';
const CONIFER_TOP = '#5d7c45';
const FOLIAGE = '#6f8f4e';
const TRUNK = '#6b4a2b';
const ROOF = '#a5503a';
const THATCH = '#8a6a3e';
const WALL = '#d8ccb0';
const WALL_SHADE = '#cfc2a4';
const MARBLE = '#e6dcc4';
const DARK = '#4a3a2c';
const CANVAS = '#c9a46a';
const FLAME = '#d9893a';
const HULL = '#8a5a3b';
const SAIL = '#efe6d0';
const WATER = '#7d9bb0';

const M = (x: number, y: number): PathCommand => ['M', x, y];
const L = (x: number, y: number): PathCommand => ['L', x, y];
const Q = (cx: number, cy: number, x: number, y: number): PathCommand => ['Q', cx, cy, x, y];
const Z: PathCommand = ['Z'];

function shape(path: PathCommand[], fill: string | null, stroke: string | null, width?: number): SymbolShape {
  return width === undefined ? { path, fill, stroke } : { path, fill, stroke, width };
}

const mountain: SymbolArt = [
  shape([M(6, 56), L(22, 26), L(32, 10), L(44, 28), L(58, 56), Z], STONE, INK, 2),
  shape([M(32, 10), L(44, 28), L(58, 56), L(36, 56), Q(38, 40, 32, 10), Z], ROCK_SHADOW, null),
  shape([M(25, 21), L(32, 10), L(39, 21), Q(35, 19, 32, 23), Q(29, 19, 25, 21), Z], SNOW, INK, 1.5),
  shape([M(6, 56), L(22, 26), L(32, 10), L(44, 28), L(58, 56)], null, INK, 2),
  shape([M(40, 40), L(46, 44), M(42, 48), L(49, 52), M(4, 56), L(60, 56)], null, INK, 1.2),
];

const mountainRange: SymbolArt = [
  shape([M(30, 54), L(44, 18), L(60, 54), Z], STONE_LIGHT, INK, 2),
  shape([M(4, 54), L(18, 24), L(32, 54), Z], STONE_LIGHT, INK, 2),
  shape([M(14, 58), L(32, 12), L(50, 58), Z], STONE, INK, 2.2),
  shape([M(32, 12), L(50, 58), L(36, 58), Q(36, 34, 32, 12), Z], ROCK_SHADOW, null),
  shape([M(27, 24), L(32, 12), L(37, 24), Q(34, 22, 32, 26), Q(30, 22, 27, 24), Z], SNOW, INK, 1.4),
  shape([M(40, 44), L(45, 48), M(42, 52), L(47, 55), M(48, 34), L(52, 40), M(14, 58), L(32, 12), L(50, 58)], null, INK, 1.2),
];

const iceMountains: SymbolArt = [
  // The two lower ridges sit behind the main summit. Each face fades into the snowfield.
  { ...shape([M(1, 53), L(9, 41), L(13, 30), L(20, 20), L(24, 29), L(34, 50), L(39, 57), L(4, 57), Z],
    '#abbfcd', null), fade: { from: 44, to: 59 } },
  { ...shape([M(20, 20), L(24, 29), L(35, 54), L(22, 56), L(19, 42), L(22, 35), L(18, 30), Z],
    '#698ba5', null), fade: { from: 43, to: 57 } },
  shape([M(2, 52), L(9, 41), L(13, 30), L(20, 20), L(24, 29), L(29, 38)], null, INK, 1.15),
  { ...shape([M(30, 55), L(43, 35), L(51, 22), L(56, 31), L(59, 43), L(63, 54), L(61, 58), L(32, 58), Z],
    '#b2c7d4', null), fade: { from: 43, to: 59 } },
  { ...shape([M(51, 22), L(56, 31), L(59, 43), L(63, 54), L(61, 58), L(51, 55), L(53, 44), L(48, 37), Z],
    '#7191a9', null), fade: { from: 45, to: 59 } },
  shape([M(38, 43), L(43, 35), L(51, 22), L(56, 31), L(59, 43), L(62, 51)], null, INK, 1.15),
  { ...shape([M(10, 58), L(18, 46), L(24, 28), L(29, 20), L(35, 5), L(44, 21), L(48, 35), L(57, 48),
    L(61, 57), Q(40, 62, 10, 58), Z], '#c0d5df', null), fade: { from: 46, to: 61 } },
  { ...shape([M(35, 5), L(44, 21), L(48, 35), L(57, 48), L(61, 57), L(38, 58), L(40, 47), L(36, 39),
    L(39, 30), L(34, 20), L(37, 16), Z], '#6589a3', null), fade: { from: 43, to: 60 } },
  { ...shape([M(35, 6), L(34, 21), L(38, 30), L(32, 37), L(34, 43), L(25, 55), L(13, 56), L(20, 45),
    L(25, 29), L(30, 20), Z], '#f3f8f6', null), fade: { from: 46, to: 59 } },
  shape([M(14, 52), L(18, 46), L(24, 28), L(29, 20), L(35, 5), L(44, 21), L(48, 35), L(57, 48),
    L(59, 52)], null, INK, 1.45),
  shape([M(35, 8), L(34, 20), L(39, 30), L(36, 38), M(29, 29), L(27, 38), L(22, 44), M(47, 38),
    L(51, 44), L(54, 46), M(44, 45), L(48, 51), M(9, 46), L(15, 41)], null, '#6d8fa8', 0.85),
  shape([M(26, 47), L(29, 48), L(32, 47), M(36, 50), L(39, 52), L(43, 50), M(49, 49), L(52, 50)],
    null, '#8aabc2', 0.75),
];

const rockMountains: SymbolArt = [
  // Overlapping faces give the range depth. The talus fades without a base outline.
  { ...shape([M(1, 55), L(7, 45), L(12, 31), L(18, 24), L(22, 29), L(28, 42), L(38, 55),
    Q(21, 60, 1, 55), Z], '#b4a18c', null), fade: { from: 44, to: 59 } },
  { ...shape([M(18, 24), L(22, 29), L(28, 42), L(38, 55), L(20, 58), L(23, 45),
    L(17, 39), L(20, 33), Z], '#76675c', null), fade: { from: 43, to: 57 } },
  shape([M(3, 51), L(7, 45), L(12, 31), L(18, 24), L(22, 29), L(26, 38)], null, INK, 1.15),
  { ...shape([M(29, 55), L(41, 38), L(44, 27), L(47, 28), L(51, 18), L(55, 24), L(58, 38),
    L(63, 53), L(60, 58), L(34, 58), Z], '#bca58b', null), fade: { from: 42, to: 59 } },
  { ...shape([M(51, 18), L(55, 24), L(58, 38), L(63, 53), L(60, 58), L(49, 56), L(53, 47),
    L(51, 40), L(54, 35), L(50, 29), Z], '#736052', null), fade: { from: 43, to: 58 } },
  shape([M(38, 42), L(41, 38), L(44, 27), L(47, 28), L(51, 18), L(55, 24), L(58, 38), L(62, 50)],
    null, INK, 1.15),
  { ...shape([M(9, 57), L(16, 48), L(23, 34), L(24, 25), L(29, 21), L(32, 10), L(37, 7),
    L(39, 20), L(44, 25), L(47, 38), L(56, 49), L(60, 57), Q(36, 61, 9, 57), Z],
    '#bba48d', null), fade: { from: 45, to: 61 } },
  { ...shape([M(37, 7), L(39, 20), L(44, 25), L(47, 38), L(56, 49), L(60, 57), L(37, 59),
    L(41, 51), L(35, 44), L(39, 35), L(35, 31), L(38, 23), L(34, 19), Z],
    '#705d50', null), fade: { from: 43, to: 60 } },
  { ...shape([M(36, 9), L(33, 20), L(35, 27), L(31, 31), L(29, 42), L(24, 46), L(22, 55),
    L(13, 56), L(18, 47), L(23, 34), L(25, 27), L(30, 21), L(32, 12), Z],
    '#dbc3a7', null), fade: { from: 45, to: 59 } },
  shape([M(12, 52), L(16, 48), L(23, 34), L(24, 25), L(29, 21), L(32, 10), L(37, 7), L(39, 20),
    L(44, 25), L(47, 38), L(56, 49), L(58, 52)], null, INK, 1.45),
  shape([M(36, 11), L(34, 19), L(38, 23), L(35, 31), L(39, 35), M(26, 38), L(24, 43), L(20, 46),
    M(43, 42), L(47, 45), L(48, 48), M(52, 33), L(55, 39), M(9, 43), L(13, 40)],
    null, '#8a7563', 0.85),
  shape([M(26, 49), L(30, 47), M(32, 51), L(36, 50), M(45, 50), L(49, 52), M(51, 49), L(53, 50)],
    null, '#9d866d', 0.75),
];

const conifer: SymbolArt = [
  shape([M(29, 46), L(29, 58), L(35, 58), L(35, 46), Z], TRUNK, INK, 1.5),
  shape([M(12, 48), L(32, 22), L(52, 48), Q(32, 52, 12, 48), Z], CONIFER, INK, 2),
  shape([M(17, 36), L(32, 14), L(47, 36), Q(32, 40, 17, 36), Z], CONIFER, INK, 2),
  shape([M(22, 24), L(32, 6), L(42, 24), Q(32, 27, 22, 24), Z], CONIFER_TOP, INK, 2),
  shape([M(26, 42), L(30, 39), M(36, 31), L(40, 34), M(30, 20), L(33, 18)], null, INK, 1.2),
];

const deciduous: SymbolArt = [
  shape([M(28, 40), L(27, 58), L(37, 58), L(36, 40), Z], TRUNK, INK, 1.5),
  shape(
    [
      M(14, 34),
      Q(8, 22, 18, 16),
      Q(22, 6, 34, 8),
      Q(46, 6, 50, 18),
      Q(58, 26, 52, 36),
      Q(50, 46, 38, 44),
      Q(32, 50, 24, 44),
      Q(12, 46, 14, 34),
      Z,
    ],
    FOLIAGE,
    INK,
    2,
  ),
  shape([M(20, 38), Q(28, 42, 34, 38), Q(42, 42, 48, 34)], null, INK, 1.2),
  shape([M(26, 22), Q(30, 18, 34, 22), M(38, 28), Q(42, 25, 45, 29), M(18, 28), Q(21, 26, 23, 29)], null, INK, 1.2),
  shape([M(20, 58), L(44, 58)], null, INK, 1.5),
];

const castle: SymbolArt = [
  shape([M(15, 18), L(15, 8), L(21, 10.5), L(15, 13)], ROOF, INK, 1.2),
  shape(
    [M(8, 58), L(8, 18), L(11, 18), L(11, 21), L(14, 21), L(14, 18), L(17, 18), L(17, 21), L(20, 21), L(20, 18), L(22, 18), L(22, 58), Z],
    WALL,
    INK,
    2,
  ),
  shape(
    [M(42, 58), L(42, 18), L(44, 18), L(44, 21), L(47, 21), L(47, 18), L(50, 18), L(50, 21), L(53, 21), L(53, 18), L(56, 18), L(56, 58), Z],
    WALL,
    INK,
    2,
  ),
  shape(
    [M(22, 58), L(22, 30), L(26, 30), L(26, 27), L(30, 27), L(30, 30), L(34, 30), L(34, 27), L(38, 27), L(38, 30), L(42, 30), L(42, 58), Z],
    WALL_SHADE,
    INK,
    2,
  ),
  shape([M(28, 58), L(28, 48), Q(32, 42, 36, 48), L(36, 58), Z], DARK, INK, 1.5),
  shape([M(15, 28), L(15, 33), M(49, 28), L(49, 33), M(31, 36), L(33, 36)], null, INK, 1.5),
];

const bastion: SymbolArt = [
  shape([M(32, 12), L(40, 24), L(56, 26), L(46, 38), L(50, 54), L(32, 46), L(14, 54), L(18, 38), L(8, 26), L(24, 24), Z], STONE, INK, 2),
  shape([M(32, 22), L(42, 30), L(38, 42), L(26, 42), L(22, 30), Z], WALL, INK, 1.5),
  shape([M(29, 30), L(35, 30), L(35, 37), L(29, 37), Z], ROOF, INK, 1.2),
  shape([M(24, 24), L(22, 30), M(40, 24), L(42, 30), M(46, 38), L(38, 42), M(18, 38), L(26, 42), M(32, 46), L(32, 42)], null, INK, 1.2),
];

const tower: SymbolArt = [
  shape([M(24, 58), L(26, 24), L(38, 24), L(40, 58), Z], WALL, INK, 2),
  shape([M(21, 25), L(32, 6), L(43, 25), Q(32, 28, 21, 25), Z], ROOF, INK, 2),
  shape([M(29, 58), L(29, 51), Q(32, 47, 35, 51), L(35, 58), Z], DARK, INK, 1.4),
  shape([M(32, 31), L(32, 36), M(30, 42), L(30, 45), M(34, 42), L(34, 45)], null, INK, 1.5),
  shape([M(25, 46), Q(28, 45, 30, 46), M(35, 34), Q(37, 33, 38.5, 34)], null, INK, 1),
];

const city: SymbolArt = [
  shape(
    [M(8, 44), L(8, 30), L(18, 30), L(18, 44), Z, M(26, 44), L(26, 18), L(36, 18), L(36, 44), Z, M(42, 44), L(42, 28), L(56, 28), L(56, 44), Z],
    WALL,
    INK,
    1.6,
  ),
  shape([M(6, 31), L(13, 22), L(20, 31), Z, M(24, 19), L(31, 4), L(38, 19), Z, M(40, 29), L(49, 20), L(58, 29), Z], ROOF, INK, 1.6),
  shape([M(4, 58), L(4, 44), Q(32, 38, 60, 44), L(60, 58), Z], WALL_SHADE, INK, 2),
  shape([M(28, 58), L(28, 52), Q(32, 48, 36, 52), L(36, 58), Z], DARK, INK, 1.4),
  shape([M(13, 35), L(13, 38), M(31, 26), L(31, 30), M(49, 33), L(49, 36)], null, INK, 1.4),
  shape([M(10, 46), L(10, 50), M(20, 44.5), L(20, 49), M(44, 44.5), L(44, 49), M(54, 46), L(54, 50)], null, INK, 1),
];

const village: SymbolArt = [
  shape([M(8, 56), L(8, 40), L(28, 40), L(28, 56), Z], WALL, INK, 1.8),
  shape([M(5, 41), L(18, 28), L(31, 41), Z], THATCH, INK, 1.8),
  shape([M(34, 56), L(34, 44), L(54, 44), L(54, 56), Z], WALL, INK, 1.8),
  shape([M(31, 45), L(44, 34), L(57, 45), Z], ROOF, INK, 1.8),
  shape([M(15, 56), L(15, 48), L(21, 48), L(21, 56), Z, M(42, 56), L(42, 50), L(46, 50), L(46, 56), Z], DARK, INK, 1.2),
  shape([M(12, 37), L(16, 33), M(20, 33), L(24, 37), M(48, 39), L(48, 35), L(51, 35), L(51, 41), M(4, 57), L(60, 57)], null, INK, 1.2),
];

const camp: SymbolArt = [
  shape([M(8, 54), L(28, 18), L(48, 54), Q(28, 50, 8, 54), Z], CANVAS, INK, 2),
  shape([M(28, 18), L(23, 51), Q(28, 49, 33, 51), Z], DARK, INK, 1.4),
  shape([M(28, 18), L(28, 11)], null, INK, 1.6),
  shape([M(46, 58), L(58, 54), M(46, 54), L(58, 58)], null, TRUNK, 2.5),
  shape([M(52, 54), Q(47, 48, 51, 44), Q(52, 48, 54, 46), Q(57, 50, 52, 54), Z], FLAME, INK, 1.2),
  shape([M(4, 57), L(44, 57)], null, INK, 1.2),
];

const RUIN_STONE = '#dec096';
const ruins: SymbolArt = [
  // The fragmentary walls sit behind the surviving gate.
  shape([M(2, 55), L(3, 47), L(6, 44), L(11, 45), L(15, 41), L(19, 42), L(23, 55), Z,
    M(43, 55), L(46, 39), L(52, 38), L(55, 40), L(55, 45), L(60, 46), L(62, 54), Z],
    STONE_LIGHT, INK, 1.05),
  shape([M(3, 49), L(18, 49), M(7, 45), L(7, 49), M(12, 49), L(12, 55),
    M(46, 45), L(54, 45), M(45, 50), L(61, 50), M(49, 39), L(49, 45),
    M(52, 46), L(52, 50), M(56, 50), L(56, 55)], null, INK, 0.72),
  // A darker inner return gives the arch depth while leaving the passage transparent.
  shape([M(18, 55), L(18, 29), Q(18, 18, 25, 12), Q(30, 8, 36, 8),
    Q(47, 8, 52, 20), L(53, 26), L(53, 55), L(44, 55), L(44, 30),
    Q(44, 20, 36, 19), Q(26, 19, 26, 30), L(26, 55), Z], ROCK_SHADOW, INK, 1.25),
  shape([M(17, 54), L(17, 30), Q(17, 22, 21, 16), Q(26, 9, 33, 8),
    Q(39, 6, 45, 12), L(48, 15), L(48, 18), L(50, 20), Q(52, 25, 52, 30),
    L(52, 54), L(45, 54), L(45, 29), Q(45, 18, 35, 17), Q(24, 17, 24, 29), L(24, 54), Z],
    RUIN_STONE, INK, 1.12),
  shape([M(18, 53), L(18, 31), L(21, 31), L(21, 52), Z, M(46, 31), L(49, 31),
    L(49, 53), L(46, 53), Z], WALL_SHADE, null),
  // Wedge joints, pillar caps and stress cracks.
  shape([M(19, 24), L(25, 25), M(21, 18), L(28, 21), M(27, 12), L(31, 18),
    M(42, 12), L(39, 18), M(46, 16), L(43, 21), M(50, 23), L(45, 25),
    M(18, 42), L(23, 42), M(45, 42), L(52, 42),
    M(23, 33), L(20, 38), L(22, 40), L(19, 43), M(49, 36), L(47, 39),
    L(50, 43), L(48, 47), M(19, 47), L(21, 50)], null, INK, 0.74),
  shape([M(16.5, 28), L(24.5, 28), L(24.5, 31), L(16.5, 31), Z,
    M(44.5, 28), L(52.5, 28), L(52.5, 31), L(44.5, 31), Z,
    M(17, 52), L(24, 52), L(26, 56), L(16, 56), Z,
    M(45, 52), L(52, 52), L(54, 56), L(44, 56), Z], WALL_SHADE, INK, 0.9),
  shape([M(30, 9), Q(35, 5, 41, 9), L(38.5, 17), L(33, 17.5), Z], WALL, INK, 0.88),
  shape([M(37.8, 12), Q(37.8, 14, 35.8, 14), Q(33.8, 14, 33.8, 12),
    Q(33.8, 10, 35.8, 10), Q(37.8, 10, 37.8, 12), Z, M(35.8, 8), L(35.8, 9),
    M(35.8, 15), L(35.8, 16), M(32.4, 12), L(33.3, 12), M(38.6, 12), L(39.5, 12)],
    null, INK, 0.61),
  // The detached column is lower and chipped, with a remnant of cloth.
  shape([M(7, 56), L(7, 31), L(9, 29), L(9, 25), L(14, 27), L(13.5, 32),
    L(13.5, 55), L(15, 58), L(6, 58), Z], WALL_SHADE, INK, 1.05),
  shape([M(7, 33), L(13.5, 33), M(7, 50), L(13.5, 50), M(7, 54), L(13.5, 54),
    M(12.5, 27), L(11.5, 30)], null, INK, 0.78),
  { ...shape([M(8.7, 34), L(12.2, 34), L(12, 48), L(10.7, 46.5),
    L(10.2, 49), L(9.5, 45.5), L(8.6, 47), Z], ROOF, INK, 0.56), tintInParchment: true },
  // Foreground stones interrupt the base, with only a few dry tufts for readability.
  shape([M(1, 58), L(4, 55), L(8, 56), L(9, 59), Z, M(13, 61), L(16, 57),
    L(22, 58), L(25, 61), Z, M(43, 60), L(47, 56), L(53, 57), L(56, 61), Z,
    M(56, 56), L(59, 53), L(62, 54), L(63, 57), Z], RUIN_STONE, INK, 0.83),
  shape([M(17, 58), L(20, 60), M(48, 57), L(51, 60), M(59, 54), L(61, 56)], null, ROCK_SHADOW, 0.75),
  shape([M(5, 55), Q(4, 51, 2, 50), M(5, 55), Q(5, 51, 6, 50),
    M(29, 57), Q(29, 53, 27, 51), M(29, 57), Q(30, 52, 32, 52),
    M(56, 59), Q(58, 55, 60, 55)], null, THATCH, 0.74),
];

export const HARBOUR_SURFACES = ['#b2a388', '#857865', '#b28c5f', '#73563e'] as const;
const [QUAY_STONE, QUAY_FACE, PIER_DECK, PIER_BEAM] = HARBOUR_SURFACES;
const HARBOUR_BLUE = '#57768e';
const LANTERN_GOLD = '#ecc477';

const port: SymbolArt = [
  // Water ripples sit around feet and hull without a painted water tile.
  shape([M(2, 50), Q(8, 53, 14, 51), M(14, 60), Q(22, 64, 28, 61),
    M(38, 58), Q(42, 61, 47, 58), M(54, 54), Q(58, 57, 63, 54)], null, WATER, 0.9),
  // Timber deck and its supporting piles.
  shape([M(17, 52), L(18, 60), Q(19.5, 62, 21, 60), L(21, 52), Z,
    M(29, 55), L(29, 62), Q(31, 64, 33, 62), L(33, 54), Z,
    M(41, 46), L(41, 56), Q(43, 58, 45, 56), L(45, 45), Z,
    M(54, 44), L(54, 54), Q(56, 56, 58, 54), L(58, 43), Z], PIER_BEAM, INK, 0.86),
  shape([M(16, 51), L(29, 56), L(43, 46), L(50, 47), L(61, 42), L(61, 46), L(50, 51),
    L(44, 50), L(30, 60), L(16, 55), Z], PIER_BEAM, INK, 0.92),
  shape([M(16, 51), L(27, 40), L(25, 37), L(48, 30), L(61, 42), L(50, 47), L(43, 46), L(29, 56), Z],
    PIER_DECK, INK, 1),
  shape([M(19, 48), L(33, 53), M(22, 45), L(37, 50), M(25, 42), L(40, 47),
    M(30, 38), L(43, 46), M(35, 36), L(49, 45), M(41, 34), L(55, 43),
    M(46, 32), L(59, 41)], null, PIER_BEAM, 0.7),
  // A slate-roofed boathouse with boarded walls, a life ring, and a lit side window.
  shape([M(35, 36), L(35, 26), L(44, 16), L(53, 28), L(53, 43), Z], WALL, INK, 1),
  shape([M(53, 43), L(61, 39), L(61, 25), L(53, 28), Z], WALL_SHADE, INK, 0.9),
  shape([M(37, 27), L(37, 36.5), M(40, 25), L(40, 38), M(43, 22), L(43, 39),
    M(50, 29), L(50, 41), M(57, 27), L(57, 41)], null, PIER_BEAM, 0.58),
  shape([M(39, 38), L(39, 29), L(45, 31), L(45, 40), Z], PIER_BEAM, INK, 0.75),
  shape([M(40, 30), L(40, 37.5), M(43, 32), L(43, 39), M(39, 34), L(45, 36)], null, PIER_DECK, 0.6),
  { ...shape([M(55, 30), L(59, 28.5), L(59, 33.5), L(55, 35), Z], LANTERN_GOLD, INK, 0.66), tintInParchment: true },
  shape([M(57, 29.5), L(57, 34), M(55, 32.5), L(59, 31)], null, INK, 0.52),
  { ...shape([M(46, 31), Q(48.5, 29, 50.5, 32), Q(51.5, 35.5, 49.5, 36),
    Q(47, 36.5, 46, 34), Q(45.4, 33, 46, 31), Z], '#a75841', INK, 0.65), tintInParchment: true },
  shape([M(47.7, 32.5), Q(48.5, 31.7, 49.3, 33), Q(49.8, 34.6, 48.8, 34.7),
    Q(47.8, 34.4, 47.7, 32.5), Z], WALL, null),
  { ...shape([M(33, 27), L(43.5, 14), L(53, 10.5), L(63, 24), L(52, 29), L(43.5, 17), L(35, 28), Z],
    ISO_SLATE.shade, INK, 1.15), tintInParchment: true },
  { ...shape([M(43.5, 14), L(53, 10.5), L(54.5, 12.5), L(45, 16), Z],
    ISO_SLATE.lit, INK, 0.6), tintInParchment: true },
  shape([M(46, 18), L(56, 14.5), M(48, 21), L(58, 17.5), M(50, 24), L(60, 20.5),
    M(52, 27), L(62, 23), M(49, 17), L(56, 25.5), M(52, 16), L(59, 24)], null, INK, 0.58),
  // Hanging lantern, cargo, and rope along the landing.
  shape([M(26, 43), L(26, 25), L(36, 21), L(36, 23.5), L(29, 27), L(29, 43), Z],
    PIER_BEAM, INK, 0.85),
  shape([M(29, 31), L(34, 24), M(35, 23.5), L(35, 27)], null, INK, 0.72),
  { ...shape([M(33.4, 27), L(35, 26.4), L(36.8, 27.5), L(36.8, 31.5), L(34.8, 32.3),
    L(33.4, 31.2), Z], LANTERN_GOLD, INK, 0.62), tintInParchment: true },
  shape([M(29, 38), L(33, 36.5), L(36, 39), L(36, 43), L(32, 45), L(29, 42), Z], PIER_DECK, INK, 0.72),
  shape([M(29, 38), L(32, 40.5), L(36, 39), M(32, 40.5), L(32, 45)], null, PIER_BEAM, 0.62),
  shape([M(16, 53), L(16, 46), Q(18, 44, 20, 46), L(20, 54), Q(18, 56, 16, 53), Z,
    M(28, 56), L(28, 49), Q(30, 47, 32, 49), L(32, 57), Q(30, 59, 28, 56), Z,
    M(57, 44), L(57, 37), Q(59, 35, 61, 37), L(61, 45), Q(59, 47, 57, 44), Z], PIER_DECK, INK, 0.86),
  shape([M(17, 50), Q(21, 52, 27, 42), M(17, 48), L(20, 48.5), M(28, 53), L(32, 54),
    M(57, 41), L(61, 42)], null, INK, 0.72),
  // The sailboat is on the water-facing side of the jetty.
  shape([M(1.5, 39), Q(11, 42, 24, 35), L(21, 44), Q(15, 50, 6, 47), Z], PIER_DECK, INK, 1.05),
  shape([M(4, 42), Q(14, 44, 23, 38), M(5, 45), Q(14, 47, 21, 42), M(13, 43), L(16, 38)],
    null, PIER_BEAM, 0.72),
  shape([M(16, 40), L(16, 7)], null, INK, 1.25),
  shape([M(15.7, 9), Q(10, 23, 2, 34), Q(8, 33, 15.7, 38), Z], SAIL, INK, 0.95),
  { ...shape([M(6, 28), Q(10, 28.5, 15.7, 31.5), L(15.7, 34), Q(9, 30.6, 4.2, 31), Z],
    HARBOUR_BLUE, null), tintInParchment: true },
  { ...shape([M(16, 7), Q(20, 6, 24, 9), L(26, 8.5), Q(24, 12, 21, 11), Q(18, 9.5, 16, 10), Z],
    HARBOUR_BLUE, INK, 0.62), tintInParchment: true },
];

const temple: SymbolArt = [
  shape([M(6, 58), L(58, 58), L(58, 54), L(54, 54), L(54, 50), L(10, 50), L(10, 54), L(6, 54), Z], STONE, INK, 1.8),
  shape(
    [
      M(14, 50), L(14, 28), L(19, 28), L(19, 50), Z,
      M(24, 50), L(24, 28), L(29, 28), L(29, 50), Z,
      M(35, 50), L(35, 28), L(40, 28), L(40, 50), Z,
      M(45, 50), L(45, 28), L(50, 28), L(50, 50), Z,
    ],
    MARBLE,
    INK,
    1.5,
  ),
  shape([M(10, 28), L(54, 28), L(54, 23), L(10, 23), Z], WALL, INK, 1.6),
  shape([M(8, 23), L(32, 8), L(56, 23), Z], WALL, INK, 1.8),
  shape([M(28, 18), L(36, 18), M(16.5, 31), L(16.5, 47), M(26.5, 31), L(26.5, 47), M(37.5, 31), L(37.5, 47), M(47.5, 31), L(47.5, 47)], null, INK, 1),
];

const cave: SymbolArt = [
  shape([M(4, 58), Q(6, 40, 16, 34), Q(22, 20, 34, 22), Q(48, 18, 54, 32), Q(62, 42, 60, 58), Z], STONE_LIGHT, INK, 2),
  shape([M(54, 32), Q(62, 42, 60, 58), L(48, 58), Q(52, 44, 54, 32), Z], ROCK_SHADOW, null),
  shape([M(20, 58), Q(20, 40, 32, 38), Q(44, 40, 44, 58), Z], INK, INK, 1.6),
  shape([M(14, 44), L(18, 47), M(26, 28), L(30, 30), M(44, 28), L(47, 31)], null, INK, 1.2),
  shape([M(2, 58), L(62, 58)], null, INK, 1.4),
];

const ship: SymbolArt = [
  shape([M(2, 58), Q(8, 55, 14, 58), Q(20, 61, 26, 58), M(38, 58), Q(44, 55, 50, 58), Q(56, 61, 62, 58)], null, WATER, 1.6),
  shape([M(6, 42), L(58, 42), Q(54, 54, 40, 54), L(22, 54), Q(10, 54, 6, 42), Z], HULL, INK, 2),
  shape([M(32, 42), L(32, 6), M(58, 42), L(63, 36)], null, INK, 2),
  shape([M(20, 14), Q(32, 18, 44, 14), L(46, 34), Q(32, 38, 18, 34), Z], SAIL, INK, 1.6),
  shape([M(32, 6), L(40, 8), L(32, 10), Z], ROOF, INK, 1),
  shape([M(10, 47), L(54, 47)], null, INK, 1.1),
];

const bridge: SymbolArt = [
  shape([M(2, 50), Q(12, 47, 22, 50), Q(32, 53, 42, 50), Q(52, 47, 62, 50), L(62, 60), L(2, 60), Z], WATER, null),
  shape([M(4, 34), L(60, 34), L(60, 52), L(48, 52), Q(48, 40, 32, 40), Q(16, 40, 16, 52), L(4, 52), Z], STONE, INK, 2),
  shape([M(4, 30), L(60, 30), L(60, 34), L(4, 34), Z], WALL, INK, 1.6),
  shape([M(10, 38), L(10, 44), M(54, 38), L(54, 44), M(24, 34), L(24, 37), M(40, 34), L(40, 37)], null, INK, 1.2),
  shape([M(20, 56), Q(26, 54, 32, 56), Q(38, 58, 44, 56)], null, INK, 1),
];

const mountainTrio: SymbolArt = [
  shape([M(14, 43), L(27, 8), L(40, 43), Z], STONE_LIGHT, INK, 2),
  shape([M(27, 8), L(40, 43), L(29, 43), L(30, 30), Z], ROCK_SHADOW, null),
  shape([M(27, 51), L(43, 21), L(59, 51), Z], STONE, INK, 2),
  shape([M(43, 21), L(59, 51), L(46, 51), L(47, 40), Z], ROCK_SHADOW, null),
  shape([M(5, 58), L(19, 30), L(35, 58), Z], STONE, INK, 2),
  shape([M(19, 30), L(35, 58), L(23, 58), L(24, 48), Z], ROCK_SHADOW, null),
  shape([M(14, 43), L(27, 8), L(40, 33), M(27, 51), L(43, 21), L(59, 51), M(5, 58), L(19, 30), L(35, 58)], null, INK, 1.8),
  shape([M(10, 58), L(38, 58), M(39, 51), L(60, 51), M(48, 41), L(51, 45), M(25, 50), L(28, 54)], null, INK, 1.2),
];

const snowyPeak: SymbolArt = [
  shape([M(7, 57), L(21, 33), L(26, 19), L(37, 5), L(44, 30), L(59, 54),
    Q(54, 58, 46, 58), Q(34, 62, 22, 59), Q(15, 58, 7, 57), Z], STONE_LIGHT, null),
  shape([M(37, 5), L(44, 30), L(59, 54), Q(51, 59, 42, 59), L(35, 57), L(39, 36), Z], ROCK_SHADOW, null),
  shape([M(18, 39), L(26, 19), L(37, 5), L(44, 30), L(49, 41), L(39, 32), L(35, 39), L(30, 29), L(24, 39), L(23, 33), Z], SNOW, INK, 1.5),
  shape([M(16, 43), L(21, 33), L(26, 19), L(37, 5), L(44, 30), L(50, 43)], null, INK, 1.6),
  shape([M(18, 50), L(23, 44), M(43, 45), L(47, 51), M(41, 52), L(44, 55)], null, ROCK_SHADOW, 1),
];

const hill: SymbolArt = [
  shape([M(5, 56), Q(12, 46, 17, 35), Q(29, 15, 42, 33), Q(48, 43, 59, 56), Z], STONE, INK, 2),
  shape([M(34, 27), Q(45, 28, 49, 43), L(59, 56), L(39, 56), Q(43, 43, 34, 27), Z], ROCK_SHADOW, null),
  shape([M(5, 56), Q(12, 46, 17, 35), Q(29, 15, 42, 33), Q(48, 43, 59, 56), M(3, 57), Q(30, 59, 61, 57)], null, INK, 1.6),
  shape([M(17, 45), Q(20, 39, 24, 37), M(43, 46), L(47, 50)], null, INK, 1.2),
];

const coniferGroup: SymbolArt = [
  shape([M(17, 36), L(17, 48), L(21, 48), L(21, 36), Z, M(44, 34), L(44, 46), L(48, 46), L(48, 34), Z], TRUNK, INK, 1.4),
  shape([M(6, 39), L(13, 27), L(9, 28), L(16, 16), L(13, 17), L(19, 6), L(25, 17), L(22, 16), L(29, 28), L(25, 27), L(32, 39), Q(19, 43, 6, 39), Z], CONIFER, INK, 1.8),
  shape([M(33, 37), L(40, 25), L(36, 26), L(43, 14), L(40, 15), L(46, 4), L(52, 15), L(49, 14), L(56, 26), L(52, 25), L(59, 37), Q(46, 41, 33, 37), Z], CONIFER_TOP, INK, 1.8),
  shape([M(29, 47), L(28, 59), L(34, 59), L(34, 47), Z], TRUNK, INK, 1.5),
  shape([M(14, 50), L(23, 35), L(18, 36), L(27, 22), L(23, 23), L(31, 10), L(39, 23), L(35, 22), L(44, 36), L(39, 35), L(48, 50), Q(31, 55, 14, 50), Z], CONIFER, INK, 2),
  shape([M(25, 43), L(28, 40), M(35, 31), L(38, 33), M(17, 29), L(20, 26), M(44, 21), L(47, 18), M(24, 59), L(39, 59)], null, INK, 1.1),
];

const deciduousGroup: SymbolArt = [
  shape([M(15, 32), L(14, 47), L(20, 47), L(19, 32), Z, M(43, 31), L(43, 45), L(49, 45), L(48, 31), Z], TRUNK, INK, 1.4),
  shape([M(5, 25), Q(1, 16, 9, 13), Q(9, 4, 19, 7), Q(28, 5, 29, 15), Q(36, 22, 28, 30), Q(24, 37, 17, 33), Q(6, 37, 5, 25), Z], FOLIAGE, INK, 1.8),
  shape([M(34, 23), Q(29, 14, 38, 11), Q(40, 3, 49, 6), Q(58, 5, 58, 15), Q(63, 24, 57, 30), Q(50, 36, 44, 32), Q(33, 34, 34, 23), Z], CONIFER_TOP, INK, 1.8),
  shape([M(27, 44), L(26, 59), L(35, 59), L(34, 44), Z], TRUNK, INK, 1.5),
  shape([M(15, 39), Q(9, 29, 19, 24), Q(20, 14, 31, 18), Q(41, 14, 45, 25), Q(55, 31, 48, 41), Q(46, 51, 35, 48), Q(27, 54, 22, 47), Q(13, 48, 15, 39), Z], FOLIAGE, INK, 2),
  shape([M(21, 39), Q(27, 44, 32, 39), M(35, 30), Q(40, 28, 43, 33), M(11, 22), Q(16, 18, 21, 22), M(43, 17), Q(48, 14, 52, 18), M(21, 59), L(40, 59)], null, INK, 1.2),
];

const deadTree: SymbolArt = [
  shape([M(22, 58), L(28, 48), L(28, 35), L(17, 27), L(10, 15), L(20, 23), L(27, 26), L(26, 13), L(31, 5), L(30, 21), L(34, 30), L(43, 22), L(47, 10), L(48, 23), L(55, 18), L(49, 28), L(36, 38), L(36, 49), L(43, 58), L(33, 54), L(29, 59), L(29, 54), Z], TRUNK, INK, 1.8),
  shape([M(19, 24), L(19, 13), M(27, 17), L(21, 9), M(43, 23), L(39, 14), M(49, 28), L(56, 29), M(28, 39), L(20, 36), L(14, 30)], null, INK, 1.6),
  shape([M(32, 39), Q(30, 49, 32, 52), M(16, 59), L(46, 59)], null, INK, 1.2),
];

// The flat trees of the README banner (docs/banner.svg): one silhouette with its trunk, drawn in a
// local frame with the base at y = 12 and the tip at y = -24, then placed into the design box.
const FLAT_CONIFER = '#62755b';
const FLAT_DECIDUOUS = '#76875a';
const FLAT_CONIFER_PATH: PathCommand[] = [
  M(0, -24), L(10, -10), L(6, -10), L(15, 3), L(4, 3), L(4, 12), L(-4, 12), L(-4, 3), L(-15, 3), L(-6, -10), L(-10, -10), Z,
];
const FLAT_DECIDUOUS_PATH: PathCommand[] = [
  M(-4, 12), L(-4, 3), Q(-16, 4, -14, -7), Q(-17, -18, -6, -21), Q(0, -28, 6, -21), Q(17, -18, 14, -7), Q(16, 4, 4, 3), L(4, 12), Z,
];
// The banner's four-tree grove, back to front, as [x, y, scale] in banner units.
const FLAT_GROVE: readonly (readonly [number, number, number])[] = [[828, 184, 1], [855, 199, 0.85], [802, 214, 0.9], [868, 225, 1]];

function placedPath(path: readonly PathCommand[], x: number, y: number, s: number): PathCommand[] {
  return path.map((command): PathCommand => {
    switch (command[0]) {
      case 'M': return ['M', x + s * command[1], y + s * command[2]];
      case 'L': return ['L', x + s * command[1], y + s * command[2]];
      case 'Q': return ['Q', x + s * command[1], y + s * command[2], x + s * command[3], y + s * command[4]];
      case 'C': return ['C', x + s * command[1], y + s * command[2], x + s * command[3], y + s * command[4], x + s * command[5], y + s * command[6]];
      default: return command;
    }
  });
}

function flatTree(path: readonly PathCommand[], fill: string): SymbolArt {
  return [shape(placedPath(path, 32, 39.2, 1.4), fill, INK, 2)];
}

function flatGrove(path: readonly PathCommand[], fill: string): SymbolArt {
  const k = 0.63;
  return FLAT_GROVE.map(([x, y, s]) => shape(placedPath(path, 32 + k * (x - 835.75), 58 - k * (237 - y), k * s), fill, INK, 1.5));
}

const flatConifer = flatTree(FLAT_CONIFER_PATH, FLAT_CONIFER);
const flatConiferGroup = flatGrove(FLAT_CONIFER_PATH, FLAT_CONIFER);
const flatDeciduous = flatTree(FLAT_DECIDUOUS_PATH, FLAT_DECIDUOUS);
const flatDeciduousGroup = flatGrove(FLAT_DECIDUOUS_PATH, FLAT_DECIDUOUS);


const hamlet: SymbolArt = [
  shape([M(25, 31), L(25, 22), L(39, 22), L(39, 31), Z], WALL_SHADE, INK, 1.5),
  shape([M(22, 23), L(32, 15), L(42, 23), Z], THATCH, INK, 1.6),
  shape([M(6, 48), L(6, 36), L(24, 36), L(24, 48), Z], WALL, INK, 1.7),
  shape([M(3, 37), L(15, 28), L(27, 37), Z], THATCH, INK, 1.8),
  shape([M(36, 58), L(36, 45), L(55, 45), L(55, 58), Z], WALL, INK, 1.7),
  shape([M(33, 46), L(45, 36), L(59, 46), Z], THATCH, INK, 1.8),
  shape([M(30, 31), L(30, 26), L(34, 26), L(34, 31), Z, M(12, 48), L(12, 41), L(17, 41), L(17, 48), Z, M(42, 58), L(42, 50), L(47, 50), L(47, 58), Z], DARK, INK, 1),
  shape([M(4, 49), L(26, 49), M(34, 59), L(58, 59), M(27, 36), Q(34, 40, 29, 47), Q(25, 52, 30, 57)], null, INK, 1.1),
];

const town: SymbolArt = [
  shape([M(8, 35), L(8, 23), L(21, 23), L(21, 35), Z, M(26, 31), L(26, 18), L(39, 18), L(39, 31), Z, M(43, 37), L(43, 25), L(56, 25), L(56, 37), Z], WALL_SHADE, INK, 1.5),
  shape([M(5, 24), L(14, 15), L(24, 24), Z, M(23, 19), L(32, 10), L(42, 19), Z, M(40, 26), L(49, 17), L(59, 26), Z], ROOF, INK, 1.6),
  shape([M(5, 55), L(5, 40), L(22, 40), L(22, 55), Z], WALL, INK, 1.8),
  shape([M(2, 41), L(13, 30), L(25, 41), Z], THATCH, INK, 1.8),
  shape([M(25, 58), L(25, 38), L(41, 38), L(41, 58), Z], WALL, INK, 1.8),
  shape([M(22, 39), L(33, 27), L(44, 39), Z], ROOF, INK, 1.8),
  shape([M(44, 56), L(44, 43), L(58, 43), L(58, 56), Z], WALL, INK, 1.6),
  shape([M(41, 44), L(51, 34), L(61, 44), Z], ROOF, INK, 1.7),
  shape([M(10, 55), L(10, 47), L(15, 47), L(15, 55), Z, M(30, 58), L(30, 49), L(35, 49), L(35, 58), Z, M(49, 56), L(49, 49), L(53, 49), L(53, 56), Z], DARK, INK, 1),
  shape([M(14, 28), L(14, 31), M(32, 22), L(32, 25), M(49, 30), L(49, 33), M(30, 43), L(35, 43), M(4, 59), L(60, 59)], null, INK, 1.2),
];

const sailingShip: SymbolArt = [
  shape([M(6, 40), L(15, 44), L(49, 42), L(59, 35), L(55, 48), Q(50, 55, 22, 54), Q(12, 52, 6, 40), Z], HULL, INK, 2),
  shape([M(22, 43), L(22, 5), M(42, 42), L(42, 11), M(55, 39), L(60, 32)], null, INK, 1.8),
  shape([M(12, 12), Q(23, 15, 31, 11), Q(38, 22, 32, 30), Q(23, 27, 12, 31), Q(16, 22, 12, 12), Z], SAIL, INK, 1.5),
  shape([M(35, 18), Q(43, 21, 50, 17), Q(56, 27, 51, 35), Q(44, 32, 35, 36), Q(39, 27, 35, 18), Z], SAIL, INK, 1.5),
  shape([M(22, 5), L(31, 7), L(22, 10), Z, M(42, 11), L(49, 13), L(42, 15), Z], ROOF, INK, 1),
  shape([M(17, 47), Q(34, 50, 51, 45), M(22, 50), L(24, 50), M(31, 50), L(33, 50), M(40, 49), L(42, 49)], null, INK, 1.2),
  shape([M(3, 58), Q(9, 54, 16, 58), Q(23, 62, 30, 58), M(37, 58), Q(43, 54, 50, 58), Q(56, 61, 61, 57)], null, WATER, 1.6),
];

const pirateShip: SymbolArt = [
  ...sailingShip.map((part) => part.fill === SAIL || part.fill === ROOF ? { ...part, fill: INK } : part),
  shape([M(19, 19), Q(19, 15, 23, 15), Q(27, 15, 27, 19), Q(27, 22, 25, 22),
    L(25, 24), L(21, 24), L(21, 22), Q(19, 22, 19, 19), Z], SAIL, null),
  shape([M(21.3, 19), L(21.9, 19), M(24.1, 19), L(24.7, 19)], null, INK, 1.2),
  shape([M(19.5, 24.5), L(26.5, 28.5), M(26.5, 24.5), L(19.5, 28.5)], null, SAIL, 1.1),
];

const bigFish: SymbolArt = [
  shape([M(29, 18), L(34, 7), Q(35, 14, 41, 16), Z], WATER, INK, 1.6),
  shape([M(18, 33), Q(20, 16, 38, 15), Q(53, 12, 59, 27), Q(61, 35, 50, 39), Q(38, 45, 24, 36), L(15, 44), L(16, 34), L(5, 26), Q(13, 22, 18, 33), Z], WATER, INK, 2),
  shape([M(24, 33), Q(41, 40, 58, 30), Q(57, 37, 48, 39), Q(35, 42, 24, 33), Z], SAIL, null),
  shape([M(35, 32), Q(28, 37, 29, 44), Q(39, 42, 42, 32)], WATER, INK, 1.5),
  shape([M(50, 23), L(52, 22), L(53, 24), L(51, 25), Z], INK, null),
  shape([M(52, 32), Q(56, 33, 59, 29), M(43, 23), Q(40, 26, 43, 29)], null, INK, 1.2),
  shape([M(5, 53), Q(15, 47, 25, 53), Q(35, 59, 45, 53), Q(53, 48, 60, 52), M(17, 59), Q(27, 55, 36, 59), M(10, 47), L(8, 43), M(49, 47), L(53, 43)], null, WATER, 1.8),
];

const whirlpool: SymbolArt = [
  shape([M(59, 28), Q(63, 42, 48, 50), Q(30, 60, 12, 49), Q(1, 43, 5, 29), Q(10, 14, 31, 14), Q(52, 12, 59, 28), Z], WATER, INK, 1.8),
  shape([M(56, 25), Q(44, 14, 24, 20), Q(6, 25, 10, 38), Q(14, 51, 35, 49), Q(56, 47, 54, 34), Q(52, 24, 34, 26), Q(18, 27, 19, 36), Q(20, 44, 35, 41), Q(46, 39, 41, 33), Q(36, 29, 30, 34), Q(28, 38, 34, 36)], null, INK, 1.6),
  shape([M(12, 28), Q(15, 23, 23, 22), M(30, 19), Q(42, 17, 49, 22), M(15, 43), Q(21, 48, 31, 47), M(44, 46), Q(51, 43, 51, 38), M(22, 32), Q(27, 27, 35, 28), M(25, 39), Q(30, 41, 36, 38)], null, SAIL, 2),
  shape([M(3, 19), Q(9, 15, 15, 17), M(48, 56), Q(56, 55, 61, 49), M(6, 54), Q(10, 58, 17, 58)], null, WATER, 1.5),
];

const jungleTree: SymbolArt = [
  shape([M(25, 58), Q(31, 43, 28, 27), L(36, 27), Q(33, 45, 42, 58), L(33, 55), L(29, 59), Z], TRUNK, INK, 1.5),
  shape([M(5, 28), Q(3, 14, 19, 16), Q(24, 2, 36, 12), Q(53, 6, 59, 24), Q(47, 19, 42, 29), Q(35, 18, 30, 30), Q(18, 20, 5, 28), Z], FOLIAGE, INK, 1.8),
  shape([M(8, 24), Q(17, 24, 13, 43), Q(25, 35, 25, 23), M(35, 22), Q(34, 41, 43, 44), Q(38, 29, 47, 24)], CONIFER, INK, 1.3),
  shape([M(30, 35), Q(35, 41, 31, 50), M(18, 58), L(46, 58)], null, INK, 1.2),
];

const palmTree: SymbolArt = [
  shape([M(23, 58), Q(36, 42, 31, 20), L(36, 20), Q(42, 41, 32, 58), Z], TRUNK, INK, 1.6),
  shape([M(33, 21), Q(13, 8, 5, 30), Q(18, 21, 29, 24), Q(15, 26, 17, 43), Q(26, 30, 34, 24), Q(43, 30, 52, 40), Q(53, 25, 37, 22), Q(50, 20, 60, 26), Q(55, 9, 36, 18), Q(35, 6, 23, 5), Q(33, 13, 33, 21), Z], CONIFER_TOP, INK, 1.6),
  shape([M(32, 34), L(37, 35), M(31, 43), L(36, 44), M(28, 51), L(33, 53), M(18, 59), L(40, 59)], null, INK, 1.1),
];

const bush: SymbolArt = [
  shape([M(10, 56), Q(30, 51, 54, 56), Q(36, 61, 10, 56), Z], INK, null),
  shape([M(7, 48), Q(2, 37, 15, 36), Q(14, 25, 27, 30), Q(36, 20, 43, 32), Q(56, 27, 57, 40), Q(63, 48, 53, 53), Q(29, 59, 7, 48), Z], CONIFER, INK, 1.8),
  shape([M(10, 47), Q(8, 39, 21, 40), Q(24, 29, 34, 36), Q(45, 28, 48, 42), Q(58, 42, 53, 51), Q(41, 58, 31, 52), Q(18, 57, 10, 47), Z], FOLIAGE, INK, 1.4),
  shape([M(16, 47), Q(19, 41, 24, 44), L(20, 48), M(30, 46), Q(28, 39, 34, 39), M(39, 48), Q(40, 40, 46, 43), L(43, 47)], null, INK, 1.2),
];

const desertBush: SymbolArt = [
  shape([M(20, 55), L(10, 39), L(23, 46), L(18, 24), L(29, 42), L(32, 17), L(36, 42), L(48, 26), L(42, 48), L(57, 39), L(46, 56), Z], THATCH, INK, 1.6),
  shape([M(31, 57), L(32, 35), M(32, 52), L(23, 39), M(34, 52), L(45, 41), M(12, 59), Q(31, 56, 53, 59)], null, INK, 1.2),
];

const oasis: SymbolArt = [
  shape([M(5, 47), Q(10, 34, 32, 36), Q(57, 33, 60, 47), Q(58, 60, 31, 59), Q(7, 59, 5, 47), Z], CANVAS, INK, 1.5),
  shape([M(13, 47), Q(21, 39, 39, 42), Q(57, 43, 49, 51), Q(27, 59, 13, 47), Z], WATER, INK, 1.2),
  shape([M(15, 45), Q(22, 30, 18, 16), L(22, 16), Q(27, 33, 20, 46), Z, M(45, 43), Q(41, 31, 46, 23), L(49, 23), Q(45, 33, 50, 43), Z], TRUNK, INK, 1.2),
  shape([M(20, 18), Q(5, 7, 3, 25), Q(11, 18, 18, 21), L(12, 32), Q(23, 28, 22, 20), Q(31, 20, 37, 27), Q(35, 10, 22, 16), L(25, 7), Q(17, 9, 20, 18), Z, M(47, 24), Q(35, 15, 33, 31), L(44, 27), L(40, 36), Q(50, 31, 49, 26), L(61, 31), Q(59, 18, 49, 22), L(51, 15), Z], CONIFER_TOP, INK, 1.3),
];

const fog: SymbolArt = [
  { ...shape([M(0, 0), L(1, 0), L(1, 1), L(0, 1), Z], '#b8c2ca', null), opacity: 0.38, feather: { x: 2, y: 16, width: 58, height: 22 } },
  { ...shape([M(0, 0), L(1, 0), L(1, 1), L(0, 1), Z], '#d2d9dc', null), opacity: 0.34, feather: { x: 8, y: 26, width: 54, height: 20 } },
  { ...shape([M(0, 0), L(1, 0), L(1, 1), L(0, 1), Z], '#b8c2ca', null), opacity: 0.32, feather: { x: 3, y: 36, width: 54, height: 20 } },
];

const cloud: SymbolArt = [
  shape([M(12, 47), Q(1, 44, 5, 33), Q(7, 25, 17, 27), Q(14, 12, 28, 12), Q(39, 7, 44, 23), Q(57, 19, 58, 32), Q(63, 42, 54, 47), Q(35, 53, 12, 47), Z], SNOW, INK, 1.8),
  shape([M(12, 40), Q(20, 46, 28, 41), Q(40, 48, 52, 40), M(18, 27), Q(24, 27, 25, 33), M(38, 24), Q(43, 22, 46, 28)], null, INK, 1.2),
];

function settlementBuilding(x: number, y: number, w: number, h = 8, pitch = 5): SymbolArt {
  const front = Math.round(w * 0.6);
  const depth = Math.round(w * 0.35);
  const back = depth * 0.5;
  const eave = y - h;
  const ridge = eave - pitch;
  return [
    shape([M(x, y), L(x, eave), L(x + front, eave), L(x + front, y), Z], WALL, INK, 0.9),
    shape([M(x + front, y), L(x + front + depth, y - back), L(x + front + depth, eave - back), L(x + front, eave), Z], WALL_SHADE, INK, 0.9),
    shape([M(x - 1, eave), L(x + front / 2, ridge), L(x + front + 1, eave), Z], ROOF, INK, 1),
    shape([M(x + front / 2, ridge), L(x + front / 2 + depth, ridge - back), L(x + front + depth + 1, eave - back), L(x + front + 1, eave), Z], ROOF, INK, 1),
    shape([M(x + front * 0.35, y), L(x + front * 0.35, y - 4), L(x + front * 0.65, y - 4), L(x + front * 0.65, y), M(x + front + depth / 2, eave + 2), L(x + front + depth / 2, eave + 4)], null, INK, 1),
  ];
}

const walledTown: SymbolArt = [
  shape([M(5, 39), Q(4, 25, 30, 25), Q(58, 25, 59, 39), L(56, 45), Q(33, 33, 8, 46), Z], STONE, INK, 1.2),
  ...settlementBuilding(12, 39, 13),
  ...settlementBuilding(29, 34, 12, 10),
  ...settlementBuilding(42, 42, 12),
  ...settlementBuilding(22, 46, 13),
  shape([M(4, 41), Q(31, 55, 60, 41), L(60, 50), Q(32, 64, 4, 50), Z], STONE, INK, 1.4),
  shape([M(5, 44), Q(31, 58, 59, 44), M(10, 48), L(14, 50), M(20, 52), L(24, 53), M(43, 52), L(48, 50), M(53, 47), L(56, 46)], null, INK, 0.8),
  ...settlementBuilding(27, 59, 12, 16, 7),
  shape([M(29, 59), L(29, 53), Q(31, 49, 33, 53), L(33, 59), Z], DARK, INK, 0.8),
];

const castleTown: SymbolArt = [
  shape([M(4, 54), Q(12, 35, 29, 29), Q(44, 27, 59, 51), L(60, 57), Q(30, 62, 4, 54), Z], STONE, INK, 1.2),
  shape([M(12, 46), Q(23, 41, 28, 37), M(42, 39), L(50, 47), M(28, 43), Q(36, 45, 37, 53)], null, INK, 0.8),
  ...settlementBuilding(23, 34, 22, 18, 7),
  ...settlementBuilding(13, 37, 10, 19, 9),
  ...settlementBuilding(43, 37, 10, 19, 9),
  shape([M(28, 26), L(28, 29), M(34, 25), L(34, 28), M(31, 12), L(31, 3), L(39, 5), L(31, 7)], null, INK, 1),
  ...settlementBuilding(5, 53, 14),
  ...settlementBuilding(21, 58, 15, 9),
  ...settlementBuilding(43, 56, 15),
];

const cathedralCity: SymbolArt = [
  ...settlementBuilding(4, 39, 11),
  ...settlementBuilding(47, 37, 12),
  ...settlementBuilding(13, 30, 10, 12, 7),
  ...settlementBuilding(42, 29, 9, 13, 7),
  ...settlementBuilding(22, 44, 24, 17, 10),
  ...settlementBuilding(27, 32, 10, 17, 12),
  shape([M(31, 5), L(31, 1), M(29, 3), L(33, 3), M(28, 27), L(28, 30)], null, INK, 0.9),
  shape([M(25, 44), L(25, 37), Q(29, 31, 33, 37), L(33, 44), Z], STONE, INK, 1),
  shape([M(29, 36), L(29, 43), M(26, 38), L(32, 38)], null, INK, 0.8),
  ...settlementBuilding(2, 52, 13),
  ...settlementBuilding(15, 57, 13),
  ...settlementBuilding(32, 60, 13),
  ...settlementBuilding(48, 54, 13, 9),
];

const marketTown: SymbolArt = [
  shape([M(8, 44), L(31, 28), L(58, 43), L(34, 59), Z], STONE, INK, 1),
  ...settlementBuilding(7, 33, 13),
  ...settlementBuilding(22, 29, 13),
  ...settlementBuilding(40, 35, 14),
  ...settlementBuilding(49, 47, 12),
  ...settlementBuilding(4, 47, 12),
  shape([M(20, 44), L(31, 37), L(45, 44), L(33, 52), Z], WALL, INK, 0.8),
  shape([M(23, 44), L(40, 44), M(28, 41), L(37, 48), M(28, 48), L(37, 41)], null, STONE_LIGHT, 0.8),
  ...settlementBuilding(30, 37, 9, 17, 7),
  ...settlementBuilding(14, 58, 14),
  ...settlementBuilding(41, 59, 15),
  shape([M(8, 37), L(18, 37), L(18, 41), L(8, 41), Z, M(45, 48), L(55, 48), L(55, 51), L(45, 51), Z], CANVAS, INK, 0.8),
];

const manor: SymbolArt = [
  shape([M(5, 48), L(30, 35), L(60, 48), L(38, 60), Z], STONE, INK, 0.9),
  ...settlementBuilding(4, 43, 15, 9),
  ...settlementBuilding(44, 44, 15, 8),
  ...settlementBuilding(17, 48, 32, 19, 9),
  shape([M(23, 20), L(23, 12), L(27, 12), L(27, 19), M(40, 17), L(40, 11), L(43, 11), L(43, 19)], STONE, INK, 1),
  shape([M(20, 33), L(24, 33), L(24, 37), L(20, 37), Z, M(29, 32), L(33, 32), L(33, 36), L(29, 36), Z, M(40, 30), L(43, 29), L(43, 33), L(40, 34), Z], STONE, INK, 0.8),
  shape([M(25, 48), L(25, 41), Q(28, 37, 31, 41), L(31, 48), Z], DARK, INK, 0.9),
  shape([M(4, 49), L(23, 58), M(4, 53), L(23, 62), M(37, 60), L(60, 49), M(37, 56), L(60, 45), M(5, 48), L(5, 55), M(13, 52), L(13, 59), M(22, 56), L(22, 63), M(38, 55), L(38, 62), M(49, 50), L(49, 57), M(59, 45), L(59, 52)], null, INK, 1),
];

function timberHouse(x: number, y: number, walls: number, roof: number, roofColor = ROOF): SymbolArt {
  const eave = y - walls;
  const ridge = eave - roof;
  return [
    shape([M(x, y), L(x, eave), L(x + 6, ridge), L(x + 12, eave), L(x + 12, y), Z], WALL, INK, 0.9),
    shape([M(x + 12, y), L(x + 20, y - 4), L(x + 20, eave - 4), L(x + 12, eave), Z], WALL_SHADE, INK, 0.9),
    { ...shape([M(x - 1, eave + 1), L(x + 6, ridge), L(x + 14, ridge - 4), L(x + 21, eave - 4),
      L(x + 12, eave + 1), L(x + 6, ridge + 2), Z], roofColor, INK, 1), tintInParchment: true },
    shape([M(x + 9, ridge + 4), L(x + 17, ridge), M(x + 11, eave - 1), L(x + 19, eave - 5),
      M(x + 13, ridge - 1), L(x + 18, eave - 4)], null, INK, 0.48),
    shape([M(x, eave + 1), L(x + 12, eave + 1), M(x + 6, ridge + 3), L(x + 6, eave + 1),
      M(x + 1, eave + 6), L(x + 5, eave + 1), M(x + 11, eave + 6), L(x + 8, eave + 1)],
      null, INK, 0.76),
    shape([M(x + 4, y), L(x + 4, y - 4), Q(x + 6, y - 7, x + 8, y - 4), L(x + 8, y), Z],
      PIER_BEAM, INK, 0.55),
    { ...shape([M(x + 14, eave + 2), L(x + 16, eave + 1), L(x + 16, eave + 4),
      L(x + 14, eave + 5), Z], LANTERN_GOLD, INK, 0.48), tintInParchment: true },
  ];
}

const harbourTown: SymbolArt = [
  // The waterfront steps down from the houses through a broken stone wall into the docks.
  shape([M(1, 49), L(7, 42), L(16, 43), L(22, 50), L(35, 54), L(32, 60), L(15, 58),
    L(11, 55), L(4, 55), Z], QUAY_FACE, INK, 0.8),
  shape([M(5, 53), L(10, 46), M(13, 57), L(17, 49), M(24, 58), L(27, 54)], null, INK, 0.65),
  shape([M(4, 40), L(12, 35), L(24, 34), L(41, 28), L(53, 28), L(61, 34), L(59, 41),
    L(46, 45), L(37, 46), L(30, 52), L(19, 50), L(11, 45), L(5, 44), Z], QUAY_STONE, INK, 0.9),
  shape([M(5, 44), L(11, 45), L(19, 50), L(30, 52), L(37, 46), L(46, 45), L(59, 41),
    L(61, 34), L(61, 41), L(59, 46), L(47, 51), L(38, 51), L(31, 57), L(18, 55), L(10, 50),
    L(5, 49), Z], QUAY_FACE, INK, 0.95),
  shape([M(6, 46), L(11, 47), L(19, 52), L(30, 54), M(10, 46), L(9, 49), M(15, 49),
    L(14, 52), M(24, 51), L(23, 55), M(28, 54), L(28, 56), M(38, 49), L(46, 48), L(58, 44),
    M(43, 46), L(43, 49), M(52, 45), L(52, 48), M(56, 42), L(56, 44)], null, INK, 0.55),
  shape([M(28, 47), L(33, 48), L(40, 54), L(35, 57), L(29, 51), Z], PIER_DECK, INK, 0.8),
  shape([M(29, 50), L(35, 51), M(31, 52), L(37, 53), M(33, 54), L(39, 55)], null, INK, 0.65),
  shape([M(37, 53), L(44, 49), L(53, 55), L(44, 61), Z, M(48, 48), L(59, 44),
    L(63, 47), L(52, 52), Z], PIER_DECK, INK, 1),
  shape([M(37, 53), L(44, 61), L(53, 55), L(53, 58), L(44, 63), L(37, 56), Z,
    M(52, 52), L(63, 47), L(63, 50), L(52, 55), Z], PIER_BEAM, INK, 0.75),
  shape([M(39, 55), L(47, 51), M(41, 57), L(49, 53), M(43, 59), L(51, 54),
    M(51, 49), L(61, 45), M(38, 54), L(38, 60), M(44, 60), L(44, 64),
    M(52, 55), L(52, 61), M(54, 51), L(54, 56), M(61, 48), L(61, 54)], null, INK, 0.78),
  ...timberHouse(19, 33, 12, 9),
  ...timberHouse(5, 42, 10, 8),
  // Tapered lighthouse, lantern cage, balcony and pennant.
  shape([M(43, 41), L(46, 23), L(53, 22), L(57, 39), Q(53, 45, 43, 41), Z], WALL, INK, 1),
  shape([M(52, 23), L(53, 22), L(57, 39), Q(56, 42, 52, 43), Z], WALL_SHADE, INK, 0.6),
  shape([M(46, 29), L(54, 28), M(45, 34), L(55, 33), M(44, 38), L(56, 37),
    M(49, 29), L(49, 32), M(50, 34), L(50, 37)], null, INK, 0.52),
  shape([M(43, 20), L(55, 18), L(56, 21), Q(53, 25, 44, 24), Z], QUAY_FACE, INK, 0.85),
  { ...shape([M(45, 20), L(45, 13), L(53, 12), L(54, 19), Q(49, 21, 45, 20), Z],
    LANTERN_GOLD, INK, 0.85), tintInParchment: true },
  shape([M(48, 14), L(48, 20), M(51, 13), L(51, 19), M(44, 21), L(55, 20)], null, INK, 0.65),
  { ...shape([M(43, 14), L(49, 6), L(56, 12), Q(50, 15, 43, 14), Z], HARBOUR_BLUE, INK, 1),
    tintInParchment: true },
  shape([M(49, 6), L(49, 1)], null, INK, 0.85),
  { ...shape([M(49, 1), Q(53, 1, 56, 4), L(59, 3), Q(57, 7, 53, 5), L(49, 4), Z],
    HARBOUR_BLUE, INK, 0.65), tintInParchment: true },
  ...timberHouse(25, 46, 10, 8),
  // Pennant on the market house, cargo by the steps and a moored skiff.
  { ...shape([M(30, 39), L(35, 38), L(35, 44), L(32, 47), L(30, 45), Z], HARBOUR_BLUE, INK, 0.58),
    tintInParchment: true },
  shape([M(32.4, 39.9), L(33, 41.2), L(34, 41), L(33, 42.5), L(33, 44), L(31.9, 44.2),
    L(31.9, 42.7), L(31, 41.5), L(32, 41.6), Z], SAIL, null),
  shape([M(50, 46), L(53, 44), L(56, 45), L(56, 48), L(53, 50), L(50, 49), Z,
    M(18, 45), Q(20, 43, 22, 45), L(22, 48), Q(20, 50, 18, 48), Z], PIER_DECK, INK, 0.66),
  shape([M(52, 59), Q(58, 60, 63, 55), L(62, 60), Q(57, 64, 54, 62), Z], PIER_BEAM, INK, 0.85),
  shape([M(55, 60), Q(58, 61, 62, 57), M(57, 59), L(58, 61)], null, PIER_DECK, 0.65),
  shape([M(2, 57), Q(6, 55, 10, 57), M(14, 61), Q(19, 59, 24, 61),
    M(29, 62), Q(32, 61, 35, 62), M(53, 64), Q(58, 64, 62, 62)], null, WATER, 0.8),
];

const stoneCottages: SymbolArt = [
  shape([M(13, 30), L(13, 22), L(16.5, 21), L(17, 29), Z,
    M(43, 18), L(43, 7), L(47, 6), L(47, 17), Z], STONE, INK, .9),
  shape([M(12, 22), L(13, 20.5), L(17, 20), L(17, 22), Z,
    M(42, 7), L(43, 5), L(47, 4.5), L(48, 6.5), Z], WALL_SHADE, INK, .76),
  ...timberHouse(7, 51, 11, 9, ISO_SLATE.shade),
  ...timberHouse(32, 49, 17, 14, ISO_SLATE.shade),
  { ...shape([M(9, 44), L(12, 44), L(12, 48), L(9, 48), Z,
    M(33, 42), L(36, 42), L(36, 46), L(33, 46), Z], LANTERN_GOLD, INK, .55), tintInParchment: true },
  shape([M(8, 41), L(12, 41), M(9, 49), L(12, 49), M(35, 38), L(38, 38),
    M(33, 47.5), L(36, 47.5), M(44, 44), L(48, 42)], null, STONE_LIGHT, .65),
  shape([M(2, 45), L(9, 42), L(12, 44), L(5, 47), Z], PIER_DECK, INK, .7),
  shape([M(4, 47), L(4, 53), M(10, 45.5), L(10, 50.5), M(5, 50), L(8, 49), M(5, 51.5), L(8, 50.5)],
    null, PIER_BEAM, .8),
  shape([M(45, 50), L(49, 48), L(53, 50), L(53, 54), L(49, 56), L(45, 54), Z,
    M(54, 46), Q(57, 43, 59, 46), L(59, 51), Q(57, 53, 54, 51), Z], PIER_DECK, INK, .75),
  shape([M(46, 50.5), L(49, 52), L(53, 50), M(49, 52), L(49, 56), M(54, 48), L(59, 48)], null, PIER_BEAM, .68),
  shape([M(23, 55), Q(25, 53, 29, 55), Q(27, 57, 23, 55), Z,
    M(28, 59), Q(31, 57, 34, 59), Q(31, 61, 28, 59), Z,
    M(38, 54), Q(40, 52, 43, 54), Q(41, 56, 38, 54), Z,
    M(37, 58), Q(40, 56, 44, 58), Q(42, 60, 37, 58), Z], STONE, null),
  shape([M(4, 55), L(6, 52), L(9, 53), L(10, 56), Z, M(54, 55), L(56, 52), L(60, 53), L(61, 56), Z],
    STONE_LIGHT, INK, .65),
  shape([M(14, 55), Q(13, 52, 12, 52), M(14, 55), L(15, 52), M(50, 56), L(52, 53),
    M(59, 57), L(61, 54)], null, CONIFER, .7),
];

function townTurret(x: number, y: number): SymbolArt {
  return [
    shape([M(x - 4, y - 10), L(x + 4, y - 10), L(x + 4.5, y), Q(x, y + 2, x - 4.5, y), Z], WALL, INK, .93),
    shape([M(x - 4.5, y - 10), L(x - 4.5, y - 13), L(x - 2.5, y - 13), L(x - 2.5, y - 11.5),
      L(x - .5, y - 11.5), L(x - .5, y - 13), L(x + 1.5, y - 13), L(x + 1.5, y - 11.5),
      L(x + 3, y - 11.5), L(x + 3, y - 13), L(x + 4.5, y - 13), L(x + 4.5, y - 10),
      Q(x, y - 8.5, x - 4.5, y - 10), Z], STONE, INK, .7),
    shape([M(x, y - 7), L(x, y - 5), M(x - 3.5, y - 3), Q(x, y - 2, x + 3.5, y - 3)], null, INK, .61),
  ];
}

const roundWalledTown: SymbolArt = [
  shape([M(4, 40), Q(3, 18, 30, 13), Q(56, 15, 60, 35), Q(62, 53, 32, 57),
    Q(7, 54, 4, 40), Z], QUAY_STONE, INK, 1.1),
  shape([M(5, 36), Q(5, 17, 30, 12), Q(55, 14, 59, 33), L(55, 35),
    Q(51, 18, 30, 17), Q(11, 20, 9, 38), Z], STONE_LIGHT, INK, .9),
  ...townTurret(9, 35),
  ...townTurret(54, 34),
  ...townTurret(31, 24),
  { ...shape([M(26.5, 11), L(31, 4.5), L(35.5, 11), Z], ISO_SLATE.shade, INK, .82), tintInParchment: true },
  shape([M(31, 5), L(31, 1.5)], null, INK, .8),
  { ...shape([M(31, 2), Q(34, 1, 38, 4), Q(35, 5, 31, 4.5), Z], HARBOUR_BLUE, INK, .66),
    tintInParchment: true },
  ...settlementBuilding(12, 33, 9, 6, 4),
  ...settlementBuilding(22, 30, 8, 6, 4),
  ...settlementBuilding(36, 31, 10, 7, 4),
  ...settlementBuilding(45, 37, 9, 7, 5),
  ...settlementBuilding(11, 44, 10, 7, 4),
  ...settlementBuilding(41, 44, 10, 6, 3.5),
  shape([M(23, 37), Q(28, 33, 34, 36), Q(37, 38, 32, 41), Q(26, 42, 23, 39), Z],
    STONE, INK, .75),
  shape([M(26, 37), Q(30, 35, 34, 37), Q(33, 40, 27, 39), Z], WATER, INK, .58),
  shape([M(30, 38), L(30, 33)], null, INK, .82),
  shape([M(32, 59), L(36, 59), L(44, 63), L(38, 63), Z], QUAY_STONE, null),
  // Two curved wall sections leave the arched gate as the lowest entrance.
  shape([M(4, 35), Q(6, 46, 24, 49), L(24, 56), Q(7, 54, 4, 43), Z,
    M(42, 48), Q(56, 45, 60, 35), L(60, 42), Q(57, 52, 42, 55), Z], WALL_SHADE, INK, 1.05),
  shape([M(4, 35), L(7, 38), L(7, 40), L(11, 43), L(11, 41), L(14, 43), L(14, 45),
    L(18, 47), L(18, 45), L(21, 46), L(21, 48), L(24, 49),
    M(42, 48), L(46, 46), L(46, 44), L(49, 43), L(49, 45), L(53, 42),
    L(53, 40), L(56, 38), L(56, 40), L(60, 35)], null, INK, .91),
  shape([M(5, 42), Q(8, 49, 24, 53), M(9, 44), L(9, 49), M(15, 48), L(15, 53),
    M(42, 52), Q(55, 49, 59, 41), M(49, 49), L(49, 53), M(55, 45), L(55, 49)], null, INK, .58),
  shape([M(25, 57), L(25, 46), L(41, 45), L(41, 56), L(36, 58), L(36, 53),
    Q(34, 48, 31, 53), L(31, 58), Z], WALL, INK, .95),
  ...townTurret(23, 57),
  ...townTurret(43, 56),
  { ...shape([M(21, 48), L(25, 48), L(25, 52), L(23, 54), L(21, 52), Z,
    M(41, 47), L(45, 47), L(45, 51), L(43, 53), L(41, 51), Z], HARBOUR_BLUE, INK, .55),
    tintInParchment: true },
];

const stoneWatchtower: SymbolArt = [
  shape([M(12, 59), L(17, 53), L(22, 55), L(25, 60), Z,
    M(41, 59), L(45, 54), L(51, 55), L(54, 60), Z], STONE_LIGHT, INK, .9),
  shape([M(20, 58), L(23.5, 33), L(24, 25), L(40, 25), L(40.5, 34), L(45, 57),
    Q(33, 62, 20, 58), Z], WALL, INK, 1.25),
  shape([M(36, 26), L(40, 25), L(40.5, 34), L(45, 57), L(38, 59), Z], WALL_SHADE, null),
  shape([M(24, 34), Q(32, 36, 40, 33.5), M(23, 40), Q(32, 42, 41.5, 39.5),
    M(22, 46), Q(32, 48, 42.5, 45), M(21.5, 52), L(27, 53), M(37, 53), L(44, 51),
    M(27, 35), L(27, 40.5), M(36, 41), L(36, 46.5),
    M(25, 46.5), L(25, 52.5), M(40.5, 46), L(40.5, 52)], null, STONE_LIGHT, .64),
  shape([M(27, 59), L(27, 53), Q(31.5, 46.5, 36, 52.5), L(36, 59), Z], PIER_BEAM, INK, .85),
  shape([M(31, 53), L(31, 59), M(33.5, 52.5), L(33.5, 59)], null, PIER_DECK, .58),
  shape([M(30.5, 39), L(30.5, 35), Q(32, 32, 33.5, 35), L(33.5, 39), Z,
    M(28, 46), L(28, 43), Q(29, 41, 30, 43), L(30, 46), Z], DARK, INK, .67),
  shape([M(17.5, 24), L(45, 24), L(43, 29), L(39, 28), L(38, 33), L(35, 33),
    L(34, 28), L(29.5, 28), L(28.5, 32), L(25.5, 31), L(24, 27), L(21, 29), Z],
    PIER_DECK, INK, .9),
  { ...shape([M(16.5, 24), L(29.5, 8), L(33, 8), L(46.5, 24),
    Q(33, 27, 16.5, 24), Z], ISO_SLATE.shade, INK, 1.15), tintInParchment: true },
  shape([M(22, 18), Q(32, 20, 41, 18), M(19, 22), Q(32, 24, 44, 22),
    M(27, 13), Q(32, 14, 37, 13), M(30.5, 9), L(24.5, 23),
    M(32.5, 9), L(33.5, 24), M(35, 12), L(40, 23)], null, INK, .62),
  shape([M(31.5, 8), L(31.5, 1.5)], null, INK, 1),
  { ...shape([M(31.5, 2), Q(35, 1, 38, 3.5), Q(40, 5, 44, 4.5), Q(41, 8, 38, 7),
    Q(35, 5, 31.5, 5.5), Z], HARBOUR_BLUE, INK, .78), tintInParchment: true },
  shape([M(17, 59), L(19, 56), M(46, 60), L(49, 57), M(12, 61), L(9, 57),
    M(50, 60), L(53, 57)], null, CONIFER, .85),
];

const blendedPeak: SymbolArt = [
  { ...shape([M(3, 60), L(23, 24), L(31, 8), L(36, 28), Q(34, 44, 32, 60), Z], STONE, null), opacity: 0.85, fade: { from: 39, to: 60 } },
  { ...shape([M(31, 8), L(42, 26), L(61, 60), L(32, 60), Q(34, 44, 36, 28), Z], ROCK_SHADOW, null), opacity: 0.85, fade: { from: 39, to: 60 } },
  shape([M(15, 37), L(23, 24), L(31, 8), L(42, 26), L(49, 37), M(31, 8), L(36, 28), L(34, 37)], null, INK, 1.6),
  shape([M(34, 18), L(37, 23), M(37, 27), L(41, 32), M(36, 33), L(42, 38)], null, INK, 1),
  { ...shape([M(14, 42), L(17, 38), M(38, 40), L(43, 44), M(44, 41), L(48, 45)], null, INK, 1), opacity: 0.6 },
  { ...shape([M(10, 50), L(13, 47), M(37, 48), L(41, 51), M(49, 49), L(53, 52)], null, INK, 0.8), opacity: 0.28 },
  { ...shape([M(7, 56), L(9, 54), M(39, 55), L(42, 57), M(54, 55), L(56, 57)], null, INK, 0.8), opacity: 0.1 },
];

const blendedRange: SymbolArt = [
  { ...shape([M(1, 60), L(4, 43), L(17, 16), L(23, 27), L(31, 7), L(36, 29), Q(34, 45, 32, 60), Z], STONE, null), opacity: 0.85, fade: { from: 39, to: 60 } },
  { ...shape([M(31, 7), L(40, 25), L(47, 13), L(60, 43), L(63, 60), L(32, 60), Q(34, 45, 36, 29), Z], ROCK_SHADOW, null), opacity: 0.85, fade: { from: 39, to: 60 } },
  shape([M(6, 37), L(17, 16), L(23, 27), M(40, 27), L(47, 13), L(59, 37), M(17, 37), L(31, 7), L(47, 37), M(31, 7), L(36, 29), L(34, 38)], null, INK, 1.5),
  shape([M(18, 23), L(21, 28), M(34, 18), L(38, 24), M(37, 30), L(42, 35), M(49, 24), L(52, 29), M(51, 32), L(55, 37)], null, INK, 1),
  { ...shape([M(9, 44), L(13, 40), M(24, 43), L(21, 47), M(39, 42), L(44, 46), M(54, 43), L(57, 46)], null, INK, 1), opacity: 0.55 },
  { ...shape([M(6, 52), L(10, 49), M(37, 49), L(41, 52), M(53, 50), L(57, 53)], null, INK, 0.8), opacity: 0.25 },
  { ...shape([M(4, 57), L(7, 55), M(36, 55), L(39, 57), M(57, 55), L(60, 57)], null, INK, 0.8), opacity: 0.08 },
];

const foothills: SymbolArt = [
  { ...shape([M(1, 60), L(4, 46), Q(13, 22, 26, 40), Q(39, 18, 59, 46), L(63, 60), Z], STONE, null), opacity: 0.85, fade: { from: 48, to: 60 } },
  shape([M(7, 40), Q(15, 27, 26, 40), M(24, 42), Q(39, 21, 55, 41)], null, INK, 1.4),
  { ...shape([M(18, 36), L(21, 40), M(41, 33), L(45, 38), M(45, 39), L(49, 44)], null, INK, 1), opacity: 0.85 },
  { ...shape([M(21, 43), L(24, 47), M(43, 44), L(47, 48), M(51, 44), L(54, 48)], null, INK, 1), opacity: 0.6 },
  { ...shape([M(10, 50), L(8, 53), M(28, 50), L(31, 53), M(49, 50), L(52, 53)], null, INK, 0.9), opacity: 0.3 },
  { ...shape([M(18, 56), L(20, 58), M(40, 55), L(43, 58)], null, INK, 0.8), opacity: 0.1 },
];

const shadedPeak: SymbolArt = [
  { ...shape([M(2, 60), L(12, 42), L(30, 6), L(35, 27), Q(32, 44, 30, 60), Z], SAIL, null), opacity: 0.85, fade: { from: 38, to: 60 } },
  { ...shape([M(30, 6), L(53, 42), L(62, 60), L(30, 60), Q(32, 44, 35, 27), Z], ROCK_SHADOW, null), opacity: 0.85, fade: { from: 38, to: 60 } },
  shape([M(15, 36), L(30, 6), L(49, 36), M(30, 6), L(35, 27), L(32, 39)], null, INK, 1.7),
  shape([M(34, 16), L(36, 20), M(35, 23), L(40, 28), M(36, 30), L(44, 37), M(35, 36), L(41, 41)], null, INK, 1),
  { ...shape([M(14, 43), L(18, 39), M(35, 44), L(39, 47), M(44, 43), L(48, 47)], null, INK, 1), opacity: 0.55 },
  { ...shape([M(11, 51), L(15, 48), M(34, 50), L(38, 53), M(46, 50), L(50, 53)], null, INK, 0.8), opacity: 0.25 },
  { ...shape([M(7, 56), L(9, 54), M(36, 55), L(39, 57), M(53, 55), L(56, 58)], null, INK, 0.8), opacity: 0.08 },
];

const deer: SymbolArt = [
  shape([M(17, 38), L(24, 39), L(21, 49), L(23, 57), L(19, 57), L(16, 48), Z, M(39, 38), L(44, 38), L(43, 57), L(39, 57), Z], THATCH, INK, 1.3),
  shape([M(12, 32), L(5, 26), L(7, 34), L(12, 37), Q(10, 43, 16, 43), L(13, 54), L(9, 57), L(16, 57), L(22, 42), Q(31, 46, 37, 41), L(33, 53), L(35, 57), L(40, 57), L(38, 53), L(45, 33), L(50, 25), L(57, 25), L(59, 22), L(51, 18), L(47, 15), L(45, 21), L(41, 28), Q(26, 25, 12, 32), Z], CANVAS, INK, 1.7),
  shape([M(42, 29), Q(45, 34, 42, 39), L(36, 41), Q(42, 35, 42, 29), Z], SAIL, null),
  shape([M(47, 18), L(39, 17), L(41, 21), L(46, 22), Z], CANVAS, INK, 1.2),
  shape([M(48, 17), L(45, 10), L(45, 3), M(45, 10), L(39, 7), L(37, 3), M(40, 7), L(40, 3), M(49, 18), L(52, 11), L(57, 6), M(52, 11), L(51, 5), M(55, 8), L(59, 9)], null, INK, 1.5),
  shape([M(52, 21), L(53, 21), M(56, 24), L(59, 22), M(13, 35), Q(25, 30, 34, 33), M(10, 57), L(16, 57), M(35, 57), L(40, 57)], null, INK, 1.1),
];

const wolf: SymbolArt = [
  shape([M(20, 39), L(25, 40), L(21, 50), L(24, 55), L(19, 55), L(16, 49), Z, M(40, 38), L(45, 36), L(45, 54), L(39, 54), L(41, 50), Z], ROCK_SHADOW, INK, 1.3),
  shape([M(13, 33), Q(7, 32, 3, 41), L(4, 48), L(9, 44), L(16, 39), Q(23, 45, 34, 42), L(32, 51), L(36, 57), L(42, 57), L(37, 51), L(41, 43), L(49, 38), L(50, 29), L(56, 21), L(61, 15), L(57, 14), L(52, 18), L(49, 12), L(45, 22), L(39, 29), L(35, 27), L(34, 30), Q(22, 27, 13, 33), Z], STONE_LIGHT, INK, 1.7),
  shape([M(44, 25), L(49, 24), L(46, 32), L(47, 35), L(42, 33), L(43, 37), L(37, 40), Q(40, 32, 44, 25), Z], SAIL, null),
  shape([M(17, 38), L(21, 42), L(15, 51), L(13, 57), L(7, 57), L(10, 53), L(12, 44)], STONE_LIGHT, INK, 1.3),
  shape([M(48, 23), L(49, 22), M(55, 20), L(59, 17), M(47, 20), L(48, 17), M(19, 32), L(24, 34), L(27, 32), M(27, 37), L(31, 38), M(5, 44), L(9, 39)], null, INK, 1.1),
];

const brownBear: SymbolArt = [
  shape([M(15, 40), L(23, 40), L(21, 52), L(25, 56), L(15, 56), Z, M(41, 38), L(48, 38), L(48, 54), L(39, 54), Z], DARK, INK, 1.4),
  shape([M(9, 36), Q(7, 20, 22, 22), Q(33, 16, 43, 25), Q(49, 24, 53, 29), L(60, 32), L(59, 38), L(50, 40), L(47, 46), L(47, 55), L(53, 57), L(41, 58), L(37, 44), Q(29, 48, 22, 43), L(18, 50), L(19, 57), L(8, 57), L(11, 51), Z], HULL, INK, 1.8),
  shape([M(43, 27), Q(40, 18, 46, 19), Q(51, 21, 48, 28), Z], HULL, INK, 1.4),
  shape([M(48, 31), Q(53, 30, 58, 33), L(59, 37), L(51, 39), Z], CANVAS, null),
  shape([M(56, 32), L(60, 32), L(59, 35), L(56, 35), Z], INK, null),
  shape([M(50, 30), L(51, 30), M(51, 37), L(56, 37), M(44, 22), L(46, 24), M(13, 30), L(16, 27), L(18, 30), M(23, 33), L(26, 31), M(28, 40), L(31, 41), M(11, 54), L(11, 57), M(15, 54), L(15, 57), M(45, 55), L(45, 58), M(49, 55), L(49, 57)], null, INK, 1.1),
];

const polarBear: SymbolArt = [
  shape([M(16, 40), L(23, 41), L(22, 53), L(26, 56), L(15, 56), Z, M(42, 36), L(49, 35), L(49, 53), L(41, 54), Z], WALL, INK, 1.3),
  shape([M(7, 34), Q(9, 21, 22, 23), Q(32, 22, 39, 27), L(48, 23), Q(53, 23, 56, 28), L(61, 31), L(61, 35), L(52, 38), L(47, 43), L(48, 53), L(55, 57), L(42, 58), L(38, 43), Q(28, 47, 21, 42), L(16, 50), L(17, 56), L(6, 57), L(9, 51), Z], SNOW, INK, 1.8),
  shape([M(46, 25), Q(43, 19, 47, 19), Q(51, 20, 49, 25), Z], SNOW, INK, 1.2),
  shape([M(22, 39), Q(32, 42, 41, 36), L(38, 43), Q(28, 47, 21, 42), Z], SAIL, null),
  shape([M(57, 30), L(61, 31), L(61, 34), L(58, 34), Z], INK, null),
  shape([M(52, 28), L(53, 28), M(54, 36), L(58, 35), M(12, 29), Q(18, 25, 25, 28), M(10, 54), L(10, 57), M(14, 54), L(14, 56), M(45, 55), L(45, 58), M(49, 55), L(49, 58)], null, INK, 1.1),
];

const camel: SymbolArt = [
  shape([M(18, 37), L(23, 37), L(21, 56), L(16, 56), Z, M(39, 35), L(43, 36), L(42, 55), L(37, 55), Z], THATCH, INK, 1.2),
  shape([M(10, 29), L(6, 43), L(4, 45), M(6, 43), L(7, 47)], null, INK, 1.4),
  shape([M(10, 31), Q(14, 24, 21, 26), Q(24, 8, 30, 14), Q(35, 18, 37, 27), L(42, 29), L(44, 15), Q(44, 9, 50, 9), L(59, 12), L(60, 16), L(51, 18), L(49, 34), Q(47, 39, 43, 39), L(47, 53), L(52, 57), L(44, 57), L(39, 40), Q(29, 44, 22, 39), L(17, 51), L(18, 57), L(10, 57), L(13, 51), Z], CANVAS, INK, 1.6),
  shape([M(20, 25), Q(28, 29, 37, 27), L(37, 35), Q(29, 38, 21, 34), Z], ROOF, INK, 1),
  shape([M(24, 27), L(24, 34), M(29, 29), L(29, 35), M(34, 29), L(34, 35), M(21, 34), L(21, 38), M(37, 34), L(37, 38)], null, SAIL, 1.2),
  shape([M(47, 10), L(43, 6), L(43, 12), M(53, 13), L(54, 13), M(57, 16), L(60, 15), M(49, 11), L(50, 18), Q(55, 22, 59, 28), M(11, 57), L(18, 57), M(45, 57), L(52, 57)], null, INK, 1.1),
];

const beaver: SymbolArt = [
  shape([M(23, 43), Q(11, 36, 5, 43), Q(0, 51, 10, 54), Q(19, 55, 27, 47), Z], DARK, INK, 1.6),
  shape([M(6, 44), L(16, 52), M(10, 42), L(21, 49), M(5, 49), L(14, 41), M(10, 53), L(20, 44)], null, INK, 0.9),
  shape([M(21, 43), Q(15, 26, 30, 24), Q(40, 23, 45, 32), Q(53, 29, 56, 38), L(60, 40), L(57, 45), L(49, 46), L(43, 50), L(31, 51), Z], HULL, INK, 1.7),
  shape([M(44, 33), Q(41, 27, 46, 27), Q(51, 29, 48, 34), Z], HULL, INK, 1.2),
  shape([M(53, 43), L(57, 43), L(56, 48), L(53, 48), Z], SNOW, INK, 0.9),
  shape([M(24, 49), L(27, 56), L(58, 54), L(56, 48), Z], CANVAS, INK, 1.3),
  shape([M(27, 49), Q(22, 51, 27, 56), Q(33, 54, 27, 49), Z], SAIL, INK, 1),
  shape([M(29, 42), Q(39, 38, 39, 46), L(36, 50), L(30, 50), M(46, 43), L(45, 49), L(50, 49), M(51, 37), L(52, 37), M(57, 40), L(60, 40), M(33, 53), L(41, 52), M(46, 51), L(53, 51), M(24, 32), L(26, 30)], null, INK, 1.1),
];

const flyingDragon: SymbolArt = [
  { ...shape([M(12, 57), Q(32, 51, 52, 57), Q(34, 63, 12, 57), Z], INK, null), opacity: 0.14 },
  shape([M(32, 32), L(18, 6), L(3, 14), Q(10, 18, 10, 28), Q(19, 23, 22, 34), Z], FOLIAGE, INK, 1.5),
  shape([M(36, 32), L(47, 4), L(61, 13), Q(53, 17, 54, 27), Q(45, 23, 43, 35), Z], CONIFER_TOP, INK, 1.5),
  shape([M(31, 31), Q(21, 33, 19, 43), Q(14, 50, 5, 40), Q(9, 55, 21, 48), L(31, 41), Q(40, 45, 45, 32), L(50, 28), L(57, 28), L(60, 25), L(54, 20), L(49, 17), L(46, 25), L(39, 28), Z], CONIFER, INK, 1.7),
  shape([M(26, 40), Q(37, 41, 42, 29), L(46, 29), Q(43, 42, 33, 44), Z], CANVAS, null),
  shape([M(31, 39), L(29, 47), L(23, 46), L(26, 49), M(42, 35), L(48, 39), L(51, 35), L(52, 39), M(48, 20), L(47, 14), L(51, 18), M(53, 21), L(54, 22), M(54, 27), L(59, 25)], null, INK, 1.2),
  shape([M(32, 31), L(18, 6), L(10, 28), M(18, 6), L(22, 34), M(36, 31), L(47, 4), L(54, 27), M(47, 4), L(43, 35), M(24, 37), L(27, 38), M(33, 31), L(35, 34), M(37, 37), L(40, 38)], null, INK, 1),
];

const griffin: SymbolArt = [
  shape([M(17, 39), L(21, 42), L(16, 53), L(21, 56), L(13, 56), Z, M(40, 36), L(45, 37), L(43, 51), L(49, 53), L(40, 54), Z], THATCH, INK, 1.2),
  shape([M(16, 34), Q(5, 38, 6, 26), Q(7, 22, 3, 21), M(4, 21), L(2, 18), L(6, 19), L(7, 23)], null, INK, 1.8),
  shape([M(14, 32), Q(25, 25, 36, 31), L(44, 29), L(46, 37), L(39, 44), L(41, 53), L(46, 57), L(37, 57), L(33, 44), Q(25, 45, 22, 41), L(17, 50), L(17, 57), L(10, 57), L(13, 51), Q(9, 40, 14, 32), Z], CANVAS, INK, 1.6),
  shape([M(34, 34), Q(38, 22, 43, 16), Q(49, 11, 55, 18), L(53, 28), L(48, 27), L(48, 34), L(43, 32), L(41, 37), Z], SAIL, INK, 1.4),
  shape([M(54, 18), Q(64, 19, 59, 26), L(57, 23), L(53, 23), Z], FLAME, INK, 1.2),
  shape([M(26, 35), Q(14, 23, 15, 6), Q(25, 11, 35, 22), Q(40, 33, 26, 35), Z], STONE, INK, 1.5),
  shape([M(17, 11), L(26, 27), M(18, 20), L(28, 31), M(20, 28), L(29, 33), M(29, 20), L(31, 29), M(49, 19), L(50, 19), M(44, 24), L(47, 27), M(40, 30), L(44, 31), M(41, 54), L(41, 57), M(44, 54), L(45, 57)], null, INK, 1.1),
];

const eagle: SymbolArt = [
  shape([M(30, 27), Q(18, 12, 4, 9), L(3, 15), L(11, 18), L(4, 19), L(6, 24), L(16, 25), L(10, 28), L(14, 33), L(23, 32), L(27, 37), Z], HULL, INK, 1.5),
  shape([M(34, 26), Q(45, 9, 59, 5), L(61, 11), L(54, 15), L(62, 14), L(61, 20), L(52, 24), L(60, 23), L(57, 29), L(48, 30), L(50, 33), L(41, 36), L(35, 34), Z], HULL, INK, 1.5),
  shape([M(29, 34), L(24, 51), L(28, 49), L(30, 54), L(34, 51), L(37, 52), L(35, 35), Z], DARK, INK, 1.4),
  shape([M(28, 29), Q(28, 23, 33, 23), L(39, 21), L(44, 24), L(40, 29), L(37, 29), Q(38, 39, 33, 42), Q(26, 39, 28, 29), Z], THATCH, INK, 1.5),
  shape([M(31, 25), Q(37, 18, 42, 23), L(43, 27), L(37, 30), L(34, 27), L(31, 29), Z], SNOW, INK, 1.1),
  shape([M(42, 24), Q(49, 24, 46, 29), L(43, 27), Z], FLAME, INK, 1),
  shape([M(38, 24), L(39, 24), M(10, 14), L(23, 25), M(13, 22), L(24, 29), M(54, 11), L(42, 25), M(54, 21), L(43, 29), M(29, 46), L(33, 36), M(32, 38), L(29, 41), L(27, 40), M(35, 37), L(38, 40), L(40, 39)], null, INK, 1),
];

const seaSerpent: SymbolArt = [
  shape([M(17, 48), Q(9, 35, 20, 29), Q(34, 25, 35, 40), L(32, 49), L(25, 49), Q(32, 34, 23, 35), Q(17, 37, 24, 47), Z], CONIFER_TOP, INK, 1.7),
  shape([M(38, 48), Q(34, 33, 45, 31), Q(57, 29, 57, 42), L(54, 49), L(47, 49), Q(54, 36, 46, 37), Q(41, 38, 45, 47), Z], CONIFER, INK, 1.7),
  shape([M(9, 48), Q(16, 35, 12, 28), Q(5, 17, 11, 10), Q(16, 4, 23, 10), L(29, 12), L(31, 17), L(24, 20), L(18, 17), Q(16, 19, 21, 28), Q(26, 37, 18, 49), Z], FOLIAGE, INK, 1.7),
  shape([M(16, 20), Q(21, 31, 19, 39), L(14, 47), L(10, 48), Q(18, 35, 13, 26), Z], SAIL, null),
  shape([M(11, 12), L(8, 8), L(14, 9), M(15, 7), L(17, 3), L(20, 8), M(23, 13), L(24, 13), M(25, 18), L(29, 17), M(18, 30), L(21, 31), M(21, 38), L(23, 39), M(24, 30), L(25, 33), M(45, 33), L(46, 36)], null, INK, 1.1),
  shape([M(3, 49), Q(8, 44, 14, 49), Q(20, 54, 26, 49), Q(32, 44, 38, 49), Q(44, 54, 50, 49), Q(56, 45, 61, 49), M(8, 57), Q(14, 53, 20, 57), M(28, 56), Q(36, 52, 43, 56), M(49, 56), Q(54, 53, 60, 55)], null, WATER, 2),
  shape([M(6, 50), Q(11, 47, 16, 51), M(28, 50), Q(33, 47, 37, 50), M(49, 51), Q(55, 48, 59, 50)], null, SAIL, 1.1),
];

const SKETCH_LIGHT = '#ddd2b8';
const SKETCH_SHADE = '#b9ab8d';
const SKETCH_HATCH = '#7a5a3c';
const SNAKE = '#5f8c80';
const SNAKE_BACK = '#3f6559';
const SNAKE_FIN = '#8fb3a5';

const half = (value: number): number => Math.round(value * 2) / 2;

type Shoulder = 'left' | 'right' | 'none';

/**
 * One broad ink-sketched mountain: a light face, a shadow face right of a curving spine, an ink
 * ridge along the top only (the base stays open) with an asymmetric notched summit and an optional
 * slope shoulder, ink spurs running into the body, slope-parallel shadow hatches and a few lit-side ticks.
 */
function sketchedMountain(left: number, peakX: number, peakY: number, right: number, base: number, hatchCount: number, shoulder: Shoulder): SymbolShape[] {
  const rise = base - peakY;
  const summitLeft = [peakX - 2, peakY + 1.5] as const;
  const notch = [peakX + 1.5, peakY + 2] as const;
  const knob = [peakX + 3, peakY + 1] as const;
  let leftSlope: PathCommand[];
  let rightSlope: PathCommand[];
  let shoulderSpur: PathCommand[];
  if (shoulder === 'none') {
    leftSlope = [Q(half(left + (peakX - left) * 0.45), half(peakY + rise * 0.22), summitLeft[0], summitLeft[1])];
    rightSlope = [Q(half(knob[0] + (right - knob[0]) * 0.35), half(peakY + rise * 0.5), right, base)];
    shoulderSpur = [];
  } else if (shoulder === 'left') {
    const sx = half(left + (summitLeft[0] - left) * 0.5), sy = half(peakY + rise * 0.48);
    leftSlope = [
      Q(half(left + (sx - left) * 0.5), half(sy + (base - sy) * 0.42), sx, sy),
      Q(sx + 1.5, sy - 1, sx + 3, sy),
      Q(half(sx + 3 + (summitLeft[0] - sx - 3) * 0.45), half(peakY + rise * 0.18), summitLeft[0], summitLeft[1]),
    ];
    rightSlope = [Q(half(knob[0] + (right - knob[0]) * 0.35), half(peakY + rise * 0.5), right, base)];
    shoulderSpur = [M(sx + 1.5, sy), Q(sx + 2, half(sy + rise * 0.12), sx + 4, half(sy + rise * 0.22))];
  } else {
    const sx = half(knob[0] + (right - knob[0]) * 0.5), sy = half(peakY + rise * 0.5);
    leftSlope = [Q(half(left + (peakX - left) * 0.45), half(peakY + rise * 0.22), summitLeft[0], summitLeft[1])];
    rightSlope = [
      Q(half(knob[0] + (sx - 2 - knob[0]) * 0.5), half(knob[1] + (sy - knob[1]) * 0.45), sx - 2, sy),
      Q(sx - 0.5, sy - 1, sx + 1.5, sy - 0.5),
      Q(half(sx + (right - sx) * 0.5), half(sy + (base - sy) * 0.35), right, base),
    ];
    shoulderSpur = [M(sx - 0.5, sy - 0.5), Q(sx - 1.5, half(sy + rise * 0.1), sx - 3, half(sy + rise * 0.2))];
  }
  const summit = [Q(peakX - 1, peakY - 0.5, peakX, peakY), L(notch[0], notch[1]), Q(peakX + 2.5, peakY + 0.5, knob[0], knob[1])];
  const spine = [peakX + 0.5, half(peakY + rise * 0.55)] as const;
  const spineAt = (y: number) => peakX + 1 + (3 * (y - peakY)) / rise;
  const slopeX = right - knob[0], slopeY = base - knob[1], slopeLength = Math.hypot(slopeX, slopeY);
  const ux = slopeX / slopeLength, uy = slopeY / slopeLength;
  const hatches: PathCommand[] = [];
  for (let i = 0; i < hatchCount; i++) {
    const t = (i + 0.5) / hatchCount;
    const y = knob[1] + 3 + t * rise * 0.72;
    const width = (slopeX * (y - knob[1])) / slopeY * 0.75;
    const x = spineAt(y) + 1 + width * [0.08, 0.4, 0.22][i % 3];
    const length = Math.min(2 + 4 * t, (spineAt(y) + width * 0.85 - x) / ux, (base - 1.5 - y) / uy);
    hatches.push(M(half(x), half(y)), L(half(x + length * ux), half(y + length * uy)));
  }
  const spurEnd = [peakX - 8, half(peakY + rise * 0.55)] as const;
  const litTicks: PathCommand[] = [0.4, 0.7].flatMap((f) => {
    const x = summitLeft[0] + (spurEnd[0] - summitLeft[0]) * f + 2.5, y = summitLeft[1] + 1.5 + (spurEnd[1] - summitLeft[1] - 1.5) * f;
    return [M(half(x), half(y)), L(half(x - 0.8), half(y + 2))];
  });
  const ridge = [M(left, base), ...leftSlope, ...summit, ...rightSlope];
  return [
    shape([...ridge, L(peakX + 4, base), Z], SKETCH_LIGHT, null),
    shape([M(notch[0], notch[1]), Q(peakX + 2.5, peakY + 0.5, knob[0], knob[1]), ...rightSlope, L(peakX + 4, base), Q(spine[0], spine[1], notch[0], notch[1]), Z], SKETCH_SHADE, null),
    shape(ridge, null, INK, 1.2),
    shape([M(notch[0], notch[1]), Q(spine[0], half(peakY + rise * 0.35), peakX + 1.5, half(peakY + rise * 0.6))], null, INK, 0.9),
    shape([M(summitLeft[0], summitLeft[1] + 1.5), Q(peakX - 5, half(peakY + rise * 0.3), spurEnd[0], spurEnd[1]), ...shoulderSpur], null, INK, 1),
    shape([...hatches, ...litTicks], null, SKETCH_HATCH, 0.9),
  ];
}

const sketchedPeak: SymbolArt = [
  ...sketchedMountain(4, 30, 23, 60, 56, 7, 'right'),
  shape([M(1, 57), L(6, 57), M(12, 58), L(16, 58), M(46, 58), L(51, 58), M(57, 57), L(62, 57)], null, SKETCH_HATCH, 0.8),
];

const sketchedRange: SymbolArt = [
  ...sketchedMountain(2, 17, 30, 35, 55, 5, 'none'),
  ...sketchedMountain(30, 48, 26, 63, 55, 5, 'right'),
  ...sketchedMountain(9, 31, 20, 55, 57, 7, 'right'),
  shape([M(2, 58), L(7, 58), M(14, 59), L(19, 59), M(52, 58), L(57, 58)], null, SKETCH_HATCH, 0.8),
];

const sketchedRidge: SymbolArt = [
  shape([M(2, 56), Q(7, 40, 14, 36.5), Q(17, 35, 19, 36), L(20, 37.5), Q(23, 37.5, 26, 40), Q(31, 32, 37, 31.5), Q(39, 30.5, 40, 31), L(41.5, 32.5), Q(46, 32, 50, 37), Q(51.5, 39.5, 53, 40.5), Q(55, 39.5, 57, 40.5), Q(60, 45, 62, 56), Z], SKETCH_LIGHT, null),
  shape([M(20, 37.5), Q(23, 37.5, 26, 40), Q(24, 48, 27, 56), L(22, 56), Q(19, 46, 20, 37.5), Z], SKETCH_SHADE, null),
  shape([M(41.5, 32.5), Q(46, 32, 50, 37), Q(51.5, 39.5, 53, 40.5), Q(55, 39.5, 57, 40.5), Q(60, 45, 62, 56), L(44, 56), Q(40, 45, 41.5, 32.5), Z], SKETCH_SHADE, null),
  shape([M(2, 56), Q(7, 40, 14, 36.5), Q(17, 35, 19, 36), L(20, 37.5), Q(23, 37.5, 26, 40), Q(31, 32, 37, 31.5), Q(39, 30.5, 40, 31), L(41.5, 32.5), Q(46, 32, 50, 37), Q(51.5, 39.5, 53, 40.5), Q(55, 39.5, 57, 40.5), Q(60, 45, 62, 56)], null, INK, 1.2),
  shape([M(20, 37.5), Q(19.5, 42, 20.5, 46), M(41.5, 32.5), Q(40.5, 38, 41.5, 44)], null, INK, 0.9),
  shape([M(36, 33), Q(33, 37, 31, 42), M(15, 37.5), Q(12, 41, 11, 45), M(56, 41), Q(55, 44, 53, 47)], null, INK, 1),
  shape([
    M(43.5, 36), L(45, 38), M(44, 40), L(46.5, 42.5), M(47, 40), L(49, 42.5), M(44.5, 45), L(47.5, 48.5),
    M(49, 45), L(51.5, 48), M(45.5, 50), L(49, 54), M(51, 50), L(54, 53.5),
    M(21, 40), L(22.5, 42), M(21.5, 44), L(23.5, 46.5), M(22, 48.5), L(24, 51),
    M(35.5, 36.5), L(35, 38.5), M(34, 40), L(33.5, 42), M(13, 43), L(12.5, 45),
  ], null, SKETCH_HATCH, 0.9),
  shape([M(1, 57), L(6, 57), M(30, 58), L(36, 58), M(58, 57), L(63, 57)], null, SKETCH_HATCH, 0.8),
];

const seaSnake: SymbolArt = [
  shape([M(13, 30), Q(16, 41, 11, 50), L(18, 50), Q(22, 40, 20, 28), Z], SNAKE, INK, 1.4),
  shape([M(24, 50), Q(31, 30, 38, 50), L(33, 50), Q(31, 40, 29, 50), Z], SNAKE, INK, 1.4),
  shape([M(42, 50), Q(48, 34, 54, 50), L(50, 50), Q(48, 42, 46, 50), Z], SNAKE, INK, 1.4),
  shape([M(56, 50), Q(59, 44, 63, 40), Q(61, 46, 60, 50), Z], SNAKE, INK, 1.2),
  shape([M(16, 21), L(18, 15), L(20, 20), L(23, 16), L(23, 23), Z], SNAKE_FIN, INK, 1),
  shape([M(5, 27), Q(7, 21, 15, 21), Q(22, 21, 21, 28), Q(18, 32, 12, 31), Q(6, 31, 5, 27), Z], SNAKE, INK, 1.4),
  shape([M(19, 32), Q(20, 41, 17, 48), M(26, 46), Q(31, 36, 36, 46), M(44, 46), Q(48, 38, 52, 46), M(57, 48), Q(59, 45, 61, 43)], null, SNAKE_BACK, 1.2),
  shape([M(10, 24), Q(11, 23, 12, 24), Q(11, 25, 10, 24), Z], INK, INK, 1),
  shape([M(5, 28), L(11, 29), M(15, 25), L(18, 24)], null, INK, 0.9),
  shape([M(2, 52), Q(7, 49, 12, 52), M(17, 53), Q(22, 50, 27, 53), M(35, 53), Q(40, 50, 45, 53), M(52, 53), Q(57, 50, 62, 53), M(8, 57), Q(13, 55, 18, 57), M(40, 57), Q(45, 55, 50, 57)], null, WATER, 1.3),
];

const CHESTNUT = '#a0603a';
const CHESTNUT_SHADE = '#74452a';
const CHESTNUT_MANE = '#3d2a1c';
const LIGHT_CHESTNUT = '#bb7d52';
const BAY = '#8a5a3b';
const BAY_SHADE = '#5e3c26';
const BAY_MANE = '#2f2219';
const GREY_COAT = '#bcb6aa';
const GREY_SHADE = '#8e877a';
const GREY_MANE = '#5a544c';

interface HorseCoat {
  readonly coat: string;
  readonly shade: string;
  readonly mane: string;
}

/** A standing horse facing right (left when mirrored), drawn at design scale and placed at (x, y) scaled by s. */
function horseFigure(x: number, y: number, s: number, { coat, shade, mane }: HorseCoat, mirrored = false): SymbolShape[] {
  // Two decimals keep the scaled herd exact in palette thumbnails.
  const at = (path: PathCommand[]) => placedPath(mirrored ? mirroredPath(path) : path, x, y, s)
    .map((command) => command.map((value) => typeof value === 'number' ? Math.round(value * 100) / 100 : value) as unknown as PathCommand);
  const w = (width: number) => Math.max(0.6, Math.round(width * s * 10) / 10);
  return [
    shape(at([M(37, 40), L(41, 40), L(41, 47), L(39.5, 53), L(40, 56), L(36.5, 56), L(36.5, 53), L(37, 47), Z, M(25, 40), L(29, 41), L(29, 48), L(31, 56), L(27.5, 56), L(26, 49), Z]), shade, INK, w(1.3)),
    shape(at([M(16, 29), Q(8, 27, 5, 35), Q(2, 44, 5, 53), L(7, 49), L(8.5, 54), L(10, 48), Q(10, 40, 17, 33), Z]), mane, INK, w(1.3)),
    shape(at([
      M(16, 28), Q(28, 24, 40, 28), Q(42, 17, 49, 10), L(48.5, 6), L(51.5, 9), Q(57, 13, 61, 21), Q(62, 25, 58, 25),
      L(54, 23.5), Q(50, 25, 49, 29), Q(50, 34, 48, 39), L(47.5, 46), L(48, 53), L(50, 56), L(50, 57), L(45, 57), L(45, 53),
      L(44, 46), L(43, 41), Q(33, 44, 25, 41), Q(25, 44, 23, 46), L(22, 53), L(24, 56), L(24, 57), L(19, 57), L(19, 53), L(18.5, 48),
      L(15, 43), Q(11, 35, 16, 28), Z,
    ]), coat, INK, w(1.7)),
    shape(at([M(47, 8), L(46.5, 4.5), L(49.5, 8), Z]), coat, INK, w(1.1)),
    shape(at([M(49, 10), Q(42, 12, 38, 22), L(39, 26), L(40.5, 23), L(41, 28), L(43, 23), Q(45, 16, 50, 11), Z]), mane, INK, w(1.1)),
    shape(at([M(55, 13), L(59.5, 20), L(58.5, 21), L(54.5, 14), Z]), SAIL, null),
    shape(at([M(54, 15.5), L(55, 15.5), M(59.5, 22.5), L(60.5, 22), M(50, 10), L(53, 14), M(43, 30), Q(46, 35, 44, 39), M(19, 32), Q(24, 35, 23, 40), M(45, 55), L(50, 55), M(19, 55), L(24, 55)]), null, INK, w(1.1)),
  ];
}

function mirroredPath(path: readonly PathCommand[]): PathCommand[] {
  return path.map((command): PathCommand => {
    switch (command[0]) {
      case 'M': return ['M', 64 - command[1], command[2]];
      case 'L': return ['L', 64 - command[1], command[2]];
      case 'Q': return ['Q', 64 - command[1], command[2], 64 - command[3], command[4]];
      default: return command;
    }
  });
}

const horse: SymbolArt = [
  ...horseFigure(0, 0, 1, { coat: CHESTNUT, shade: CHESTNUT_SHADE, mane: CHESTNUT_MANE }),
  shape([M(16, 57), L(26, 57), M(43, 57), L(52, 57)], null, INK, 1.1),
];

const horseHerd: SymbolArt = [
  ...horseFigure(-1, 13, 0.55, { coat: GREY_COAT, shade: GREY_SHADE, mane: GREY_MANE }, true),
  ...horseFigure(28, 11, 0.55, { coat: LIGHT_CHESTNUT, shade: CHESTNUT, mane: CHESTNUT_MANE }),
  ...horseFigure(5, 18.2, 0.68, { coat: BAY, shade: BAY_SHADE, mane: BAY_MANE }),
  shape([M(15, 57), L(22, 57), M(34, 57), L(41, 57)], null, INK, 0.9),
];

const wheel = (cx: number, cy: number, r: number): PathCommand[] => [
  M(cx - r, cy), Q(cx - r, cy - r, cx, cy - r), Q(cx + r, cy - r, cx + r, cy), Q(cx + r, cy + r, cx, cy + r), Q(cx - r, cy + r, cx - r, cy), Z,
];

const mine: SymbolArt = [
  shape([M(2, 58), Q(4, 42, 13, 34), Q(20, 20, 33, 21), Q(47, 20, 53, 33), Q(61, 42, 62, 58), Z], STONE_LIGHT, INK, 2),
  shape([M(53, 33), Q(61, 42, 62, 58), L(50, 58), Q(54, 45, 53, 33), Z], ROCK_SHADOW, null),
  shape([M(14, 58), L(14, 36), L(30, 36), L(30, 58), Z], INK, INK, 1.4),
  shape([M(19, 56), L(21, 44), M(25, 56), L(23, 44)], null, STONE, 0.9),
  shape([M(10, 58), L(10, 35), L(14, 35), L(14, 58), Z, M(30, 58), L(30, 35), L(34, 35), L(34, 58), Z], TRUNK, INK, 1.3),
  shape([M(7, 30), L(37, 29), L(37, 35), L(7, 35.5), Z], TRUNK, INK, 1.4),
  shape([M(11, 32.5), L(19, 32.3), M(24, 32), L(33, 31.8), M(12, 40), L(12, 44), M(32, 47), L(32, 52)], null, INK, 0.9),
  shape([M(36.5, 57), L(40.5, 41), M(36.5, 43.5), Q(40.5, 39.5, 45, 43)], null, INK, 1.6),
  shape([M(44, 47), L(60, 47), L(58, 54), L(46, 54), Z], HULL, INK, 1.4),
  shape([M(45, 47), Q(46, 42, 50, 43), Q(52, 40, 55, 43), Q(59, 43, 59, 47), Z], DARK, INK, 1.2),
  shape([...wheel(48.5, 55, 1.8), ...wheel(55.5, 55, 1.8)], DARK, INK, 1),
  shape([M(47, 50.5), L(57, 50.5), M(49, 44.5), L(50, 44.5), M(54, 43.5), L(55, 43.5), M(20, 28), L(23, 25), M(44, 28), L(47, 31)], null, INK, 1),
  shape([M(30, 57.5), L(62, 57.5), M(36, 56), L(36, 58), M(42, 56), L(42, 58), M(62, 56), L(62, 58)], null, INK, 1.1),
  shape([M(2, 58), L(30, 58)], null, INK, 1.4),
];

/** Artwork per shipped kind; symbols.ts attaches it to SYMBOL_CATALOG. */
export const SYMBOL_ART: Readonly<Record<BaseSymbolKind, SymbolArt>> = {
  'sea-waves': SEA_WAVES_ART,
  crater: CRATER_ART,
  ...TERRAIN_RELIEF_ART,
  mountain,
  'mountain-range': mountainRange,
  conifer,
  deciduous,
  castle,
  bastion,
  tower,
  city,
  village,
  camp,
  ruins,
  port,
  temple,
  cave,
  ship,
  bridge,
  'mountain-trio': mountainTrio,
  'snowy-peak': snowyPeak,
  'ice-mountains': iceMountains,
  'rock-mountains': rockMountains,
  hill,
  'conifer-group': coniferGroup,
  'deciduous-group': deciduousGroup,
  'dead-tree': deadTree,
  hamlet,
  town,
  'sailing-ship': sailingShip,
  'pirate-ship': pirateShip,
  'big-fish': bigFish,
  whirlpool,
  'jungle-tree': jungleTree,
  'palm-tree': palmTree,
  bush,
  'desert-bush': desertBush,
  oasis,
  fog,
  cloud,
  ...createSettlementMarkerArt(INK, SAIL),
  'walled-town': walledTown,
  'castle-town': castleTown,
  'cathedral-city': cathedralCity,
  'market-town': marketTown,
  manor,
  'harbour-town': harbourTown,
  'stone-cottages': stoneCottages,
  'round-walled-town': roundWalledTown,
  'stone-watchtower': stoneWatchtower,
  'blended-peak': blendedPeak,
  'blended-range': blendedRange,
  foothills,
  'shaded-peak': shadedPeak,
  deer,
  wolf,
  'brown-bear': brownBear,
  'polar-bear': polarBear,
  camel,
  beaver,
  'flying-dragon': flyingDragon,
  griffin,
  eagle,
  'sea-serpent': seaSerpent,
  'flat-conifer': flatConifer,
  'flat-conifer-group': flatConiferGroup,
  'flat-deciduous': flatDeciduous,
  'flat-deciduous-group': flatDeciduousGroup,
  'sketched-peak': sketchedPeak,
  'sketched-range': sketchedRange,
  'sketched-ridge': sketchedRidge,
  'sea-snake': seaSnake,
  horse,
  'horse-herd': horseHerd,
  mine,
  ...createIsoArt(INK),
  ...createIsoTerrainArt(INK),
  ...createIsoLandmarkArt(INK),
  ...createIsoSeaArt(INK),
  ...createPictogramMarkerArt(INK),
  ...createPeopleArt(INK),
  ...createBeastfolkArt(INK),
  ...createFruitTreeArt(INK),
  ...createWeatherVolcanoLivestockArt(INK),
  ...createResourceArt(INK),
  ...createCrestArt(INK),
};
