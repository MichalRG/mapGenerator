import { prepareBucketFill } from './bucket-fill';
import { BiomeCode, TerrainCode } from './catalog';
import { buildCoastline } from './coastline';
import { drawCoastline, drawVisibleCoastline } from './coastline-render';
import { buildDetailProject } from './detail-project';
import { StrokeRecorder, applyPatch } from './history';
import { createMapProject, type MapProject } from './map-project';
import { parseProjectFile, serializeProject } from './project-file';
import { packCells, unpackCells } from './project-history';
import { DUST_LAYERS, DUST_LAYER_ALPHA, MAX_DUST_ALPHA, buildWildsOverlay, stackedDustAlpha, type WildsOverlay } from './wilds';
import { MAP_THEMES, mapThemePalette } from './themes';
import { buildPaperLook } from './paper-look';
import { wildsDustColor } from './wilds-render';

/** A context double that records every call and style write, in order. */
function recorder(): { ctx: CanvasRenderingContext2D; log: string[] } {
  const log: string[] = [];
  const target: Record<string, unknown> = {};
  const ctx = new Proxy(target, {
    get(_, key: string) {
      if (key in target) return target[key];
      return (...args: unknown[]) => log.push(`${key}(${args.join(',')})`);
    },
    set(_, key: string, value: unknown) {
      log.push(`${key}=${String(value)}`);
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, log };
}

/** A map whose left half is Grass land and right half Sea; columns given in cells (4 map units each). */
function halfLand(columns = 32, rows = 16): MapProject {
  const project = createMapProject({ width: columns * 4, height: rows * 4 });
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns / 2; col++) {
      const i = row * columns + col;
      project.terrain[i] = TerrainCode.Land;
      project.biome[i] = BiomeCode.Grass;
    }
  }
  return project;
}

function allLand(columns: number, rows: number, wilds = 0): MapProject {
  const project = createMapProject({ width: columns * 4, height: rows * 4 });
  project.terrain.fill(TerrainCode.Land);
  project.biome.fill(BiomeCode.Grass);
  if (wilds) project.wilds = new Uint8Array(project.terrain.length).fill(wilds);
  return project;
}

const everyCell = (project: MapProject): number[] => Array.from(project.terrain, (_, i) => i);
const dustRgb = '78,71,43';

describe('Wilds strokes and history', () => {
  it('paints the code on Land only, keeps the biome and records one patch', () => {
    const project = halfLand();
    const biome = project.biome.slice();
    const terrain = project.terrain.slice();
    const stroke = new StrokeRecorder(project);
    stroke.paint({ kind: 'wilds', wilds: 1 }, everyCell(project));
    const patch = stroke.finish()!;
    expect(project.terrain).toEqual(terrain);
    expect(project.biome).toEqual(biome);
    for (let i = 0; i < project.terrain.length; i++) {
      expect(project.wilds![i], `cell ${i}`).toBe(project.terrain[i] === TerrainCode.Land ? 1 : 0);
    }
    expect(patch.indices.length).toBe(project.terrain.length / 2);
    applyPatch(project, patch, 'undo');
    expect(project.wilds).toBeUndefined();
    applyPatch(project, patch, 'redo');
    expect(project.wilds!.filter((w) => w === 1).length).toBe(project.terrain.length / 2);
  });

  it('erases to 0 and drops the raster once every cell is 0', () => {
    const project = allLand(8, 8, 2);
    const stroke = new StrokeRecorder(project);
    stroke.paint({ kind: 'wilds', wilds: 0 }, everyCell(project));
    const patch = stroke.finish()!;
    expect(project.wilds).toBeUndefined();
    applyPatch(project, patch, 'undo');
    expect(Array.from(new Set(project.wilds))).toEqual([2]);
  });

  it('leaves Sea and Water untouched', () => {
    const project = createMapProject({ width: 32, height: 32 });
    project.terrain.fill(TerrainCode.Water, 0, 10);
    const stroke = new StrokeRecorder(project);
    stroke.paint({ kind: 'wilds', wilds: 3 }, everyCell(project));
    expect(stroke.finish()).toBeNull();
    expect(project.wilds).toBeUndefined();
  });

  it('clears Wilds where a terrain stroke turns Land into Sea, in the same undo step', () => {
    const project = allLand(8, 8, 1);
    const stroke = new StrokeRecorder(project);
    stroke.paint({ kind: 'terrain', terrain: TerrainCode.Sea }, [0, 1, 2]);
    const patch = stroke.finish()!;
    expect(Array.from(project.wilds!.slice(0, 4))).toEqual([0, 0, 0, 1]);
    expect(Array.from(patch.wildsBefore!)).toEqual([1, 1, 1]);
    applyPatch(project, patch, 'undo');
    expect(Array.from(project.wilds!.slice(0, 4))).toEqual([1, 1, 1, 1]);
    expect(project.terrain[0]).toBe(TerrainCode.Land);
  });

  it('keeps Wilds under a biome stroke and records no Wilds arrays then', () => {
    const project = allLand(8, 8, 1);
    const stroke = new StrokeRecorder(project);
    stroke.paint({ kind: 'biome', biome: BiomeCode.Forest }, [0, 1]);
    const patch = stroke.finish()!;
    expect(patch.wildsBefore).toBeUndefined();
    expect(project.wilds![0]).toBe(1);
  });

  it('clears Wilds where a Bucket fill turns Land into Water, undoable', () => {
    const project = allLand(8, 8, 3);
    const locks = { land: false, water: false };
    expect(prepareBucketFill(project, 0, { kind: 'wilds', wilds: 1 }, locks)).toBeNull();
    const patch = prepareBucketFill(project, 0, { kind: 'terrain', terrain: TerrainCode.Water }, locks)!;
    applyPatch(project, patch, 'redo');
    expect(project.wilds).toBeUndefined();
    applyPatch(project, patch, 'undo');
    expect(Array.from(new Set(project.wilds))).toEqual([3]);
  });

  it('packs Wilds into generation cells and unpacks them, dropping an all-zero raster', () => {
    const project = allLand(4, 4, 2);
    const packed = packCells(project.terrain, project.biome, project.wilds);
    const cleared = packCells(project.terrain, project.biome);
    unpackCells(project, cleared);
    expect(project.wilds).toBeUndefined();
    unpackCells(project, packed);
    expect(Array.from(new Set(project.wilds))).toEqual([2]);
    expect(Array.from(new Set(project.terrain))).toEqual([TerrainCode.Land]);
    expect(Array.from(new Set(project.biome))).toEqual([BiomeCode.Grass]);
  });
});

describe('Wilds overlay and drawing', () => {
  it('draws dust only for style 2 and tufts only for style 3', () => {
    const dust = buildWildsOverlay(allLand(64, 64, 2))!;
    expect(dust.dust.length).toBeGreaterThan(0);
    expect(dust.grit.length).toBeGreaterThan(0);
    expect(dust.tufts.length + dust.specks.length).toBe(0);
    const tufts = buildWildsOverlay(allLand(64, 64, 3))!;
    expect(tufts.dust.length + tufts.grit.length).toBe(0);
    expect(tufts.tufts.length).toBeGreaterThan(0);
    expect(tufts.specks.length).toBeGreaterThan(0);
    const both = buildWildsOverlay(allLand(64, 64, 1))!;
    expect(both.tufts).toEqual(tufts.tufts);
    expect(both.dust).toEqual(dust.dust);
    expect(both.grit).toEqual(dust.grit);
  });

  /** The number of dust layers covering each cell, read back from the layer rects. */
  function layerCounts(overlay: WildsOverlay, columns: number, rows: number): Uint8Array[] {
    return overlay.dust.map((batch) => {
      const cells = new Uint8Array(columns * rows);
      for (let i = 0; i < batch.rects.length; i += 4) {
        const row = batch.rects[i + 1] / 4;
        for (let col = batch.rects[i] / 4; col < (batch.rects[i] + batch.rects[i + 2]) / 4; col++) cells[row * columns + col] = 1;
      }
      return cells;
    });
  }

  function squarePatch(size: number, from: number, to: number, code = 2): MapProject {
    const project = allLand(size, size);
    project.wilds = new Uint8Array(project.terrain.length);
    for (let row = from; row < to; row++) project.wilds.fill(code, row * size + from, row * size + to);
    return project;
  }

  it('stacks nested dust layers, so neighbouring strengths blend without seams', () => {
    const overlay = buildWildsOverlay(squarePatch(64, 4, 60))!;
    expect(overlay.dust.length).toBeGreaterThan(4);
    expect(overlay.dust.length).toBeLessThanOrEqual(DUST_LAYERS);
    for (const batch of overlay.dust) expect(batch.alpha).toBe(DUST_LAYER_ALPHA);
    const layers = layerCounts(overlay, 64, 64);
    for (let k = 1; k < layers.length; k++) {
      for (let i = 0; i < layers[k].length; i++) if (layers[k][i]) expect(layers[k - 1][i], `layer ${k} cell ${i}`).toBe(1);
    }
    expect(stackedDustAlpha(DUST_LAYERS)).toBeCloseTo(MAX_DUST_ALPHA, 2);
  });

  it('mottles the inside visibly between 0.04 and 0.22 and fades a ragged border', () => {
    const overlay = buildWildsOverlay(squarePatch(96, 4, 92))!;
    const layers = layerCounts(overlay, 96, 96);
    const alphaAt = (col: number, row: number) =>
      stackedDustAlpha(layers.reduce((n, cells) => n + cells[row * 96 + col], 0));
    const inside: number[] = [];
    for (let row = 12; row < 84; row++) for (let col = 12; col < 84; col++) inside.push(alphaAt(col, row));
    expect(Math.min(...inside)).toBeGreaterThanOrEqual(0.03);
    expect(Math.max(...inside)).toBeLessThanOrEqual(0.221);
    expect(Math.max(...inside) - Math.min(...inside)).toBeGreaterThan(0.12);
    const edge = Array.from({ length: 88 }, (_, i) => alphaAt(4 + i, 4));
    const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
    expect(mean(edge)).toBeLessThan(mean(inside) / 2);
    // The outermost row is not one straight band: some cells are clear, others already show dust.
    expect(edge.some((a) => a === 0)).toBe(true);
    const nextRows = Array.from({ length: 88 }, (_, i) => alphaAt(4 + i, 6));
    expect(new Set(nextRows.map((a) => a > 0)).size).toBe(2);
  });

  it('keeps visible dust on a 2-cell-wide stripe despite the edge fade', () => {
    const project = allLand(64, 64);
    project.wilds = new Uint8Array(project.terrain.length);
    for (let row = 0; row < 64; row++) project.wilds.fill(2, row * 64 + 20, row * 64 + 22);
    const layers = layerCounts(buildWildsOverlay(project)!, 64, 64);
    for (let row = 0; row < 64; row++) {
      for (const col of [20, 21]) {
        const count = layers.reduce((n, cells) => n + cells[row * 64 + col], 0);
        expect(count, `cell ${col},${row}`).toBeGreaterThanOrEqual(1);
      }
    }
  });

  /** A parchment map: Sea around Land whose left half is Forest and right half Grass, all painted with dust only. */
  function parchmentScene(): { project: MapProject; log: string[]; ctx: CanvasRenderingContext2D } {
    const project = createMapProject({ width: 128, height: 128 });
    for (let row = 4; row < 28; row++) {
      for (let col = 4; col < 28; col++) {
        const i = row * 32 + col;
        project.terrain[i] = TerrainCode.Land;
        project.biome[i] = col < 16 ? BiomeCode.Forest : BiomeCode.Grass;
      }
    }
    project.wilds = project.terrain.map((t) => (t === TerrainCode.Land ? 2 : 0));
    const { ctx, log } = recorder();
    return { project, log, ctx };
  }

  function expectDustBetween(log: string[]): void {
    const dust = log.findIndex((entry) => entry.startsWith('fillStyle=rgba(107,86,56,'));
    const firstDustFill = log.indexOf('fill()', dust);
    const grain = log.indexOf('GRAIN');
    const lastBiome = log.lastIndexOf('fill(evenodd)');
    const outlineWidth = log.lastIndexOf('lineWidth=1.5');
    const outline = log.indexOf('stroke()', outlineWidth);
    expect(dust).toBeGreaterThan(-1);
    expect(grain).toBeGreaterThan(-1);
    expect(lastBiome).toBeGreaterThan(-1);
    expect(outlineWidth).toBeGreaterThan(-1);
    expect(firstDustFill).toBeGreaterThan(lastBiome);
    expect(firstDustFill).toBeGreaterThan(grain);
    expect(firstDustFill).toBeLessThan(outline);
  }

  it('draws the dust after the biome fills and the paper grain and before the outline (Parchment)', () => {
    const { project, log, ctx } = parchmentScene();
    const geometry = buildCoastline(project, 'parchment');
    expect(geometry.biomes?.regions.length).toBeGreaterThanOrEqual(2);
    const look = buildPaperLook(project, 'parchment', undefined, geometry)!;
    expect(look).not.toBeNull();
    drawCoastline(ctx, geometry, 'parchment', look, () => log.push('GRAIN'));
    expectDustBetween(log);
  });

  it('keeps that order with a look while only Land is shown', () => {
    const { project, log, ctx } = parchmentScene();
    const geometry = buildCoastline(project, 'parchment');
    const look = buildPaperLook(project, 'parchment', undefined, geometry)!;
    drawVisibleCoastline(ctx, geometry, { land: true, water: false }, 'parchment', look, () => log.push('GRAIN'));
    expectDustBetween(log);
  });

  it('scatters grit on about 1 in 6 dust cells at alpha 0.25 to 0.4', () => {
    const overlay = buildWildsOverlay(allLand(128, 128, 2))!;
    const grit = overlay.grit.reduce((n, batch) => n + batch.rects.length / 4, 0);
    expect(grit / (128 * 128)).toBeGreaterThan(1 / 8);
    expect(grit / (128 * 128)).toBeLessThan(1 / 5);
    for (const batch of overlay.grit) {
      expect(batch.alpha).toBeGreaterThanOrEqual(0.25);
      expect(batch.alpha).toBeLessThanOrEqual(0.4);
    }
    expect(buildWildsOverlay(allLand(128, 128, 3))!.grit).toEqual([]);
  });

  it('uses a dust colour darker than every Land and biome colour of each theme', () => {
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      return 0.299 * r + 0.587 * g + 0.114 * b;
    };
    for (const theme of MAP_THEMES) {
      const palette = mapThemePalette(theme);
      const dust = luminance(wildsDustColor(theme));
      for (const ground of [palette.terrainColors[TerrainCode.Land], ...palette.biomeColors.slice(1)]) {
        expect(dust, `${theme} ${ground}`).toBeLessThan(luminance(ground));
      }
    }
  });

  it('is deterministic across builds and draws', () => {
    const draw = () => {
      const { ctx, log } = recorder();
      drawCoastline(ctx, buildCoastline(halfLand(64, 64)), 'coloured');
      return log;
    };
    const project = halfLand(64, 64);
    project.wilds = new Uint8Array(project.terrain.length);
    for (let i = 0; i < project.terrain.length; i++) if (project.terrain[i] === TerrainCode.Land) project.wilds[i] = 1;
    const once = recorder();
    drawCoastline(once.ctx, buildCoastline(project), 'coloured');
    const twice = recorder();
    drawCoastline(twice.ctx, buildCoastline(project), 'coloured');
    expect(twice.log).toEqual(once.log);
    expect(once.log.some((entry) => entry.includes(dustRgb))).toBe(true);
    expect(draw().some((entry) => entry.includes(dustRgb))).toBe(false);
  });

  it('draws nothing for a map without Wilds or with an all-zero raster, exactly as before', () => {
    const plain = halfLand();
    const zero = halfLand();
    zero.wilds = new Uint8Array(zero.terrain.length);
    expect(buildCoastline(zero)).toEqual(buildCoastline(plain));
    const a = recorder();
    const b = recorder();
    drawCoastline(a.ctx, buildCoastline(plain));
    drawCoastline(b.ctx, buildCoastline(zero));
    expect(b.log).toEqual(a.log);
  });

  it('hides Wilds with the Land layer', () => {
    const project = halfLand();
    project.wilds = new Uint8Array(project.terrain.length).map((_, i) => (project.terrain[i] === TerrainCode.Land ? 1 : 0));
    const geometry = buildCoastline(project);
    const hidden = recorder();
    drawVisibleCoastline(hidden.ctx, geometry, { land: false, water: true });
    expect(hidden.log.some((entry) => entry.includes(dustRgb))).toBe(false);
    const shown = recorder();
    drawVisibleCoastline(shown.ctx, geometry, { land: true, water: false });
    expect(shown.log.some((entry) => entry.includes(dustRgb))).toBe(true);
  });

  it('bounds the fill and stroke calls on a fully painted 2048 map', () => {
    const project = allLand(512, 512, 1);
    const { ctx, log } = recorder();
    drawCoastline(ctx, buildCoastline(project), 'coloured');
    const paints = log.filter((entry) => entry.startsWith('fill(') || entry.startsWith('stroke('));
    expect(paints.length).toBeGreaterThan(2);
    expect(paints.length).toBeLessThanOrEqual(40);
  });
});

describe('Wilds in project files and detail maps', () => {
  function painted(): MapProject {
    const project = halfLand();
    project.wilds = new Uint8Array(project.terrain.length);
    project.wilds[0] = 1;
    project.wilds[1] = 2;
    project.wilds[33] = 3;
    return project;
  }

  function withWilds(text: string, mutate: (wilds: Uint8Array) => Uint8Array | string): string {
    const file = JSON.parse(text) as Record<string, unknown>;
    const bytes = Uint8Array.from(atob(file['wilds'] as string), (c) => c.charCodeAt(0));
    const next = mutate(bytes);
    file['wilds'] = typeof next === 'string' ? next : btoa(String.fromCharCode(...next));
    return JSON.stringify(file);
  }

  it('round-trips the raster', () => {
    const project = painted();
    const parsed = parseProjectFile(serializeProject(project));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.project.wilds).toEqual(project.wilds);
  });

  it('writes no wilds key for a map without Wilds, so the file is unchanged', () => {
    const plain = halfLand();
    const zero = halfLand();
    zero.wilds = new Uint8Array(zero.terrain.length);
    expect(serializeProject(plain)).not.toContain('"wilds"');
    expect(serializeProject(zero)).toBe(serializeProject(plain));
    const parsed = parseProjectFile(serializeProject(plain));
    expect(parsed.ok && parsed.project.wilds).toBeUndefined();
  });

  it('rejects an unknown code, Wilds on Sea, a wrong length and version 1', () => {
    const text = serializeProject(painted());
    const code4 = parseProjectFile(withWilds(text, (w) => { w[0] = 4; return w; }));
    expect(code4).toEqual({ ok: false, error: 'wilds has an unknown code 4' });
    const onSea = parseProjectFile(withWilds(text, (w) => { w[31] = 1; return w; }));
    expect(onSea).toEqual({ ok: false, error: 'wilds must be 0 on cells whose terrain is not Land' });
    const short = parseProjectFile(withWilds(text, (w) => w.slice(1)));
    expect(short.ok).toBe(false);
    const v1 = JSON.parse(text) as Record<string, unknown>;
    v1['version'] = 1;
    expect(parseProjectFile(JSON.stringify(v1))).toEqual({ ok: false, error: 'the file has an unknown key "wilds"' });
    const v2 = JSON.parse(text) as Record<string, unknown>;
    v2['version'] = 2;
    delete v2['regions'];
    expect(parseProjectFile(JSON.stringify(v2)).ok).toBe(true);
  });

  it('writes 0 for Wilds on non-Land cells and skips a raster of the wrong length, so Save always opens', () => {
    const project = halfLand();
    project.wilds = new Uint8Array(project.terrain.length);
    project.wilds[0] = 2;
    project.wilds[31] = 1;
    expect(project.terrain[31]).toBe(TerrainCode.Sea);
    const parsed = parseProjectFile(serializeProject(project));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.project.wilds![0]).toBe(2);
      expect(parsed.project.wilds![31]).toBe(0);
    }
    project.wilds = new Uint8Array(3).fill(1);
    expect(serializeProject(project)).not.toContain('"wilds"');
  });

  it('keeps detail Wilds on Land only with coastline detail, and the detail round-trips', () => {
    const source = halfLand(64, 64);
    source.wilds = source.terrain.map((t) => (t === TerrainCode.Land ? 1 : 0));
    const detail = buildDetailProject(source, {
      name: 'Coast', area: { x: 64, y: 64, width: 128, height: 128 }, scale: 2, addCoastlineDetail: true, seed: 5,
    });
    expect(detail.wilds).toBeDefined();
    let painted = 0;
    for (let i = 0; i < detail.terrain.length; i++) {
      if (detail.wilds![i] === 0) continue;
      painted++;
      expect(detail.terrain[i], `cell ${i}`).toBe(TerrainCode.Land);
    }
    expect(painted).toBeGreaterThan(0);
    const parsed = parseProjectFile(serializeProject(detail));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.project.wilds).toEqual(detail.wilds);
  });

  it('resamples Wilds into a detail map', () => {
    const source = allLand(64, 64, 2);
    const detail = buildDetailProject(source, { name: 'Detail', area: { x: 64, y: 64, width: 128, height: 128 }, scale: 2, addCoastlineDetail: false });
    expect(detail.wilds?.length).toBe(detail.terrain.length);
    for (let i = 0; i < detail.terrain.length; i++) {
      expect(detail.wilds![i]).toBe(detail.terrain[i] === TerrainCode.Land ? 2 : 0);
    }
    expect(buildDetailProject(allLand(64, 64), { name: 'Detail', area: { x: 64, y: 64, width: 128, height: 128 }, scale: 2, addCoastlineDetail: false }).wilds)
      .toBeUndefined();
  });
});
