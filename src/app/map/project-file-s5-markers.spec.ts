import { createMapProject } from './map-project';
import { MAX_NOTE_DESCRIPTION_LENGTH, MAX_NOTE_NAME_LENGTH } from './place-notes';
import { parseProjectFile, serializeProject } from './project-file';
import { MAX_SYMBOL_SCALE, MIN_SYMBOL_SCALE } from './symbols';

const kinds = ['dot', 'big-dot', 'ringed-dot', 'double-ring', 'star-circle', 'square-dot'];

describe('S5 marker file contracts', () => {
  it('S5 validates marker files in v1-v4 and preserves ordered notes transforms and existing Save versions', () => {
    const baseline = JSON.parse(serializeProject(createMapProject({ width: 512, height: 512 })));
    const records = kinds.map((kind, i) => ({
      kind, x: 32 + i * 48, y: 120 - i * 8,
      scale: i % 2 ? MIN_SYMBOL_SCALE : MAX_SYMBOL_SCALE,
    }));
    for (const version of [1, 2, 3, 4]) {
      const versionRecords = records.map((record, i) => ({
        ...record, x: i === 0 ? 0 : i === records.length - 1 ? baseline.width : record.x,
        y: i === 0 ? 0 : i === records.length - 1 ? baseline.height : record.y,
        rotation: i % 2 ? -180 : 180, mirror: i % 2 === 0,
        ...(version > 1 ? { name: `Settlement ${i}`, description: 'First\nSecond' } : {}),
      }));
      for (const symbols of [[{ kind: 'castle', x: 20, y: 30, scale: 1 }], versionRecords]) {
        const file = { ...baseline, version, symbols };
        if (version < 3) delete file.regions;
        const opened = parseProjectFile(JSON.stringify(file));
        expect(opened.ok, opened.ok ? '' : opened.error).toBe(true);
        if (!opened.ok) throw new Error(opened.error);
        expect(opened.project.symbols).toEqual(symbols);
      }
    }
    const transformed = records.map((record, i) => ({
      ...record, rotation: i % 2 ? -180 : 32.5, mirror: i % 2 === 0,
      name: `Settlement ${i}`, description: 'Harbour\nDefended by walls',
    }));
    for (const mode of ['ordinary', 'detail', 'linear'] as const) {
      const file = { ...baseline, symbols: transformed };
      if (mode === 'detail') {
        file.version = 4;
        file.settings = { ...file.settings,
          detailOf: { parentTitle: 'Coast', x: 12, y: 34, width: 256, height: 256, scale: 2 },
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
    const malformed: [Record<string, unknown>, string][] = [
      [{ kind: 'unknown-S5-kind' }, '.kind'], [{ extra: true }, 'extra'],
      [{ asset: 'missing' }, 'either kind or asset'],
      [{ x: -0.01 }, '.x'], [{ x: baseline.width + 0.01 }, '.x'],
      [{ y: -0.01 }, '.y'], [{ y: baseline.height + 0.01 }, '.y'],
      [{ x: '20' }, '.x'], [{ scale: MIN_SYMBOL_SCALE / 2 }, '.scale'],
      [{ scale: MAX_SYMBOL_SCALE + 0.01 }, '.scale'], [{ scale: null }, '.scale'],
      [{ rotation: -180.01 }, '.rotation'], [{ rotation: 180.01 }, '.rotation'],
      [{ rotation: '0' }, '.rotation'], [{ mirror: 1 }, '.mirror'],
      [{ name: 'Bad\nname' }, '.name'], [{ name: 7 }, '.name'],
      [{ name: 'x'.repeat(MAX_NOTE_NAME_LENGTH + 1) }, '.name'],
      [{ description: false }, '.description'],
      [{ description: 'x'.repeat(MAX_NOTE_DESCRIPTION_LENGTH + 1) }, '.description'],
    ];
    for (const kind of kinds) {
      for (const version of [1, 2, 3, 4]) {
        for (const [patch, diagnostic] of malformed) {
          const file = { ...baseline, version,
            symbols: [{ kind, x: 128, y: 128, scale: 1, ...patch }] };
          if (version < 3) delete file.regions;
          const result = parseProjectFile(JSON.stringify(file));
          expect(result.ok, `${kind} v${version}: ${JSON.stringify(patch)}`).toBe(false);
          if (result.ok) throw new Error('Malformed marker accepted');
          expect(result.error).toContain('symbols[0]');
          if (version === 1 && ('name' in patch || 'description' in patch)) {
            expect(result.error).toContain('unknown key');
            expect(result.error).toContain('name' in patch ? 'name' : 'description');
          } else expect(result.error).toContain(diagnostic);
        }
      }
    }
  });
});
