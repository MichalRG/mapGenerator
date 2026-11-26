import { createMapProject } from './map-project';
import { parseProjectFile, serializeProject } from './project-file';
import { MAX_SYMBOL_SCALE, MIN_SYMBOL_SCALE } from './symbols';

const kinds = ['jungle-tree', 'palm-tree', 'bush', 'desert-bush', 'oasis', 'fog', 'cloud'];

describe('S4 project compatibility', () => {
  it('S4 nature and Weather records open in every supported version and preserve ordinary and v4 Save contracts', () => {
    const baseline = JSON.parse(serializeProject(createMapProject({ width: 512, height: 512 })));
    const records = kinds.map((kind, i) => ({
      kind, x: 16 + i * 32, y: 120, scale: i % 2 ? MIN_SYMBOL_SCALE : MAX_SYMBOL_SCALE,
    }));
    for (const version of [1, 2, 3, 4]) {
      for (const symbols of [[{ kind: 'ship', x: 20, y: 30, scale: 1 }], records]) {
        const file = { ...baseline, version, symbols };
        if (version < 3) delete file.regions;
        const parsed = parseProjectFile(JSON.stringify(file));
        expect(parsed.ok, parsed.ok ? '' : parsed.error).toBe(true);
        if (!parsed.ok) throw new Error(parsed.error);
        expect(parsed.project.symbols).toEqual(symbols);
      }
    }
    const transformed = records.map((record, i) => ({
      ...record, rotation: i % 2 ? -180 : 32.5, mirror: i % 2 === 0,
      name: `Nature ${i}`, description: 'First line\nSecond line',
    }));
    for (const mode of ['ordinary', 'detail', 'linear'] as const) {
      const file = { ...baseline, symbols: transformed };
      if (mode === 'detail') {
        file.version = 4;
        file.settings = { ...file.settings,
          detailOf: { parentTitle: 'Desert', x: 12, y: 34, width: 256, height: 256, scale: 2 },
          detailSeed: 12345 };
      }
      if (mode === 'linear') {
        file.version = 4;
        file.paths = [{ kind: 'road', width: 4, geometry: 'linear',
          points: [{ x: 10, y: 10 }, { x: 30, y: 40 }] }];
      }
      const opened = parseProjectFile(JSON.stringify(file));
      expect(opened.ok, opened.ok ? '' : opened.error).toBe(true);
      if (!opened.ok) throw new Error(opened.error);
      const saved = serializeProject(opened.project);
      expect(JSON.parse(saved).version).toBe(mode === 'ordinary' ? 3 : 4);
      expect(JSON.parse(saved).symbols).toEqual(transformed);
      const reopened = parseProjectFile(saved);
      expect(reopened.ok, reopened.ok ? '' : reopened.error).toBe(true);
      if (!reopened.ok) throw new Error(reopened.error);
      expect(reopened.project.symbols).toEqual(transformed);
      expect(serializeProject(reopened.project)).toBe(saved);
    }
  });
});
