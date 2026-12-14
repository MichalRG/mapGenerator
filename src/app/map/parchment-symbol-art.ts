import { HARBOUR_SURFACES, INK, type PathCommand, type SymbolArt, type SymbolShape } from './symbol-art';
import { MARKER_KINDS } from './settlement-markers';
import type { SymbolKind } from './symbols';
import { isMonochromeSymbolKind, SYMBOL_CATEGORIES } from './symbol-categories';
import { mutedColor } from './themes';
import { isCrestKind } from './crests';

/** Prepared placed-symbol art; the source catalogue and palette previews stay untouched. */
export function parchmentSymbolArt(kind: SymbolKind, source: SymbolArt, theme: 'parchment' | 'parchment-tinted' = 'parchment'): SymbolArt {
  if (isMonochromeSymbolKind(kind)) return source;
  const tinted = theme === 'parchment-tinted' &&
    (kind === 'ice-mountains' || kind === 'rock-mountains' || kind === 'iso-snowy-hill' ||
      kind === 'iso-snowy-foothills' || !mountains.has(kind));
  const artCache = tinted ? tintedCache : cache;
  let prepared = artCache.get(source);
  if (!prepared) artCache.set(source, (prepared = new Map()));
  const cached = prepared.get(kind);
  if (cached) return cached;
  if (isCrestKind(kind)) {
    const crest = crestParchmentArt(source, theme);
    prepared.set(kind, crest);
    return crest;
  }
  if (kind.startsWith('iso-')) {
    // Mountains stay plain Parchment in Parchment (tinted), like every other mountain and its cache.
    const iso = isoParchmentArt(source, tinted ? theme : 'parchment', neutralKinds.has(kind));
    prepared.set(kind, iso);
    return iso;
  }
  const marker = MARKER_KINDS.some((value) => value === kind);
  const neutral = tinted && neutralKinds.has(kind);
  const foliageFill = kind === 'flying-dragon' || kind === 'sea-serpent' || kind === 'sea-snake' ? '#8e7757' : PAPER;
  const art: SymbolShape[] = [];
  source.forEach((shape, index) => {
    const strokes = hatches[kind]?.[index];
    const harbourSurface = (kind === 'harbour-town' || kind === 'port') &&
      HARBOUR_SURFACES.some((color) => color === shape.fill);
    art.push({
      ...shape,
      fill: shape.fill === null ? null
        : harbourSurface ? mutedColor(shape.fill)
        : tinted && shape.tintInParchment ? mutedColor(shape.fill)
        : neutral ? neutralFill(shape.fill)
        : tinted ? tintedFill(shape.fill, foliageFill)
        : marker && shape.fill !== INK ? shape.fill
        : paperFill(shape.fill, foliageFill),
      stroke: shape.stroke === null ? null
        : neutral ? NEUTRAL_INK
        : tinted && shape.stroke === '#7d9bb0' ? mutedColor(shape.stroke)
        : shape.stroke === INK ? SEPIA : ACCENT,
    });
    if (strokes) {
      art.push({
        path: strokes.flatMap(([x, y, endX, endY]): PathCommand[] =>
          [['M', x, y], ['L', endX, endY]]),
        fill: null,
        stroke: SEPIA,
        width: 0.9,
      });
    }
  });
  prepared.set(kind, art);
  return art;
}

const SEPIA = '#3b2a1a';
const ACCENT = '#796044';
const PAPER = '#eee3c9';
const cache = new WeakMap<SymbolArt, Map<SymbolKind, SymbolArt>>();
const tintedCache = new WeakMap<SymbolArt, Map<SymbolKind, SymbolArt>>();
const mountains = new Set<SymbolKind>(SYMBOL_CATEGORIES.filter((c) => c.id === 'mountains').flatMap((c) => [...c.kinds]));
const neutralKinds = new Set<SymbolKind>(SYMBOL_CATEGORIES.filter((c) =>
  c.id === 'settlements' || c.id === 'fortifications' || c.id === 'markers').flatMap((c) => [...c.kinds]));
const NEUTRAL_INK = '#292929';
// Includes the Sea snake's teal body and fin.
const foliage = new Set(['#4f6b3a', '#5d7c45', '#6f8f4e', '#62755b', '#76875a', '#5f8c80', '#8fb3a5']);

function neutralFill(color: string): string {
  const channels = [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16));
  return color === INK || Math.max(...channels) < 96 ? NEUTRAL_INK : PAPER;
}

function tintedFill(color: string, foliageFill: string): string {
  if (color === INK) return SEPIA;
  const channels = [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16));
  // Paper highlights and deep details keep their TH1 roles instead of gaining colour.
  if (Math.min(...channels) > 175 || Math.max(...channels) < 96 ||
      Math.max(...channels) - Math.min(...channels) < 12) return paperFill(color, foliageFill);
  return mutedColor(color);
}

function paperFill(color: string, foliageFill: string): string {
  if (color === INK) return SEPIA;
  if (foliage.has(color)) return foliageFill;
  const [r, g, b] = [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16));
  // Keep filled eyes, openings and deep shadows distinct from their paper surfaces.
  if (Math.max(r, g, b) < 96) return '#69513a';
  const light = Math.round(155 + (0.299 * r + 0.587 * g + 0.114 * b) * 0.36);
  return '#' + [light, light - 15, light - 37]
    .map((channel) => channel.toString(16).padStart(2, '0')).join('');
}

type Hatch = readonly [number, number, number, number];

// Each band follows its own shadow face. Insert it before the next foreground silhouette.
const hatches: Partial<Record<SymbolKind, Readonly<Record<number, readonly Hatch[]>>>> = {
  conifer: {
    1: [[38, 35, 41, 39], [40, 40, 44, 44], [37, 44, 40, 48], [45, 44, 48, 47]],
    2: [[36, 24, 39, 28], [37, 29, 41, 33], [34, 32, 37, 36]],
    3: [[34, 14, 37, 18], [34, 19, 37, 23]],
  },
  deciduous: {
    1: [[39, 13, 42, 17], [44, 17, 47, 21], [45, 23, 49, 27],
      [40, 25, 43, 29], [45, 30, 48, 34], [39, 33, 42, 37], [42, 38, 45, 41]],
  },
  'conifer-group': {
    1: [[21, 14, 24, 18], [23, 23, 26, 27], [24, 32, 27, 36]],
    2: [[48, 12, 51, 16], [50, 21, 53, 25], [51, 30, 54, 34]],
    4: [[34, 19, 37, 23], [36, 28, 39, 32], [37, 37, 41, 41],
      [35, 44, 39, 48], [42, 44, 45, 48]],
  },
  'deciduous-group': {
    1: [[22, 12, 25, 16], [25, 20, 28, 24], [21, 27, 24, 31]],
    2: [[51, 11, 54, 15], [54, 19, 57, 23], [50, 27, 53, 31]],
    4: [[36, 23, 39, 27], [41, 28, 44, 32], [43, 35, 46, 39],
      [36, 38, 39, 42], [39, 43, 42, 47]],
  },
  'jungle-tree': {
    1: [[36, 13, 39, 17], [42, 12, 45, 16], [48, 14, 51, 18],
      [53, 17, 56, 21], [33, 22, 36, 25]],
    2: [[39, 28, 42, 31], [39, 34, 42, 38]],
  },
  'palm-tree': {
    1: [[39, 19, 42, 16], [45, 19, 48, 16], [51, 20, 54, 19],
      [40, 25, 43, 28], [45, 29, 48, 32]],
  },
  oasis: {
    3: [[25, 18, 28, 21], [30, 18, 33, 22], [51, 24, 54, 27], [55, 24, 58, 28]],
  },
  mountain: {
    3: [[36, 26, 40, 31], [38, 33, 43, 38], [39, 41, 44, 46],
      [46, 44, 51, 50], [38, 49, 42, 53]],
  },
  'mountain-range': {
    0: [[47, 29, 50, 34], [49, 37, 53, 43]],
    1: [[21, 35, 24, 40], [22, 43, 26, 48]],
    4: [[35, 27, 39, 32], [37, 34, 41, 39], [38, 42, 43, 47], [39, 50, 44, 55]],
  },
  'mountain-trio': {
    1: [[30, 20, 33, 25], [31, 29, 35, 34], [32, 36, 36, 41]],
    3: [[46, 31, 49, 36], [48, 39, 52, 44], [48, 46, 52, 49]],
    5: [[23, 40, 26, 44], [25, 47, 29, 52], [25, 53, 29, 56]],
  },
  'snowy-peak': {
    3: [[40, 35, 44, 40], [39, 41, 43, 46], [46, 44, 50, 49],
      [38, 49, 42, 54], [47, 51, 51, 55]],
  },
  'ice-mountains': {
    7: [[42, 33, 45, 37], [42, 40, 46, 44], [46, 48, 50, 51]],
  },
  'rock-mountains': {
    7: [[41, 30, 44, 34], [41, 38, 45, 41], [47, 46, 51, 49]],
  },
  hill: {
    2: [[38, 32, 42, 36], [41, 38, 45, 42], [40, 44, 44, 48], [46, 48, 50, 52]],
  },
  'hill-pair': {
    1: [[25, 34, 28, 38], [28, 39, 31, 42]],
    6: [[37, 46, 34, 49], [40, 48, 37, 52]],
  },
  'hill-range': {
    6: [[21, 39, 24, 43], [24, 44, 27, 47]],
    11: [[42, 38, 39, 42], [44, 44, 40, 48]],
    16: [[38, 48, 41, 51], [42, 52, 45, 55]],
  },
  'desert-hill': {
    1: [[41, 39, 44, 43], [44, 45, 48, 49], [39, 48, 42, 51]],
  },
  dune: {
    1: [[46, 34, 49, 37], [47, 39, 51, 42], [42, 42, 46, 44]],
  },
  'dune-pair': {
    1: [[14, 39, 11, 42], [16, 43, 13, 46]],
    7: [[51, 44, 54, 46], [51, 48, 55, 50]],
  },
  'dune-field': {
    1: [[32, 35, 36, 39], [33, 40, 36, 42]],
    7: [[38, 39, 35, 42], [37, 43, 34, 46]],
    19: [[50, 49, 53, 51], [51, 53, 55, 55]],
  },
  'mountain-hills': {
    1: [[25, 28, 28, 32], [27, 34, 30, 38]],
    6: [[43, 24, 40, 28], [41, 30, 38, 34]],
    16: [[41, 49, 38, 52], [43, 52, 40, 55]],
  },
  'mountain-dunes': {
    1: [[16, 27, 13, 31], [15, 33, 11, 36]],
    6: [[49, 26, 52, 30], [49, 33, 53, 37]],
    16: [[52, 48, 55, 50], [52, 52, 56, 54]],
  },
};

/**
 * Crests on parchment: every tincture becomes a sepia tone by its lightness over a wide range, so a gold
 * charge on a red field and the halves of a divided field stay apart; Parchment (tinted) keeps a muted
 * colour instead. Ink turns sepia like every other outline.
 */
function crestParchmentArt(source: SymbolArt, theme: 'parchment' | 'parchment-tinted'): SymbolArt {
  const tone = (color: string): string => {
    if (color === INK) return SEPIA;
    if (theme === 'parchment-tinted') return mutedColor(color);
    const [r, g, b] = [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16));
    // A slightly bent ramp keeps dark tinctures and details clearly dark on the paper.
    const t = Math.min(1, ((0.299 * r + 0.587 * g + 0.114 * b) / 255) * 1.08) ** 1.25;
    const dark = [72, 52, 32], light = [244, 234, 210];
    return '#' + dark.map((d, i) => Math.round(d + (light[i] - d) * t)
      .toString(16).padStart(2, '0')).join('');
  };
  return source.map((shape) => ({
    ...shape,
    fill: shape.fill === null ? null : tone(shape.fill),
    stroke: shape.stroke === null ? null : tone(shape.stroke),
  }));
}

/**
 * 3D symbols on parchment: every colour becomes a sepia tone by its lightness over a wide range, so lit
 * faces stay near the paper and shaded faces and cores read as clear steps darker; Parchment (tinted)
 * keeps a little of the hue. Ink and the translucent shadows turn sepia. 3D settlements on Parchment
 * (tinted) follow the neutral settlement ink: paper steps for the faces and neutral ink for deep details.
 */
function isoParchmentArt(source: SymbolArt, theme: 'parchment' | 'parchment-tinted', neutralSettlement: boolean): SymbolArt {
  const tone = (color: string): string => {
    const channels = [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16));
    const lightness = Math.min(1, (0.299 * channels[0] + 0.587 * channels[1] + 0.114 * channels[2]) / 255);
    // Lifting the mid-tones keeps foliage and walls near the paper while each shade stays a step darker.
    const t = 1 - (1 - lightness) ** 1.6;
    if (theme === 'parchment-tinted' && neutralSettlement) {
      if (color === INK || lightness < 0.3) return NEUTRAL_INK;
      const paper = Math.round(172 + (76 * (lightness - 0.3)) / 0.7);
      return '#' + [paper, paper - 6, paper - 20].map((value) => value.toString(16).padStart(2, '0')).join('');
    }
    if (color === INK) return SEPIA;
    const dark = [86, 64, 42], light = [246, 236, 212];
    // Deep details (windows, the darkest cores) stay dark on the paper, like every Parchment symbol.
    const sepia = dark.map((d, i) => d + (light[i] - d) * (Math.max(...channels) < 96 ? lightness * 0.6 : t));
    const mixed = theme === 'parchment-tinted' ? sepia.map((value, i) => value * 0.62 + channels[i] * 0.38) : sepia;
    return '#' + mixed.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('');
  };
  const neutralInk = theme === 'parchment-tinted' && neutralSettlement;
  return source.map((shape) => ({
    ...shape,
    fill: shape.fill === null ? null : tone(shape.fill),
    stroke: shape.stroke === null ? null : neutralInk ? NEUTRAL_INK : tone(shape.stroke),
  }));
}
