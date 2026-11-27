import { createMapProject } from './map-project';
import {
  MAX_NOTE_DESCRIPTION_LENGTH,
  MAX_NOTE_NAME_LENGTH,
} from './place-notes';
import { parseProjectFile, serializeProject } from './project-file';
import { MAX_SYMBOL_SCALE, MIN_SYMBOL_SCALE } from './symbols';

const kinds = [
  'walled-town',
  'castle-town',
  'cathedral-city',
  'market-town',
  'manor',
  'harbour-town',
];

function baseline() {
  return JSON.parse(
    serializeProject(createMapProject({ width: 512, height: 512 })),
  );
}

describe('S6 project file contracts', () => {
  it('S6 opens v1-v4 settlements and round trips ordered transforms notes and shade without a new Save version', () => {
    const base = baseline();
    const legacy = { kind: 'castle', x: 20, y: 30, scale: 1 };
    const records = kinds.map((kind, i) => ({
      kind,
      x: i === 0 ? 0 : i === kinds.length - 1 ? base.width : 20.25 + i * 48,
      y: i === 0 ? 0 : i === kinds.length - 1 ? base.height : 200.5 - i * 16,
      scale: i % 2 ? MIN_SYMBOL_SCALE : MAX_SYMBOL_SCALE,
      rotation: i % 2 ? -180 : 32.5,
      mirror: i % 2 === 0,
      ...(i === 0 ? {} : { shade: i === 1 ? 0 : i % 2 ? -0.37123456789 : 1 }),
    }));
    for (const version of [1, 2, 3, 4]) {
      const symbols = [
        legacy,
        ...records.map((record, i) => ({
          ...record,
          ...(version > 1
            ? { name: `Settlement ${i}`, description: 'First\nSecond' }
            : {}),
        })),
      ];
      for (const input of [[legacy], symbols]) {
        const file = { ...base, version, symbols: input };
        if (version < 3) delete file.regions;
        const result = parseProjectFile(JSON.stringify(file));
        expect(result.ok, result.ok ? '' : result.error).toBe(true);
        if (!result.ok) throw new Error(result.error);
        expect(result.project.symbols).toEqual(input);
      }
    }
    const symbols = [
      legacy,
      ...records.map((record, i) => ({
        ...record,
        name: `Settlement ${i}`,
        description: 'Harbour\nDefended by walls',
      })),
    ];
    const savedSymbols = symbols.map((record) => {
      if (!('shade' in record) || record.shade !== 0) return record;
      const { shade: _shade, ...rest } = record;
      return rest;
    });
    for (const mode of ['ordinary', 'detail', 'linear'] as const) {
      const file = { ...base, symbols };
      if (mode === 'detail') {
        file.version = 4;
        file.settings = {
          ...file.settings,
          detailOf: {
            parentTitle: 'Coast',
            x: 12,
            y: 34,
            width: 256,
            height: 256,
            scale: 2,
          },
          detailSeed: 12345,
        };
      }
      if (mode === 'linear') {
        file.version = 4;
        file.paths = [
          {
            kind: 'road',
            width: 4,
            geometry: 'linear',
            points: [
              { x: 10, y: 10 },
              { x: 30, y: 40 },
            ],
          },
        ];
      }
      const opened = parseProjectFile(JSON.stringify(file));
      expect(opened.ok, opened.ok ? '' : opened.error).toBe(true);
      if (!opened.ok) throw new Error(opened.error);
      const saved = serializeProject(opened.project);
      expect(JSON.parse(saved).version).toBe(mode === 'ordinary' ? 3 : 4);
      // Exact record equality also excludes embedded artwork and added schema fields.
      expect(JSON.parse(saved).symbols).toEqual(savedSymbols);
      const reopened = parseProjectFile(saved);
      expect(reopened.ok, reopened.ok ? '' : reopened.error).toBe(true);
      if (!reopened.ok) throw new Error(reopened.error);
      expect(reopened.project.symbols).toEqual(savedSymbols);
      expect(serializeProject(reopened.project)).toBe(saved);
    }
  });

  it('S6 rejects malformed records with the nonzero symbol index and the offending field', () => {
    const base = baseline();
    const malformed: [Record<string, unknown>, string][] = [
      [{ kind: 'unknown-S6-kind' }, '.kind'],
      [{ asset: 'missing' }, 'either kind or asset'],
      [{ extra: true }, 'extra'],
      [{ x: -0.01 }, '.x'],
      [{ x: base.width + 0.01 }, '.x'],
      [{ x: '20' }, '.x'],
      [{ x: null }, '.x'],
      [{ y: -0.01 }, '.y'],
      [{ y: base.height + 0.01 }, '.y'],
      [{ y: '20' }, '.y'],
      [{ scale: MIN_SYMBOL_SCALE / 2 }, '.scale'],
      [{ scale: MAX_SYMBOL_SCALE + 0.01 }, '.scale'],
      [{ scale: null }, '.scale'],
      [{ scale: '1' }, '.scale'],
      [{ rotation: -180.01 }, '.rotation'],
      [{ rotation: 180.01 }, '.rotation'],
      [{ rotation: '0' }, '.rotation'],
      [{ mirror: 1 }, '.mirror'],
      [{ mirror: null }, '.mirror'],
      [{ shade: -1.01 }, '.shade'],
      [{ shade: 1.01 }, '.shade'],
      [{ shade: '0' }, '.shade'],
      [{ shade: null }, '.shade'],
      [{ name: 'Bad\nname' }, '.name'],
      [{ name: 7 }, '.name'],
      [{ name: 'x'.repeat(MAX_NOTE_NAME_LENGTH + 1) }, '.name'],
      [{ description: false }, '.description'],
      [
        { description: 'x'.repeat(MAX_NOTE_DESCRIPTION_LENGTH + 1) },
        '.description',
      ],
    ];
    for (const kind of kinds) {
      for (const version of [1, 2, 3, 4]) {
        const fileFor = (patch: Record<string, unknown>) => {
          const file = {
            ...base,
            version,
            symbols: [
              { kind: 'castle', x: 10, y: 10, scale: 1 },
              { kind, x: 128, y: 128, scale: 1, ...patch },
            ],
          };
          if (version < 3) delete file.regions;
          return file;
        };
        for (const [patch, field] of [
          ...malformed,
          ...(version === 1
            ? [
                [{ name: 'Valid later-version note' }, 'name'] as [
                  Record<string, unknown>,
                  string,
                ],
              ]
            : []),
        ]) {
          const result = parseProjectFile(JSON.stringify(fileFor(patch)));
          expect(
            result.ok,
            `${kind} v${version}: ${JSON.stringify(patch)}`,
          ).toBe(false);
          if (result.ok) throw new Error('Malformed S6 record accepted');
          expect(result.error).toContain('symbols[1]');
          if (version === 1 && ('name' in patch || 'description' in patch)) {
            expect(result.error).toContain('unknown key');
            expect(result.error).toContain(
              `"${'name' in patch ? 'name' : 'description'}"`,
            );
          } else {
            expect(result.error).toContain(field);
          }
        }
        for (const field of ['x', 'y', 'scale', 'rotation', 'shade']) {
          // JSON cannot encode Infinity; an overflowing numeric literal exercises finite-number validation.
          const text = JSON.stringify(
            fileFor({ [field]: 'overflow-S6' }),
          ).replace('"overflow-S6"', '1e400');
          const result = parseProjectFile(text);
          expect(result.ok).toBe(false);
          if (result.ok) throw new Error('Non-finite S6 field accepted');
          expect(result.error).toContain(`symbols[1].${field}`);
        }
      }
    }
  });
});
