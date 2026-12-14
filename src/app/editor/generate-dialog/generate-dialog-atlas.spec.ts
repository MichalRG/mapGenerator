/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { TestBed } from '@angular/core/testing';
import { ATLAS_THEMES } from '../../map/atlas-themes';
import { TerrainCode, BiomeCode } from '../../map/catalog';
import { mapToCellIndex } from '../../map/coordinates';
import { findIceDragonCave, ICE_DRAGON_CAVE_NAME } from '../../map/ice-dragon-cave';
import { connectedIslandCells, DRAGON_ISLE_NAME, PIRATE_HARBOUR_NAME } from '../../map/island-chain';
import { generateLandmass } from '../../map/landmass';
import { createMapProject } from '../../map/map-project';
import { sampleStyledPath } from '../../map/path-geometry';
import { parseProjectFile, serializeProject } from '../../map/project-file';
import { ISO_SETTLEMENT_KINDS } from '../../map/symbol-categories';
import { projectTheme } from '../../map/themes';
import { prepareAtlas } from '../atlas-generation';
import { EditorStore } from '../editor-store';
import { GenerateDialog } from './generate-dialog';

function parseMap(text: string) {
  const parsed = parseProjectFile(text);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.project;
}

describe('themed atlas generation', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(ATLAS_THEMES)('generates new geography and preserves the style of $name', ({ id }) => {
    const atlas = { theme: id, seed: 0 } as const;
    const { project, options } = prepareAtlas(atlas);
    const original = generateLandmass(options, project);
    const repeated = generateLandmass(options, project);
    const varied = generateLandmass({ ...options, seed: 71 }, project);
    const differences = varied.terrain.reduce((count, cell, index) =>
      count + Number(cell !== original.terrain[index] || varied.biome[index] !== original.biome[index]), 0);
    expect(differences).toBeGreaterThan(original.terrain.length * 0.12);
    expect(repeated.terrain).toEqual(original.terrain);
    expect(repeated.symbols).toEqual(original.symbols);
    expect(varied.labels?.map(({ text }) => text)).not.toEqual(original.labels?.map(({ text }) => text));
    expect(original.terrain).toContain(TerrainCode.Land);
    for (const result of [original, varied]) {
      const kinds = result.symbols.map((symbol) => symbol.kind);
      expect(kinds.some((kind) => kind === 'iso-peak' || kind === 'iso-range' || kind === 'iso-snowy-peak')).toBe(true);
      for (const kind of ['mountain', 'mountain-trio', 'mountain-range', 'snowy-peak',
        'iso-peak-outlined', 'iso-range-outlined', 'iso-snowy-peak-outlined']) {
        expect(kinds).not.toContain(kind);
      }
      const settlementCount = result.settlementCount ?? 0;
      expect(settlementCount).toBeGreaterThan(0);
      for (const settlement of result.symbols.slice(0, settlementCount)) {
        expect(ISO_SETTLEMENT_KINDS).toContain(settlement.kind);
      }
      if (id === 'lanternwake-isles') {
        expect(result.terrain).toContain(TerrainCode.Sea);
        const pirates = result.symbols.filter((symbol) => symbol.kind === 'pirate-ship');
        expect(pirates.length).toBeGreaterThanOrEqual(2);
        expect(pirates.length).toBeLessThanOrEqual(3);
        for (const ship of pirates) {
          expect(Math.min(ship.x, ship.y, project.width - ship.x, project.height - ship.y))
            .toBeGreaterThanOrEqual(68);
          expect(result.terrain[Math.floor(ship.y / project.cellSize) * project.columns +
            Math.floor(ship.x / project.cellSize)]).toBe(TerrainCode.Sea);
        }
        expect(parseMap(serializeProject({ ...project, symbols: pirates })).symbols).toEqual(pirates);
      } else {
        expect(result.terrain).not.toContain(TerrainCode.Sea);
        expect(result.terrain).toContain(TerrainCode.Water);
      }
    }
    if (id === 'frostglass-crown') expect(original.biome).toContain(BiomeCode.Snow);
    if (id === 'saffron-basin') expect(original.biome).toContain(BiomeCode.Sand);

    const styled = prepareAtlas({ ...atlas, style: 'monochrome' });
    expect(styled.options).toEqual(options);
    expect(styled.project.settings.borderFrameOptions).toEqual(project.settings.borderFrameOptions);
    const restored = parseMap(serializeProject(styled.project));
    expect(projectTheme(restored)).toBe('monochrome');
    expect(restored.settings.atlasGeneration).toEqual({ ...atlas, style: 'monochrome' });
  });

  it('uses Frostglass Crown hill artwork suited to the biome without moving it', async () => {
    TestBed.configureTestingModule({ providers: [EditorStore] });
    const store = TestBed.inject(EditorStore);
    const atlas = { theme: 'frostglass-crown', seed: 71 } as const;
    const { project, options } = prepareAtlas(atlas);
    const result = generateLandmass(options, project);
    store.setGenerationClient({
      generate: async () => result,
      dispose() {},
    });

    expect(await store.generateAtlasFromDialog(atlas)).toBe('applied');
    const map = parseMap(serializeProject(store.project));
    const hills = result.symbols.filter(({ kind }) => kind === 'iso-hill' || kind === 'iso-foothills');
    const biomeAt = ({ x, y }: { x: number; y: number }) => map.biome[mapToCellIndex(map, x, y)];
    const hillKinds = new Set(['iso-hill', 'iso-foothills', 'iso-snowy-hill', 'iso-snowy-foothills']);
    const duneKinds = new Set(['dune', 'dune-pair', 'dune-field']);
    const positions = new Map(map.symbols.filter(({ kind }) => hillKinds.has(kind) || duneKinds.has(kind))
      .map((symbol) => [`${symbol.x},${symbol.y}`, symbol]));
    const allKinds = new Set<string>();
    for (const hill of hills) {
      const after = positions.get(`${hill.x},${hill.y}`)!;
      expect(after).toEqual({ ...hill, kind: after.kind });
      allKinds.add(after.kind);

      const nearby = new Uint16Array(BiomeCode.Hills + 1);
      const radius = Math.ceil(24 * hill.scale / map.cellSize) * map.cellSize;
      for (let y = -radius; y <= radius; y += map.cellSize) {
        for (let x = -radius; x <= radius; x += map.cellSize) {
          if (x * x + y * y > radius * radius) continue;
          const biome = biomeAt({ x: hill.x + x, y: hill.y + y });
          if (biome !== undefined) nearby[biome]++;
        }
      }
      const green = nearby[BiomeCode.Grass] + nearby[BiomeCode.Forest] + nearby[BiomeCode.Swamp];
      const snow = nearby[BiomeCode.Snow];
      const sand = nearby[BiomeCode.Sand];
      if (snow > green + sand) {
        expect(after.kind).toBe(hill.kind === 'iso-hill' ? 'iso-snowy-hill' : 'iso-snowy-foothills');
      } else if (sand > green + snow) {
        expect(after.kind).toBe(hill.kind === 'iso-hill' ? 'dune' : 'dune-field');
      } else {
        expect(after.kind).toBe(hill.kind);
      }
    }
    expect(allKinds).toContain('iso-hill');
    expect(allKinds).toContain('iso-snowy-hill');
    expect(allKinds).toContain('dune');
    expect(map.symbols.some((symbol) => duneKinds.has(symbol.kind) && biomeAt(symbol) === BiomeCode.Sand)).toBe(true);
    expect(map.terrain).toEqual(result.terrain);
    expect(map.biome).toEqual(result.biome);
  });

  it('rolls for an ice dragon cave on about one in five seeds and requires a snowy peak', () => {
    const snowfield = createMapProject({ width: 320, height: 260 });
    snowfield.terrain.fill(TerrainCode.Land);
    snowfield.biome.fill(BiomeCode.Snow);
    expect(findIceDragonCave(2, snowfield)).toBeUndefined();
    snowfield.symbols = [{ kind: 'iso-snowy-peak', x: 160, y: 120, scale: 1 }];
    const sites = Array.from({ length: 1000 }, (_, seed) => findIceDragonCave(seed, snowfield)).filter(Boolean);
    expect(sites.length).toBeGreaterThan(170);
    expect(sites.length).toBeLessThan(230);
    expect(findIceDragonCave(2, snowfield)).toEqual(findIceDragonCave(2, snowfield));
    snowfield.biome.fill(BiomeCode.Forest);
    expect(findIceDragonCave(2, snowfield)).toBeUndefined();
  });

  it('embeds a single labelled cave and Ice Blue dragon by a snowy peak in Frostglass Crown', async () => {
    TestBed.configureTestingModule({ providers: [EditorStore] });
    const store = TestBed.inject(EditorStore);
    store.setGenerationClient({
      generate: async ({ options, width, height }) => generateLandmass(options, { width, height }),
      dispose() {},
    });
    const art = vi.fn(async (url: URL) =>
      new Response(Uint8Array.from(readFileSync(`public${url.pathname}`)).buffer));
    vi.stubGlobal('fetch', art);

    expect(await store.generateAtlasFromDialog({ theme: 'frostglass-crown', seed: 0 })).toBe('applied');
    expect(store.project.symbols.some(({ name }) => name === ICE_DRAGON_CAVE_NAME)).toBe(false);
    expect(art).not.toHaveBeenCalled();

    expect(await store.generateAtlasFromDialog({ theme: 'frostglass-crown', seed: 2 })).toBe('applied');
    expect(art).toHaveBeenCalledOnce();
    expect(art.mock.calls[0][0].pathname).toBe('/atlas/perched-dragon-ice-blue.png');
    const map = parseMap(serializeProject(store.project));
    const caves = map.symbols.filter(({ name }) => name === ICE_DRAGON_CAVE_NAME);
    const dragons = map.symbols.filter(({ name }) => name === 'Ice Dragon');
    expect(caves).toHaveLength(1);
    expect(dragons).toHaveLength(1);
    expect(caves[0].kind).toBe('iso-cave');
    expect(dragons[0]).toMatchObject({ kind: 'custom', asset: 'atlas-perched-dragon-ice-blue' });
    expect(map.assets?.find(({ id }) => id === 'atlas-perched-dragon-ice-blue')?.name).toBe('Perched Dragon (Ice Blue)');
    for (const { x, y } of [...caves, ...dragons]) {
      const cell = mapToCellIndex(map, x, y);
      expect(map.terrain[cell]).toBe(TerrainCode.Land);
      expect(map.biome[cell]).toBe(BiomeCode.Snow);
    }
    expect(map.symbols.some(({ kind, x, y }) =>
      kind === 'iso-snowy-peak' && Math.hypot(x - caves[0].x, y - caves[0].y) <= 52)).toBe(true);
    expect(map.labels.filter(({ text }) => text === ICE_DRAGON_CAVE_NAME)).toHaveLength(1);
  });

  it('generates editable curved routes through the sea and leaves the hidden harbour off the chart', async () => {
    TestBed.configureTestingModule({ providers: [EditorStore] });
    const store = TestBed.inject(EditorStore);
    store.setGenerationClient({
      generate: async ({ options, width, height }) => generateLandmass(options, { width, height }),
      dispose() {},
    });

    vi.stubGlobal('fetch', vi.fn(async (url: URL) =>
      new Response(Uint8Array.from(readFileSync(`public${url.pathname}`)).buffer)));

    for (const seed of [1, 2, 71]) {
      expect(await store.generateAtlasFromDialog({ theme: 'lanternwake-isles', seed })).toBe('applied');
      const map = parseMap(serializeProject(store.project));
      const routes = map.paths.filter(({ kind }) => kind === 'sea-route');
      expect(routes.length).toBeGreaterThan(0);
      expect(routes.length).toBeLessThanOrEqual(5);
      const harbour = map.symbols.find(({ name }) => name === PIRATE_HARBOUR_NAME);
      let allInSea = true;
      let clearOfHarbour = true;
      for (const route of routes) {
        expect(route.geometry).toBeUndefined();
        expect(route.points.length).toBeGreaterThanOrEqual(3);
        const samples = sampleStyledPath(route);
        expect(samples.length).toBeGreaterThan(route.points.length);
        for (const [i, a] of samples.slice(0, -1).entries()) {
          const b = samples[i + 1];
          const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y));
          for (let step = 0; step <= steps; step++) {
            const x = a.x + (b.x - a.x) * step / steps;
            const y = a.y + (b.y - a.y) * step / steps;
            allInSea &&= map.terrain[mapToCellIndex(map, x, y)] === TerrainCode.Sea;
            if (harbour) clearOfHarbour &&= Math.hypot(x - harbour.x, y - harbour.y) >= 116;
          }
        }
      }
      expect(allInSea).toBe(true);
      expect(clearOfHarbour).toBe(true);
    }

    expect(await store.generateAtlasFromDialog({ theme: 'lanternwake-isles', seed: 1, style: 'monochrome' })).toBe('applied');
    const inkRoutes = store.project.paths.filter(({ kind }) => kind === 'sea-route');
    expect(await store.generateAtlasFromDialog({ theme: 'lanternwake-isles', seed: 1 })).toBe('applied');
    expect(store.project.paths.filter(({ kind }) => kind === 'sea-route')).toEqual(inkRoutes);
  });

  it('leaves the pirate harbour as the sole settlement on its foggy island', async () => {
    TestBed.configureTestingModule({ providers: [EditorStore] });
    const store = TestBed.inject(EditorStore);
    store.setGenerationClient({
      generate: async ({ options, width, height }) => generateLandmass(options, { width, height }),
      dispose() {},
    });

    expect(await store.generateAtlasFromDialog({ theme: 'lanternwake-isles', seed: 1 })).toBe('applied');
    const map = parseMap(serializeProject(store.project));
    const harbour = map.symbols.find((symbol) => symbol.name === 'Smuggler’s Haven')!;
    const fog = map.symbols.filter((symbol) => symbol.kind === 'fog');
    const terrainAt = ({ x, y }: { x: number; y: number }) =>
      map.terrain[Math.floor(y / map.cellSize) * map.columns + Math.floor(x / map.cellSize)];
    expect(harbour.kind).toBe('iso-port');
    expect(harbour.description).toContain('narrow entrance');
    expect(terrainAt(harbour)).toBe(TerrainCode.Land);
    expect(fog.length).toBeGreaterThanOrEqual(3);
    expect(fog.some((patch) => terrainAt(patch) === TerrainCode.Sea)).toBe(true);
    const island = connectedIslandCells(map.terrain, map.columns, map.rows, [harbour]);
    const settlements = map.symbols.filter((symbol) => ISO_SETTLEMENT_KINDS.some((kind) => kind === symbol.kind));
    expect(settlements.filter(({ x, y }) => island[mapToCellIndex(map, x, y)])).toEqual([harbour]);
    expect(settlements.length).toBeGreaterThan(1);
    const waves = map.symbols.filter(({ kind }) => kind === 'sea-waves');
    expect(waves.length).toBeGreaterThan(0);
    expect(waves.every((wave) => terrainAt(wave) === TerrainCode.Sea)).toBe(true);
    expect(map.assets).toBeUndefined();
    expect(map.labels.some((label) => label.text === harbour.name)).toBe(false);
    expect(map.paths.some(({ kind, points }) =>
      kind === 'road' && points.some(({ x, y }) => x === harbour.x && y === harbour.y))).toBe(false);

    expect(await store.generateAtlasFromDialog({ theme: 'lanternwake-isles', seed: 2 })).toBe('applied');
    expect(store.project.symbols.some(({ kind, name }) => kind === 'fog' || name === harbour.name)).toBe(false);
  });

  it.each([[0, 'kraken'], [158, 'leviathan']] as const)('embeds one editable %s atlas encounter', async (seed, creature) => {
    TestBed.configureTestingModule({ providers: [EditorStore] });
    const store = TestBed.inject(EditorStore);
    store.setGenerationClient({
      generate: async ({ options, width, height }) => generateLandmass(options, { width, height }),
      dispose() {},
    });
    const load = vi.fn(async (_url: URL) => {
      const bytes = Uint8Array.from(readFileSync(`public/atlas/${creature}.png`));
      return new Response(bytes.buffer);
    });
    vi.stubGlobal('fetch', load);

    expect(await store.generateAtlasFromDialog({ theme: 'lanternwake-isles', seed })).toBe('applied');
    expect(load).toHaveBeenCalledOnce();
    expect(load.mock.calls[0][0].pathname).toBe(`/atlas/${creature}.png`);
    const map = parseMap(serializeProject(store.project));
    const [monster] = map.symbols.filter(({ kind }) => kind === 'custom');
    const harbour = map.symbols.find(({ name }) => name === 'Smuggler’s Haven')!;
    expect(map.symbols.filter(({ kind }) => kind === 'custom')).toHaveLength(1);
    expect(monster.asset).toBe(`atlas-${creature}`);
    expect(map.assets?.find(({ id }) => id === monster.asset)?.data).toMatch(/^data:image\/png;base64,/);
    expect(map.terrain[mapToCellIndex(map, monster.x, monster.y)]).toBe(TerrainCode.Sea);
    expect(Math.hypot(monster.x - harbour.x, monster.y - harbour.y)).toBeLessThanOrEqual(275);
  });

  it('can generate a Dragon Isle without a pirate bay, or place both on separate islands', async () => {
    TestBed.configureTestingModule({ providers: [EditorStore] });
    const store = TestBed.inject(EditorStore);
    store.setGenerationClient({
      generate: async ({ options, width, height }) => generateLandmass(options, { width, height }),
      dispose() {},
    });
    expect(await store.generateAtlasFromDialog({ theme: 'lanternwake-isles', seed: 4 })).toBe('applied');
    expect(store.project.symbols.find(({ name }) => name === DRAGON_ISLE_NAME)?.kind).toBe('flying-dragon');
    expect(store.project.symbols.some(({ name }) => name === PIRATE_HARBOUR_NAME)).toBe(false);

    const load = vi.fn(async (_url: URL) => {
      const bytes = Uint8Array.from(readFileSync('public/atlas/perched-dragon.png'));
      return new Response(bytes.buffer);
    });
    vi.stubGlobal('fetch', load);
    expect(await store.generateAtlasFromDialog({ theme: 'lanternwake-isles', seed: 11 })).toBe('applied');
    expect(load).toHaveBeenCalledOnce();
    expect(load.mock.calls[0][0].pathname).toBe('/atlas/perched-dragon.png');
    const map = parseMap(serializeProject(store.project));
    const dragon = map.symbols.find(({ name }) => name === DRAGON_ISLE_NAME)!;
    const harbour = map.symbols.find(({ name }) => name === PIRATE_HARBOUR_NAME)!;
    expect(dragon.kind).toBe('custom');
    expect(dragon.asset).toBe('atlas-perched-dragon');
    expect(map.labels.some(({ text }) => text === DRAGON_ISLE_NAME)).toBe(true);
    const island = connectedIslandCells(map.terrain, map.columns, map.rows, [dragon]);
    expect(island[mapToCellIndex(map, dragon.x, dragon.y)]).toBe(1);
    expect(island[mapToCellIndex(map, harbour.x, harbour.y)]).toBe(0);
    expect(map.symbols.some(({ x, y, kind }) =>
      island[mapToCellIndex(map, x, y)] && ISO_SETTLEMENT_KINDS.some((settlement) => settlement === kind))).toBe(false);
  });

  it('lets the user review a theme and protects edits before replacing the document', async () => {
    await TestBed.configureTestingModule({ imports: [GenerateDialog], providers: [EditorStore] }).compileComponents();
    const store = TestBed.inject(EditorStore);
    const generate = vi.fn(async ({ options, width, height }) => generateLandmass(options, { width, height }));
    store.setGenerationClient({ generate, dispose() {} });
    const original = createMapProject();
    store.restoreProject(original);
    store.openGenerateDialog();
    const fixture = TestBed.createComponent(GenerateDialog);
    const root: HTMLElement = fixture.nativeElement;
    const button = (label: string) => [...root.querySelectorAll('button')]
      .find((item) => item.textContent?.trim() === label)!;
    fixture.detectChanges();

    button('Themed atlases').click();
    fixture.detectChanges();
    const theme = root.querySelector<HTMLInputElement>('input[value="frostglass-crown"]')!;
    theme.click();
    const style = root.querySelector<HTMLSelectElement>('#generate-atlas-style')!;
    style.value = 'parchment';
    style.dispatchEvent(new Event('change'));
    const seed = root.querySelector<HTMLInputElement>('#generate-seed')!;
    seed.value = '71';
    button('Generate atlas').click();
    fixture.detectChanges();
    expect(store.project).toBe(original);
    expect(generate).not.toHaveBeenCalled();
    button('Back').click();
    fixture.detectChanges();
    expect(store.project).toBe(original);

    button('Generate atlas').click();
    fixture.detectChanges();
    button('Discard changes').click();
    await vi.waitFor(() => expect(store.project.settings.name).toBe('The Frostglass Crown'));
    expect(store.documentDirty()).toBe(true);
    expect(store.theme()).toBe('parchment');
    expect(store.project.terrain).toContain(TerrainCode.Land);
    expect(store.project.labels.length).toBeGreaterThan(0);
    expect(generate).toHaveBeenCalledOnce();
    expect(store.project.settings.atlasGeneration)
      .toEqual({ theme: 'frostglass-crown', seed: 71, style: 'parchment' });

    fixture.destroy();
    store.closeGenerateDialog();
    store.openGenerateDialog();
    const reopened = TestBed.createComponent(GenerateDialog);
    reopened.detectChanges();
    const mode = (label: string) => [...reopened.nativeElement.querySelectorAll('button')]
      .find((item) => (item as HTMLButtonElement).textContent?.trim() === label) as HTMLButtonElement;
    expect(mode('Themed atlases').getAttribute('aria-pressed')).toBe('true');
    mode('Custom').click();
    reopened.detectChanges();
    expect(mode('Custom').getAttribute('aria-pressed')).toBe('true');
    expect(reopened.nativeElement.querySelector('#generate-generator')).not.toBeNull();
    mode('Themed atlases').click();
    reopened.detectChanges();
    expect(reopened.nativeElement.querySelector('input[name="atlas-theme"]:checked').value).toBe('frostglass-crown');
    expect(reopened.nativeElement.querySelector('#generate-seed').value).toBe('71');
  });

  it('keeps the active map for invalid styles or when an atlas resolves after the map changes', async () => {
    TestBed.configureTestingModule({ providers: [EditorStore] });
    const store = TestBed.inject(EditorStore);
    const options = { theme: 'lanternwake-isles', seed: 0 };
    const source = store.project;
    expect(await store.generateAtlasFromDialog({ ...options, style: 'invalid' })).toBe('invalid');
    expect(store.project).toBe(source);

    const generation = store.generateAtlasFromDialog(options);
    store.newProject();
    const replacement = store.project;
    expect(await generation).toBe('stale');
    expect(store.project).toBe(replacement);
  });
});
