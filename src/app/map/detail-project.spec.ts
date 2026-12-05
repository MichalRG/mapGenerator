import { TerrainCode, BiomeCode } from './catalog';
import { buildCoastline } from './coastline';
import { distanceToSegment } from './coordinates';
import { type DetailOptions } from './detail-options';
import { buildDetailProject } from './detail-project';
import { createMapProject, CELL_SIZE } from './map-project';
import { MAX_LABEL_SIZE } from './labels';
import { MAX_SYMBOL_SCALE } from './symbols';
import { MAX_PATH_WIDTH } from './paths';
import { parseProjectFile, serializeProject } from './project-file';
import { hitTestPath } from './path-geometry';
import { hitTestRegion } from './region-geometry';

function projectOptions(): DetailOptions {
  return { area: { x: 64, y: 64, width: 128, height: 128 }, scale: 2, name: 'Amber Coast', addCoastlineDetail: false };
}

function sameProjectBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

describe('DT1 editable detail construction', () => {
  it('does not carry the source generation provenance into the detail map', () => {
    const source = createMapProject({ width: 256, height: 256 });
    source.settings.generation = { generatorVersion: 1, options: { seed: 42, style: 'islands', landAmount: 0.4, decorate: true } };
    const detail = buildDetailProject(source, projectOptions());
    expect(Object.hasOwn(detail.settings, 'generation')).toBe(false);
    expect(source.settings.generation?.options.seed).toBe(42);
  });

  it('keeps a resource inside the area, scaled like the other symbols, with the Resources layer settings', () => {
    const source = createMapProject({ width: 256, height: 256 });
    source.symbols.push({ kind: 'resource-gold', x: 100, y: 120, scale: 1, name: 'Gold vein' }, { kind: 'resource-fish', x: 10, y: 10, scale: 1 });
    source.settings.hiddenLayers = ['resources'];
    source.settings.layerOrder = ['labels', 'symbols', 'resources', 'paths', 'regions'];
    const detail = buildDetailProject(source, projectOptions());
    expect(detail.symbols).toEqual([{ kind: 'resource-gold', x: 72, y: 112, scale: 2, name: 'Gold vein' }]);
    expect(detail.settings.hiddenLayers).toEqual(['resources']);
    expect(detail.settings.layerOrder).toEqual(['labels', 'symbols', 'resources', 'paths', 'regions']);
  });

  it('keeps a crest inside the area with its opacity and an imported crest, with the Crests layer settings', () => {
    const source = createMapProject({ width: 256, height: 256 });
    source.assets = [{ id: 'icon-1', name: 'Mine', data: 'data:image/png;base64,iVBORw0KGgo=' }];
    source.symbols.push(
      { kind: 'crest-lion', x: 100, y: 120, scale: 1, opacity: 0.6, name: 'House Leo' },
      { kind: 'custom', asset: 'icon-1', x: 110, y: 110, scale: 0.5, crest: true },
      { kind: 'crest-rose', x: 10, y: 10, scale: 1 },
    );
    source.settings.lockedLayers = ['crests'];
    source.settings.layerOrder = ['crests', 'labels', 'symbols', 'paths', 'regions'];
    const detail = buildDetailProject(source, projectOptions());
    expect(detail.symbols).toEqual([
      { kind: 'crest-lion', x: 72, y: 112, scale: 2, opacity: 0.6, name: 'House Leo' },
      { kind: 'custom', asset: 'icon-1', x: 92, y: 92, scale: 1, crest: true },
    ]);
    expect(detail.settings.lockedLayers).toEqual(['crests']);
    expect(detail.settings.layerOrder).toEqual(['crests', 'labels', 'symbols', 'paths', 'regions']);
  });

  it('rescales the map scale to the detail area and the grid size by the detail scale', () => {
    const source = createMapProject({ width: 256, height: 256 });
    source.settings.mapScale = { distance: 512, unit: 'km' };
    source.settings.scaleBar = true;
    source.settings.grid = { shape: 'hex', size: 40 };
    const detail = buildDetailProject(source, projectOptions());
    expect(detail.settings.mapScale).toEqual({ distance: 256, unit: 'km' });
    expect(detail.settings.scaleBar).toBe(true);
    expect(detail.settings.grid).toEqual({ shape: 'hex', size: 80 });
    expect(source.settings.mapScale).toEqual({ distance: 512, unit: 'km' });
    expect(source.settings.grid).toEqual({ shape: 'hex', size: 40 });
    source.settings.grid = { shape: 'square', size: 1000 };
    expect(buildDetailProject(source, projectOptions()).settings.grid).toEqual({ shape: 'square', size: 1024 });
    delete source.settings.mapScale;
    delete source.settings.grid;
    const plain = buildDetailProject(source, projectOptions()).settings;
    expect(Object.hasOwn(plain, 'mapScale')).toBe(false);
    expect(Object.hasOwn(plain, 'grid')).toBe(false);
  });

  it('DT1 copies boundary anchors scales and clamps item sizes and preserves notes without aliasing', () => {
    const source = createMapProject({ width: 256, height: 256 });
    source.symbols.push(
      { kind: 'castle', x: 64, y: 64, scale: 1, name: 'North Castle', description: 'North watch' },
      { kind: 'tower', x: 192, y: 192, scale: MAX_SYMBOL_SCALE, name: 'Boundary Tower' },
      { kind: 'city', x: 63, y: 100, scale: 1 },
    );
    source.labels.push(
      { text: 'Amber Bay', x: 100, y: 100, size: 24, font: 'serif', bold: true, italic: true, color: 'sepia',
        halo: false, letterSpacing: 3, curve: 40, name: 'Bay', description: 'Old bay' },
      { text: 'Limit', x: 192, y: 64, size: MAX_LABEL_SIZE, font: 'sans', bold: false, italic: false,
        color: 'blue', halo: true, letterSpacing: 0 },
      { text: 'Outside', x: 193, y: 100, size: 24, font: 'serif', bold: false, italic: false,
        color: 'ink', halo: true, letterSpacing: 0 },
    );
    const snapshot = serializeProject(source), detail = buildDetailProject(source, projectOptions());
    expect(detail.width).toBe(projectOptions().area.width * projectOptions().scale);
    expect(detail.height).toBe(projectOptions().area.height * projectOptions().scale);
    expect(detail.cellSize).toBe(CELL_SIZE);
    expect(detail.symbols).toEqual([
      { kind: 'castle', x: 0, y: 0, scale: 2, name: 'North Castle', description: 'North watch' },
      { kind: 'tower', x: detail.width, y: detail.height, scale: MAX_SYMBOL_SCALE, name: 'Boundary Tower' },
    ]);
    expect(detail.labels).toHaveLength(2);
    expect(detail.labels[0]).toEqual({ ...source.labels[0], x: 72, y: 72, size: 48 });
    expect(detail.labels[1].size).toBe(MAX_LABEL_SIZE);
    expect(detail.labels[1].x).toBe(detail.width);
    expect(serializeProject(source)).toBe(snapshot);
    detail.symbols[0].description = 'Changed detail';
    detail.labels[0].text = 'Changed text';
    detail.terrain[0] = TerrainCode.Land;
    expect(serializeProject(source)).toBe(snapshot);
  });

  it('DT1 keeps contained curves and clips an outside-point crossing path and enclosing region into valid editable data', () => {
    const source = createMapProject({ width: 256, height: 256 });
    source.paths.push(
      { kind: 'river', width: MAX_PATH_WIDTH, points: [{ x: 80, y: 80 }, { x: 100, y: 110 }, { x: 140, y: 130 }] },
      { kind: 'road', width: 4, points: [{ x: 0, y: 128 }, { x: 256, y: 128 }] },
    );
    source.regions.push({
      kind: 'kingdom', color: 'gold', borderStyle: 'dashed', name: 'Amber Kingdom', description: 'Coastal kingdom',
      points: [{ x: 16, y: 16 }, { x: 240, y: 16 }, { x: 240, y: 240 }, { x: 16, y: 240 }],
    }, {
      kind: 'province', color: 'slate', borderStyle: 'solid', name: 'Inner province',
      points: [{ x: 80, y: 80 }, { x: 160, y: 80 }, { x: 160, y: 160 }, { x: 80, y: 160 }],
    });
    const detail = buildDetailProject(source, projectOptions());
    expect(detail.paths[0].points).toEqual(source.paths[0].points.map((p) => ({ x: (p.x - 64) * 2, y: (p.y - 64) * 2 })));
    expect(Object.hasOwn(detail.paths[0], 'geometry')).toBe(false);
    expect(detail.paths[0].width).toBe(MAX_PATH_WIDTH);
    expect(detail.paths[1]).toMatchObject({ kind: 'road', width: 8, geometry: 'linear' });
    expect(hitTestPath([detail.paths[1]], { x: 128, y: 128 }, 4)).toBe(0);
    expect(detail.regions[0]).toMatchObject({ kind: 'kingdom', name: 'Amber Kingdom', description: 'Coastal kingdom', ringStarts: [0] });
    expect(detail.regions[1]).toEqual({
      ...source.regions[1],
      points: source.regions[1].points.map((p) => ({ x: (p.x - 64) * 2, y: (p.y - 64) * 2 })),
    });
    expect(hitTestRegion([detail.regions[0]], { x: 128, y: 128 }, 4)).toBe(0);
    for (const item of [...detail.paths, ...detail.regions]) {
      for (const p of item.points) {
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(detail.width);
        expect(p.y).toBeLessThanOrEqual(detail.height);
      }
    }
    const reopened = parseProjectFile(serializeProject(detail));
    if (!reopened.ok) throw new Error(reopened.error);
    expect(reopened.project.paths).toEqual(detail.paths);
    expect(reopened.project.regions).toEqual(detail.regions);
    detail.paths[0].points[0].x++;
    expect(source.paths[0].points[0].x).toBe(80);
    detail.regions[1].points[0].x++;
    expect(source.regions[1].points[0].x).toBe(80);
  });

  it('DT1 retains disconnected path fragments region pieces and holes without joining their geometry', () => {
    const source = createMapProject({ width: 256, height: 256 });
    // Existing v4 geometry can itself be the world of another detail.
    Object.assign(source.settings, { detailOf: { parentTitle: 'Ancestor', x: 0, y: 0, width: 128, height: 128, scale: 2 } });
    source.paths.push(Object.assign({
      kind: 'road' as const, width: 4,
      points: [{ x: 0, y: 90 }, { x: 256, y: 90 }, { x: 256, y: 160 }, { x: 0, y: 160 }],
    }, { geometry: 'linear' as const }));
    source.regions.push(Object.assign({
      kind: 'kingdom' as const, color: 'gold' as const, borderStyle: 'dashed' as const, name: 'Twin shores',
      points: [
        { x: 32, y: 70 }, { x: 100, y: 70 }, { x: 100, y: 120 }, { x: 32, y: 120 },
        { x: 140, y: 140 }, { x: 220, y: 140 }, { x: 220, y: 185 }, { x: 140, y: 185 },
        { x: 150, y: 150 }, { x: 175, y: 150 }, { x: 175, y: 175 }, { x: 150, y: 175 },
      ],
    }, { ringStarts: [0, 4, 8] }));
    const detail = buildDetailProject(source, projectOptions());
    expect(detail.paths).toHaveLength(2);
    expect(hitTestPath(detail.paths, { x: 128, y: 52 }, 16)).toBeGreaterThanOrEqual(0);
    expect(hitTestPath(detail.paths, { x: 128, y: 192 }, 16)).toBeGreaterThanOrEqual(0);
    expect(hitTestPath(detail.paths, { x: 128, y: 128 }, 16)).toBe(-1);
    expect(detail.regions).toHaveLength(1);
    expect(detail.regions[0].name).toBe('Twin shores');
    expect(hitTestRegion(detail.regions, { x: 40, y: 60 }, 16)).toBe(0);
    expect(hitTestRegion(detail.regions, { x: 162, y: 180 }, 16)).toBe(0);
    expect(hitTestRegion(detail.regions, { x: 128, y: 128 }, 16)).toBe(-1);
    expect(hitTestRegion(detail.regions, { x: 197, y: 197 }, 16)).toBe(-1);
    const reopened = parseProjectFile(serializeProject(detail));
    if (!reopened.ok) throw new Error(reopened.error);
    expect(reopened.project.regions).toEqual(detail.regions);
    expect(reopened.project.paths).toEqual(detail.paths);
  });

  it('DT1 copies only referenced icons all textures appearance and hidden locked items into fresh records', () => {
    const source = createMapProject({ width: 256, height: 256 });
    const data = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><path d="M0 0L4 4"/></svg>');
    source.assets = [{ id: 'icon-1', name: 'Used', data }, { id: 'icon-2', name: 'Unused', data }];
    source.symbols.push({ kind: 'custom', asset: 'icon-1', x: 80, y: 80, scale: 1 });
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=';
    source.textures = { land: { name: 'Paper', data: png }, sea: { name: 'Sea', data: png } };
    Object.assign(source.settings, {
      name: 'Northreach', description: 'A world', theme: 'parchment', borderFrame: true, compassRose: true,
      hiddenLayers: ['symbols'], lockedLayers: ['symbols'], layerOrder: ['regions', 'paths', 'symbols', 'labels'],
      detailOf: { parentTitle: 'Older world', x: 0, y: 0, width: 128, height: 128, scale: 2 }, detailSeed: 1,
      softCoast: true, softCoastStyle: { strength: 1.5, width: 0.75, landColor: '#e8d39a', waterColor: '#40e0d0' },
      coastlineColor: '#8b4513', waterColors: { sea: '#1e6fa8', water: '#7fc8e0' },
    });
    const detail = buildDetailProject(source, projectOptions());
    expect(detail.assets).toEqual([source.assets[0]]);
    expect(detail.textures).toEqual(source.textures);
    expect(detail.symbols[0]).toMatchObject({ kind: 'custom', asset: 'icon-1', x: 32, y: 32 });
    expect(detail.settings).toMatchObject({
      name: 'Amber Coast', description: 'A world', theme: 'parchment', borderFrame: true, compassRose: true,
      hiddenLayers: ['symbols'], lockedLayers: ['symbols'], layerOrder: ['regions', 'paths', 'symbols', 'labels'],
      detailOf: { parentTitle: 'Northreach', ...projectOptions().area, scale: 2 },
    });
    expect(Object.hasOwn(detail.settings, 'detailSeed')).toBe(false);
    expect(detail.settings).not.toBe(source.settings);
    expect(detail.settings.hiddenLayers).not.toBe(source.settings.hiddenLayers);
    expect(detail.settings.lockedLayers).not.toBe(source.settings.lockedLayers);
    expect(detail.settings.layerOrder).not.toBe(source.settings.layerOrder);
    expect(detail.settings.softCoast).toBe(true);
    expect(detail.settings.softCoastStyle).toEqual({ strength: 1.5, width: 0.75, landColor: '#e8d39a', waterColor: '#40e0d0' });
    expect(detail.settings.coastlineColor).toBe('#8b4513');
    expect(detail.settings.waterColors).toEqual({ sea: '#1e6fa8', water: '#7fc8e0' });
    expect(detail.settings.waterColors).not.toBe(source.settings.waterColors);
    expect(detail.settings.softCoastStyle).not.toBe(source.settings.softCoastStyle);
    expect(detail.assets![0]).not.toBe(source.assets[0]);
    expect(detail.textures!.land).not.toBe(source.textures.land);
    const reopened = parseProjectFile(serializeProject(detail));
    if (!reopened.ok) throw new Error(reopened.error);
    expect(reopened.project.assets).toEqual(detail.assets);
    expect(reopened.project.textures).toEqual(detail.textures);
    expect(reopened.project.settings).toEqual(detail.settings);
  });

  it('DT1 seeded roughness is repeatable stays within one detail cell of real coast and is absent when off', () => {
    const source = createMapProject({ width: 256, height: 256 });
    source.settings.name = 'Northreach';
    for (let row = 0; row < source.rows; row++) {
      for (let col = 0; col < source.columns; col++) {
        if (col + row < source.columns) {
          source.terrain[row * source.columns + col] = TerrainCode.Land;
          source.biome[row * source.columns + col] = BiomeCode.Grass;
        }
      }
    }
    const options = projectOptions();
    const plain = buildDetailProject(source, options);
    const roughOptions = { ...options, addCoastlineDetail: true, seed: 12345 };
    const first = buildDetailProject(source, roughOptions), second = buildDetailProject(source, roughOptions);
    expect(sameProjectBytes(first.terrain, second.terrain)).toBe(true);
    expect(sameProjectBytes(first.biome, second.biome)).toBe(true);
    expect(first.settings).toMatchObject({ detailSeed: 12345 });
    expect(Object.hasOwn(plain.settings, 'detailSeed')).toBe(false);
    const contours = buildCoastline(source).contours;
    let changed = 0;
    for (let row = 0; row < first.rows; row++) {
      for (let col = 0; col < first.columns; col++) {
        const index = row * first.columns + col;
        if (first.terrain[index] !== TerrainCode.Land) expect(first.biome[index]).toBe(BiomeCode.None);
        if (first.terrain[index] === plain.terrain[index]) continue;
        changed++;
        const p = { x: options.area.x + (col + 0.5) * CELL_SIZE / options.scale,
          y: options.area.y + (row + 0.5) * CELL_SIZE / options.scale };
        let distance = Infinity;
        for (const contour of contours) {
          for (let i = 0; i < contour.points.length - 2; i += 2) {
            distance = Math.min(distance, distanceToSegment(p,
              { x: contour.points[i], y: contour.points[i + 1] },
              { x: contour.points[i + 2], y: contour.points[i + 3] }));
          }
        }
        expect(distance * options.scale).toBeLessThanOrEqual(CELL_SIZE + 1e-6);
      }
    }
    expect(changed).toBeGreaterThan(0);
    const written = JSON.parse(serializeProject(first)) as { settings: Record<string, unknown> };
    expect(written.settings['detailSeed']).toBe(12345);
  });
});
