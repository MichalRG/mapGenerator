/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { iconDataUrl, isPngSignature, MAX_ICON_FILE_BYTES, type MapAsset } from '../map/assets';
import { createMapProject } from '../map/map-project';
import { setProjectTheme, type MapTheme } from '../map/themes';
import { BUNDLED_CREATURES, DRAGON_POSES, creatureIconPath, dragonColourFilter } from './bundled-creatures';
import { loadUsedIcons } from './png-export';

function artwork(path: string) {
  return Uint8Array.from(readFileSync(`public/${path}`));
}

describe('bundled creature appearance', () => {
  it('ships each pose and sea creature in three distinct PNG palettes', () => {
    const creatures = [BUNDLED_CREATURES[0], BUNDLED_CREATURES[1], ...DRAGON_POSES];
    for (const creature of creatures) {
      const data = (['coloured', 'parchment', 'monochrome'] as const).map((theme) => {
        const bytes = artwork(creatureIconPath(creature, theme));
        expect(isPngSignature(bytes)).toBe(true);
        expect(bytes.length).toBeLessThanOrEqual(MAX_ICON_FILE_BYTES);
        return iconDataUrl('png', bytes);
      });
      expect(new Set(data).size).toBe(3);
    }
  });

  it('loads the selected palette for a placed creature while preserving a same-name import', async () => {
    const kraken = BUNDLED_CREATURES[0];
    vi.stubGlobal('fetch', vi.fn(async (url: URL) => new Response(artwork(url.pathname.slice(1)).buffer)));
    try {
      const project = createMapProject({ width: 400, height: 300 });
      const original: MapAsset = { id: 'icon-1', name: kraken.name, data: iconDataUrl('png', artwork(creatureIconPath(kraken))) };
      const unrelated: MapAsset = { id: 'icon-2', name: kraken.name, data: iconDataUrl('png', artwork(creatureIconPath(BUNDLED_CREATURES[1]))) };
      project.assets = [original, unrelated];
      project.symbols = project.assets.map(({ id }) => ({ kind: 'custom', asset: id, x: 20, y: 20, scale: 1 }));
      const load = vi.fn(async (_asset: MapAsset) => ({ image: {} as CanvasImageSource, width: 64, height: 64 }));
      for (const theme of ['coloured', 'parchment', 'parchment-tinted', 'monochrome'] satisfies MapTheme[]) {
        setProjectTheme(project, theme);
        load.mockClear();
        await loadUsedIcons(project, { load });
        const byId = new Map(load.mock.calls.map(([asset]) => [asset.id, asset.data]));
        expect(byId.get(original.id) === iconDataUrl('png', artwork(creatureIconPath(kraken, theme)))).toBe(true);
        expect(byId.get(unrelated.id) === unrelated.data).toBe(true);
      }
      expect(project.assets[0]).toBe(original);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps strict ink palettes and applies distinct dragon colours in the coloured themes', () => {
    expect(dragonColourFilter('forest-green', 'coloured')).not.toBe(dragonColourFilter('ice-blue', 'coloured'));
    expect(dragonColourFilter('ice-blue', 'parchment-tinted')).not.toBe('none');
    expect(dragonColourFilter('ice-blue', 'parchment')).toBe('none');
    expect(dragonColourFilter('forest-green', 'monochrome')).toBe('none');
  });
});
