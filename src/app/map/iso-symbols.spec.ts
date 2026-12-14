import { createHash } from 'node:crypto';
import { INK, type SymbolShape } from './symbol-art';
import {
  ISO_FORTIFICATION_KINDS,
  ISO_KINDS,
  ISO_LANDMARK_KINDS,
  ISO_MOUNTAIN_KINDS,
  ISO_SEA_KINDS,
  ISO_SETTLEMENT_KINDS,
  ISO_TREE_KINDS,
  ISO_WEATHER_KINDS,
  SYMBOL_CATEGORIES,
} from './symbol-categories';
import {
  ISO_LEAF,
  ISO_NEEDLE,
  ISO_ROOF,
  ISO_SHADOW_OPACITY,
  ISO_SLATE,
  ISO_SOFT_SHADOW_OPACITIES,
  ISO_STONE,
  ISO_TIMBER,
  ISO_WALL,
  type IsoTone,
} from './iso-symbol-art';
import { createIsoTerrainArt, ISO_FADE_OPACITIES, ISO_GRASS, ISO_ROCK, ISO_ROCK_FAR, ISO_SNOW } from './iso-terrain-art';
import { createIsoLandmarkArt, ISO_MARBLE, ISO_SAND } from './iso-landmark-art';
import { ISO_CLOUD } from './iso-sea-art';
import { parchmentSymbolArt } from './parchment-symbol-art';
import { drawSymbol, type SymbolContext } from './symbol-render';
import { SYMBOL_DESIGN_SIZE, symbolEntry, type SymbolKind } from './symbols';
import { themeSymbolColor } from './themes';

const TRUNK = '#8a6440';

function art(kind: SymbolKind): readonly SymbolShape[] {
  return symbolEntry(kind)!.art;
}

function lightness(color: string): number {
  const [r, g, b] = [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function points(shape: SymbolShape): [number, number][] {
  return shape.path.flatMap((command) => {
    const values = command.slice(1) as number[];
    const pairs: [number, number][] = [];
    for (let i = 0; i + 1 < values.length; i += 2) pairs.push([values[i], values[i + 1]]);
    return pairs;
  });
}

/** The outlined 3D terrain kinds: the look before the blend, inked all round on a hard shadow. */
const OUTLINED_KINDS: readonly SymbolKind[] = [...ISO_MOUNTAIN_KINDS, ...ISO_LANDMARK_KINDS].filter((kind) => kind.endsWith('-outlined'));
const BLENDED_MOUNTAIN_KINDS: readonly SymbolKind[] = ISO_MOUNTAIN_KINDS.filter((kind) => !OUTLINED_KINDS.includes(kind));
/** The 3D terrain kinds whose bodies fade into the ground over a soft layered shadow. */
const GROUND_KINDS: readonly SymbolKind[] = [...BLENDED_MOUNTAIN_KINDS, 'iso-cave', 'iso-mine'];

/**
 * The opacities of the ground shadows a kind starts with: the hard shadow, and for the 3D terrain the soft
 * layers after it (the mountains and hills cast only soft ones).
 */
function shadowOpacities(kind: SymbolKind): number[] {
  if (!GROUND_KINDS.includes(kind)) return [ISO_SHADOW_OPACITY];
  return [...((ISO_MOUNTAIN_KINDS as readonly SymbolKind[]).includes(kind) ? [] : [ISO_SHADOW_OPACITY]), ...ISO_SOFT_SHADOW_OPACITIES];
}

function centroid(shapes: readonly SymbolShape[]): [number, number] {
  const all = shapes.flatMap(points);
  return [all.reduce((sum, [x]) => sum + x, 0) / all.length, all.reduce((sum, [, y]) => sum + y, 0) / all.length];
}

/** The fills a theme paints for the art's shapes, index for index. */
function themedFills(kind: SymbolKind, theme: 'coloured' | 'monochrome' | 'parchment' | 'parchment-tinted'): (string | null)[] {
  const source = art(kind);
  if (theme === 'parchment' || theme === 'parchment-tinted') return parchmentSymbolArt(kind, source, theme).map((shape) => shape.fill);
  return source.map((shape) => shape.fill === null ? null : themeSymbolColor(theme, shape.fill));
}

describe('3D symbols', () => {
  it('adds the 3D settlements and trees at the end of their categories', () => {
    const kinds = (id: string) => [...SYMBOL_CATEGORIES.find((category) => category.id === id)!.kinds];
    expect(kinds('settlements').slice(-6)).toEqual([...ISO_SETTLEMENT_KINDS]);
    expect(kinds('trees').slice(-4)).toEqual([...ISO_TREE_KINDS]);
    expect([...ISO_KINDS]).toEqual([
      ...ISO_SETTLEMENT_KINDS, ...ISO_TREE_KINDS, ...ISO_MOUNTAIN_KINDS, ...ISO_FORTIFICATION_KINDS, ...ISO_LANDMARK_KINDS, ...ISO_SEA_KINDS, ...ISO_WEATHER_KINDS,
    ]);
  });

  it('stays in the design box, keeps ink outlines and starts with its translucent ground shadows to the lower right', () => {
    for (const kind of ISO_KINDS) {
      const shapes = art(kind);
      for (const [x, y] of shapes.flatMap(points)) {
        expect(x, `${kind} x`).toBeGreaterThanOrEqual(0);
        expect(x, `${kind} x`).toBeLessThanOrEqual(SYMBOL_DESIGN_SIZE);
        expect(y, `${kind} y`).toBeGreaterThanOrEqual(0);
        expect(y, `${kind} y`).toBeLessThanOrEqual(SYMBOL_DESIGN_SIZE);
      }
      expect(shapes.some((shape) => shape.fill !== null && shape.stroke === INK), `${kind} inked volume`).toBe(true);
      const opacities = shadowOpacities(kind);
      const shadows = shapes.slice(0, opacities.length), body = shapes.slice(opacities.length);
      for (const shadow of shadows) {
        expect(shadow.fill, `${kind} shadow ink`).toBe(INK);
        expect(shadow.stroke).toBeNull();
      }
      expect(shadows.map((shadow) => shadow.opacity), `${kind} shadows`).toEqual(opacities);
      expect(ISO_SHADOW_OPACITY).toBeGreaterThanOrEqual(0.2);
      expect(ISO_SHADOW_OPACITY).toBeLessThanOrEqual(0.3);
      expect(body.some((shape) => shape.fill === INK && opacities.includes(shape.opacity ?? 1)), `${kind} shadows only first`).toBe(false);
      const [shadowX, shadowY] = centroid(shadows);
      const [bodyX, bodyY] = centroid(body.filter((shape) => shape.fill !== null && shape.stroke === INK));
      expect(shadowX, `${kind} shadow falls right`).toBeGreaterThan(bodyX);
      expect(shadowY, `${kind} shadow falls low`).toBeGreaterThan(bodyY);
    }
  });

  it('orders every tone from top and lit face through the shaded face to the core', () => {
    for (const tone of [ISO_WALL, ISO_STONE, ISO_ROOF, ISO_SLATE, ISO_LEAF, ISO_NEEDLE]) {
      expect(lightness(tone.top)).toBeGreaterThan(lightness(tone.lit));
      expect(lightness(tone.lit)).toBeGreaterThan(lightness(tone.shade));
      expect(lightness(tone.shade)).toBeGreaterThan(lightness(tone.core));
    }
  });

  it('gives every building a lit and a shaded wall and roof, and keeps the lit face lighter in every theme', () => {
    const tones: [IsoTone, IsoTone][] = [[ISO_WALL, ISO_STONE], [ISO_ROOF, ISO_SLATE]];
    for (const kind of ISO_SETTLEMENT_KINDS) {
      const fills = art(kind).map((shape) => shape.fill);
      const count = (color: string) => fills.filter((fill) => fill === color).length;
      for (const tone of [ISO_WALL, ISO_STONE]) expect(count(tone.lit), `${kind} walls in pairs`).toBe(count(tone.shade));
      for (const [a, b] of tones) {
        expect(count(a.lit) + count(b.lit), `${kind} lit`).toBeGreaterThan(0);
        expect(count(a.shade) + count(b.shade), `${kind} shaded`).toBeGreaterThan(0);
      }
      for (const theme of ['coloured', 'monochrome', 'parchment', 'parchment-tinted'] as const) {
        const themed = themedFills(kind, theme);
        for (const tone of [ISO_WALL, ISO_STONE, ISO_ROOF, ISO_SLATE]) {
          const lit = fills.indexOf(tone.lit), shade = fills.indexOf(tone.shade);
          if (lit < 0 || shade < 0) continue;
          expect(lightness(themed[lit]!), `${kind} ${theme} ${tone.lit}`).toBeGreaterThan(lightness(themed[shade]!));
        }
      }
    }
  });

  it('sculpts tree crowns with highlight caps over lit bodies and dark undersides, and draws back trees smaller', () => {
    for (const kind of ISO_TREE_KINDS) {
      const shapes = art(kind);
      const trunks = shapes.filter((shape) => shape.fill === TRUNK);
      expect(trunks.length, `${kind} trunks`).toBe(kind.endsWith('-group') ? 3 : 1);
      const leaf = kind.includes('conifer') ? ISO_NEEDLE : ISO_LEAF;
      const fills = shapes.map((shape) => shape.fill);
      for (const color of [leaf.top, leaf.lit, leaf.shade, leaf.core]) expect(fills, `${kind} ${color}`).toContain(color);
      // Each highlight is painted after the body it lights.
      expect(fills.lastIndexOf(leaf.top)).toBeGreaterThan(fills.indexOf(leaf.lit));
      if (trunks.length === 3) {
        const height = (shape: SymbolShape) => Math.max(...points(shape).map(([, y]) => y)) - Math.min(...points(shape).map(([, y]) => y));
        const [back1, back2, front] = trunks.map(height);
        expect(front).toBeGreaterThan(back1);
        expect(front).toBeGreaterThan(back2);
      }
      for (const theme of ['monochrome', 'parchment', 'parchment-tinted'] as const) {
        const themed = themedFills(kind, theme);
        const at = (color: string) => lightness(themed[fills.indexOf(color)]!);
        expect(at(leaf.top), `${kind} ${theme} highlight`).toBeGreaterThan(at(leaf.lit));
        expect(at(leaf.lit), `${kind} ${theme} body`).toBeGreaterThan(at(leaf.shade));
        expect(at(leaf.shade), `${kind} ${theme} underside`).toBeGreaterThan(at(leaf.core));
      }
    }
  });

  it('paints the shadow first at its translucency on top of the incoming alpha', () => {
    for (const kind of ISO_KINDS) {
      const fills: { style: unknown; alpha: number }[] = [];
      const ctx = {
        globalAlpha: 0.5,
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        save: () => undefined,
        restore: () => undefined,
        translate: () => undefined,
        scale: () => undefined,
        rotate: () => undefined,
        beginPath: () => undefined,
        moveTo: () => undefined,
        lineTo: () => undefined,
        quadraticCurveTo: () => undefined,
        bezierCurveTo: () => undefined,
        closePath: () => undefined,
        stroke: () => undefined,
        fill() {
          fills.push({ style: ctx.fillStyle, alpha: ctx.globalAlpha });
        },
      } as unknown as SymbolContext;
      drawSymbol(ctx, { kind, x: 32, y: 32, scale: 1 });
      expect(fills[0]).toEqual({ style: INK, alpha: 0.5 * shadowOpacities(kind)[0] });
      expect(ctx.globalAlpha).toBe(0.5);
    }
  });
});

/** The volume tone whose lit and shaded faces each new 3D kind is built from. */
const BODY_TONE: Readonly<Record<string, IsoTone>> = {
  'iso-peak': ISO_ROCK,
  'iso-peak-outlined': ISO_ROCK,
  'iso-snowy-peak': ISO_ROCK,
  'iso-snowy-peak-outlined': ISO_ROCK,
  'iso-range': ISO_ROCK,
  'iso-range-outlined': ISO_ROCK,
  'iso-hill': ISO_GRASS,
  'iso-hill-outlined': ISO_GRASS,
  'iso-foothills': ISO_GRASS,
  'iso-foothills-outlined': ISO_GRASS,
  'iso-snowy-hill': ISO_SNOW,
  'iso-snowy-foothills': ISO_SNOW,
  'iso-tower': ISO_STONE,
  'iso-bastion': ISO_STONE,
  'iso-ruins': ISO_STONE,
  'iso-temple': ISO_MARBLE,
  'iso-cave': ISO_ROCK,
  'iso-cave-outlined': ISO_ROCK,
  'iso-mine': ISO_ROCK,
  'iso-mine-outlined': ISO_ROCK,
  'iso-bridge': ISO_STONE,
  'iso-oasis': ISO_SAND,
  'iso-ship': ISO_TIMBER,
  'iso-sailing-ship': ISO_TIMBER,
  'iso-cloud': ISO_CLOUD,
};

describe('3D mountains, fortifications, landmarks, ships and cloud', () => {
  const added = [...ISO_MOUNTAIN_KINDS, ...ISO_FORTIFICATION_KINDS, ...ISO_LANDMARK_KINDS, ...ISO_SEA_KINDS, ...ISO_WEATHER_KINDS];

  it('adds each 3D kind at the end of its category', () => {
    const kinds = (id: string) => [...SYMBOL_CATEGORIES.find((category) => category.id === id)!.kinds];
    expect(kinds('mountains').slice(-12)).toEqual([
      'iso-peak', 'iso-peak-outlined', 'iso-snowy-peak', 'iso-snowy-peak-outlined', 'iso-range', 'iso-range-outlined', 'iso-hill', 'iso-hill-outlined',
      'iso-foothills', 'iso-foothills-outlined', 'iso-snowy-hill', 'iso-snowy-foothills',
    ]);
    expect(kinds('fortifications').slice(-2)).toEqual(['iso-tower', 'iso-bastion']);
    expect(kinds('landmarks').slice(-8)).toEqual(['iso-ruins', 'iso-temple', 'iso-cave', 'iso-cave-outlined', 'iso-mine', 'iso-mine-outlined', 'iso-bridge', 'iso-oasis']);
    expect(kinds('sea').slice(-2)).toEqual(['iso-ship', 'iso-sailing-ship']);
    expect(kinds('weather').slice(-1)).toEqual(['iso-cloud']);
    expect(added.map((kind) => symbolEntry(kind)!.label)).toEqual([
      '3D peak', '3D peak (outlined)', '3D snowy peak', '3D snowy peak (outlined)', '3D mountain range', '3D mountain range (outlined)',
      '3D hill', '3D hill (outlined)', '3D foothills', '3D foothills (outlined)', '3D snowy hill', '3D snowy foothills', '3D tower', '3D bastion', '3D ruins', '3D temple',
      '3D cave', '3D cave (outlined)', '3D mine', '3D mine (outlined)', '3D bridge', '3D oasis', '3D ship', '3D sailing ship', '3D cloud',
    ]);
  });

  it('orders the new tones from top and lit face through the shaded face to the core', () => {
    for (const tone of [ISO_ROCK, ISO_ROCK_FAR, ISO_SNOW, ISO_GRASS, ISO_MARBLE, ISO_SAND, ISO_CLOUD]) {
      expect(lightness(tone.top)).toBeGreaterThan(lightness(tone.lit));
      expect(lightness(tone.lit)).toBeGreaterThan(lightness(tone.shade));
      expect(lightness(tone.shade)).toBeGreaterThan(lightness(tone.core));
    }
    expect(lightness(ISO_ROCK_FAR.lit)).toBeGreaterThan(lightness(ISO_ROCK.lit));
    expect(lightness(ISO_ROCK_FAR.shade)).toBeGreaterThan(lightness(ISO_ROCK.shade));
  });

  it('paints a lit and a shaded face on every new kind and keeps the lit face lighter in every theme', () => {
    expect(Object.keys(BODY_TONE)).toEqual(added);
    for (const kind of added) {
      const tone = BODY_TONE[kind];
      const fills = art(kind).map((shape) => shape.fill);
      const lit = fills.indexOf(tone.lit), shade = fills.indexOf(tone.shade);
      expect(lit, `${kind} lit face`).toBeGreaterThan(0);
      expect(shade, `${kind} shaded face`).toBeGreaterThan(0);
      for (const theme of ['coloured', 'monochrome', 'parchment', 'parchment-tinted'] as const) {
        const themed = themedFills(kind, theme);
        expect(lightness(themed[lit]!), `${kind} ${theme}`).toBeGreaterThan(lightness(themed[shade]!));
      }
    }
  });

  it('uses the shared snow tones on snowy terrain, shaded on the right like the rock, and draws a range\'s back peaks lighter and first', () => {
    for (const kind of added) {
      const fills = art(kind).map((shape) => shape.fill);
      expect(fills.includes(ISO_SNOW.lit), `${kind} snow`).toBe(['iso-snowy-peak', 'iso-range', 'iso-snowy-hill', 'iso-snowy-foothills'].includes(kind.replace(/-outlined$/, '')));
    }
    const snowy = art('iso-snowy-peak').map((shape) => shape.fill);
    expect(snowy.indexOf(ISO_SNOW.shade)).toBeGreaterThan(snowy.indexOf(ISO_ROCK.shade));
    // Each peak's lit rock is one inked shape under its facets.
    const range = art('iso-range').map((shape) => shape.stroke === INK ? shape.fill : null);
    expect(range.filter((fill) => fill === ISO_ROCK_FAR.lit).length).toBe(2);
    expect(range.filter((fill) => fill === ISO_ROCK.lit).length).toBe(2);
    expect(range.lastIndexOf(ISO_ROCK_FAR.lit)).toBeLessThan(range.indexOf(ISO_ROCK.lit));
  });

  it('draws the 3D mountains in plain sepia Parchment even when Parchment (tinted) prepares them first', () => {
    for (const kind of ISO_MOUNTAIN_KINDS) {
      const source = art(kind).map((shape) => ({ ...shape }));
      const tinted = parchmentSymbolArt(kind, source, 'parchment-tinted');
      const plain = parchmentSymbolArt(kind, source, 'parchment');
      if (kind === 'iso-snowy-hill' || kind === 'iso-snowy-foothills') {
        expect(tinted, kind).not.toEqual(plain);
      } else {
        expect(tinted, kind).toBe(plain);
      }
      for (const fill of plain.map((shape) => shape.fill).filter((value): value is string => value !== null)) {
        const [r, g, b] = [1, 3, 5].map((start) => parseInt(fill.slice(start, start + 2), 16));
        expect(r >= g && g > b, `${kind}: ${fill} is sepia`).toBe(true);
      }
    }
  });

  it('deepens the shaded side of rock and hills with translucent ink, which every theme keeps darker', () => {
    for (const kind of [...GROUND_KINDS, ...OUTLINED_KINDS]) {
      const overlays = art(kind).slice(shadowOpacities(kind).length)
        .filter((shape) => shape.fill === INK && shape.stroke === null && (shape.opacity ?? 1) < ISO_SHADOW_OPACITY);
      expect(overlays.length, kind).toBeGreaterThan(0);
    }
  });

  it('casts a soft layered shadow under the 3D terrain: widest first, together no darker than a quarter', () => {
    expect(ISO_SOFT_SHADOW_OPACITIES.length).toBeGreaterThanOrEqual(2);
    expect(ISO_SOFT_SHADOW_OPACITIES.length).toBeLessThanOrEqual(3);
    expect(1 - ISO_SOFT_SHADOW_OPACITIES.reduce((clear, alpha) => clear * (1 - alpha), 1)).toBeLessThanOrEqual(0.25);
    for (const kind of GROUND_KINDS) {
      const layers = art(kind).slice(shadowOpacities(kind).length - ISO_SOFT_SHADOW_OPACITIES.length, shadowOpacities(kind).length);
      const reach = (shape: SymbolShape) => Math.max(...points(shape).map(([, y]) => y));
      for (let k = 1; k < layers.length; k++) expect(reach(layers[k]), `${kind} layer ${k} shorter`).toBeLessThan(reach(layers[k - 1]));
    }
  });

  describe('3D mountain bases', () => {
    /** Unstroked rock or grass fills at one of the fade alphas. */
    const isBand = (shape: SymbolShape) => shape.fill !== null && shape.fill !== INK && shape.stroke === null
      && (ISO_FADE_OPACITIES as readonly number[]).includes(shape.opacity ?? 1);
    const isOpaqueBody = (shape: SymbolShape) => shape.fill !== null && shape.fill !== INK && shape.opacity === undefined;
    const lowest = (shapes: readonly SymbolShape[]) => Math.max(...shapes.flatMap(points).map(([, y]) => y));

    /** The lowest point of the opaque rock or grass, drawn before the last body's fade bands. */
    const opaqueBase = (shapes: readonly SymbolShape[]) => {
      const last = shapes.map(isBand).lastIndexOf(true);
      return lowest(shapes.slice(0, last).filter(isOpaqueBody));
    };

    it('outlines only the flanks of the mountains: no ink runs along the base, only faint tails reach below the opaque rock', () => {
      for (const kind of BLENDED_MOUNTAIN_KINDS) {
        const shapes = art(kind);
        const base = opaqueBase(shapes);
        for (const shape of shapes.filter((item) => item.stroke === INK)) {
          if ((shape.opacity ?? 1) > 0.4) expect(lowest([shape]), `${kind} crisp ink above the base`).toBeLessThan(base);
          // An inked body is an open path, so its fill closes along the base without a stroke there.
          if (shape.fill !== null && shape.fill !== ISO_SNOW.lit) expect(shape.path.some((command) => command[0] === 'Z'), `${kind} open outline`).toBe(false);
        }
      }
    });

    it('fades each body into the ground in translucent bands, densest first, drawn after its opaque rock and reaching below it', () => {
      const bodies: Partial<Record<SymbolKind, number>> = { 'iso-peak': 1, 'iso-snowy-peak': 1, 'iso-range': 4, 'iso-hill': 1, 'iso-foothills': 3, 'iso-snowy-hill': 1, 'iso-snowy-foothills': 3, 'iso-cave': 1, 'iso-mine': 1 };
      for (const kind of GROUND_KINDS) {
        const shapes = art(kind);
        // Runs of bands: a run ends where the alpha rises again, at the next body.
        const runs: number[][] = [];
        shapes.forEach((shape, i) => {
          if (!isBand(shape)) return;
          const run = runs[runs.length - 1];
          if (run && (shapes[run[run.length - 1]].opacity ?? 1) >= (shape.opacity ?? 1) && run[run.length - 1] === i - 1) run.push(i);
          else runs.push([i]);
        });
        expect(runs.length, `${kind} one fade per body`).toBe(bodies[kind]);
        let previous = -1;
        for (const run of runs) {
          const alphas = [...new Set(run.map((i) => shapes[i].opacity))];
          expect(alphas, `${kind} bands densest first`).toEqual([...ISO_FADE_OPACITIES]);
          expect(alphas.every((alpha) => alpha! < 1), kind).toBe(true);
          const before = shapes.slice(previous + 1, run[0]);
          expect(before.some(isOpaqueBody), `${kind} opaque rock first`).toBe(true);
          const band = (alpha: number) => run.map((i) => shapes[i]).filter((shape) => shape.opacity === alpha);
          expect(lowest(band(ISO_FADE_OPACITIES[ISO_FADE_OPACITIES.length - 1])), `${kind} faintest band lowest`).toBeGreaterThan(lowest(band(ISO_FADE_OPACITIES[0])));
          expect(lowest(band(ISO_FADE_OPACITIES[0])), `${kind} bands below the opaque rock`).toBeGreaterThan(lowest(before.filter(isOpaqueBody)));
          previous = run[run.length - 1];
        }
      }
    });

    it('uses scree and grass around the bases of exposed terrain but leaves snow clear', () => {
      for (const kind of GROUND_KINDS) {
        const tone = BODY_TONE[kind];
        const shapes = art(kind).slice(shadowOpacities(kind).length);
        const base = opaqueBase(shapes);
        const detail = shapes.filter((shape) => !isBand(shape) && shape.stroke !== INK
          && [shape.fill, shape.stroke].some((color) => color === tone.shade || color === tone.top) && lowest([shape]) > base);
        if (kind === 'iso-snowy-hill' || kind === 'iso-snowy-foothills') expect(detail, kind).toEqual([]);
        else expect(detail.length, kind).toBeGreaterThan(0);
      }
    });
  });
});

describe('3D outlined mountains, hills, cave and mine', () => {
  it('lists each outlined kind right after its blended twin', () => {
    expect([...OUTLINED_KINDS]).toEqual(['iso-peak-outlined', 'iso-snowy-peak-outlined', 'iso-range-outlined', 'iso-hill-outlined', 'iso-foothills-outlined', 'iso-cave-outlined', 'iso-mine-outlined']);
    for (const category of SYMBOL_CATEGORIES) {
      const kinds: readonly SymbolKind[] = category.kinds;
      for (const kind of OUTLINED_KINDS.filter((item) => kinds.includes(item))) {
        expect(kinds[kinds.indexOf(kind) - 1], kind).toBe(kind.replace(/-outlined$/, ''));
        expect(ISO_KINDS, kind).toContain(kind);
      }
    }
  });

  it('keeps the look from before the blend (f3f3ed6) exactly', () => {
    const outlined: Record<string, unknown> = { ...createIsoTerrainArt(INK), ...createIsoLandmarkArt(INK) };
    const hashes = OUTLINED_KINDS.map((kind) => [kind, createHash('sha256').update(JSON.stringify(outlined[kind])).digest('hex')]);
    // Captured from f3f3ed6's art for the kinds without the suffix.
    expect(Object.fromEntries(hashes)).toEqual({
      'iso-peak-outlined': '97bce1713e75e07720e4bdae3be18f793d48505f8e31f50c8bc235940d40fdc2',
      'iso-snowy-peak-outlined': 'fcf3ab8df393382572a36be7c81f3f156445f9017ce8bb5c85841da7b71c6cd6',
      'iso-range-outlined': '13539e7f6aa96ac521c2b5512ab0756cefdbb5c5eafdaae35c02bdecaa85db69',
      'iso-hill-outlined': '64fdb50d18e73030762397af4fce203f8c8ca4a8e47cac83056ff8a8e822f265',
      'iso-foothills-outlined': '1744cd8f5ae5c11554fb6da1792fa121dcbffdf09f8c2a6bd190403d4e8e9945',
      'iso-cave-outlined': '401a0eecbce3879851a149444c30a4554709a746784273f7ca06769bf19d736a',
      'iso-mine-outlined': 'cd55be2bead89b3e009754aa81e22cf06c32304d2b75ed51ec79d257e2849bf4',
    });
  });

  it('inks each outlined body all round on one hard shadow, with no fade bands or soft shadow', () => {
    for (const kind of OUTLINED_KINDS) {
      const shapes = art(kind);
      expect(shapes[0].opacity, kind).toBe(ISO_SHADOW_OPACITY);
      expect(shapes.some((shape) => shape.fill === INK && (ISO_SOFT_SHADOW_OPACITIES as readonly number[]).includes(shape.opacity ?? 1)), `${kind} soft shadow`).toBe(false);
      expect(shapes.some((shape) => shape.fill !== INK && shape.stroke === null && (ISO_FADE_OPACITIES as readonly number[]).includes(shape.opacity ?? 1)), `${kind} fade bands`).toBe(false);
      const tone = BODY_TONE[kind];
      const silhouettes = shapes.filter((shape) => shape.fill === tone.lit && shape.stroke === INK);
      expect(silhouettes.length, kind).toBeGreaterThan(0);
      for (const silhouette of silhouettes) expect(silhouette.path.some((command) => command[0] === 'Z'), `${kind} closed outline`).toBe(true);
    }
  });
});
