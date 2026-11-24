import { createMapProject } from './map-project';
import {
  MAX_NOTE_DESCRIPTION_LENGTH,
  MAX_NOTE_NAME_LENGTH,
} from './place-notes';
import { parseProjectFile, serializeProject } from './project-file';
import {
  isSymbolKind,
  MAX_SYMBOL_SCALE,
  MIN_SYMBOL_SCALE,
  type PlacedSymbol,
} from './symbols';

const roster = [
  'mountain-trio',
  'snowy-peak',
  'hill',
  'conifer-group',
  'deciduous-group',
  'dead-tree',
  'hamlet',
  'town',
];

function variantRecords(kinds: string[]): PlacedSymbol[] {
  return kinds.map((id, i) => {
    expect(isSymbolKind(id), `S2 recognizes ${id}`).toBe(true);
    if (!isSymbolKind(id)) throw new Error(`Missing S2 kind ${id}`);
    return {
      kind: id,
      x: i === 0 ? 0 : 256 - i * 19.5,
      y: i === 0 ? 256 : i * 23.25,
      scale: i % 2 === 0 ? MIN_SYMBOL_SCALE : MAX_SYMBOL_SCALE,
      ...(i % 2 === 0
        ? { name: `Place ${i}`, description: `Line ${i}\nSecond line` }
        : {}),
    };
  });
}

describe('S2 project symbol compatibility', () => {
  it('S2 round-trips every variant in ordinary v3 and detail v4 without changing records or order', () => {
    for (const kinds of [['mountain', 'village'], roster]) {
      for (const detail of [false, true]) {
        const project = createMapProject({ width: 256, height: 256 });
        if (detail) {
          project.settings.detailOf = {
            parentTitle: 'Parent',
            x: 12,
            y: 34,
            width: 128,
            height: 128,
            scale: 2,
          };
          project.settings.detailSeed = 12345;
        }
        const expected = variantRecords(kinds);
        project.symbols.push(...expected);
        const text = serializeProject(project);
        const written = JSON.parse(text);
        expect(written.version).toBe(detail ? 4 : 3);
        expect(written.symbols).toEqual(expected);
        for (const record of written.symbols) {
          expect(Object.keys(record).sort()).toEqual(
            (record.name
              ? ['kind', 'x', 'y', 'scale', 'name', 'description']
              : ['kind', 'x', 'y', 'scale']
            ).sort(),
          );
        }
        const opened = parseProjectFile(text);
        expect(opened.ok, opened.ok ? '' : opened.error).toBe(true);
        if (!opened.ok) throw new Error(opened.error);
        expect(opened.project.symbols).toEqual(expected);
        expect(serializeProject(opened.project)).toBe(text);
      }
    }
  });

  it('S2 rejects malformed recognized variants with field-specific indexed diagnostics', () => {
    const project = createMapProject({ width: 256, height: 256 });
    const invalid: [Record<string, unknown>, string][] = [
      [{ x: -1 }, '.x'],
      [{ x: project.width + 1 }, '.x'],
      [{ x: '10' }, '.x'],
      [{ y: -1 }, '.y'],
      [{ y: project.height + 1 }, '.y'],
      [{ y: null }, '.y'],
      [{ scale: MIN_SYMBOL_SCALE / 2 }, '.scale'],
      [{ scale: MAX_SYMBOL_SCALE + MIN_SYMBOL_SCALE }, '.scale'],
      [{ scale: '1' }, '.scale'],
      [{ unexpected: true }, 'unknown key'],
      [{ name: 7 }, '.name'],
      [{ name: 'line\nbreak' }, '.name'],
      [{ name: 'x'.repeat(MAX_NOTE_NAME_LENGTH + 1) }, '.name'],
      [{ description: {} }, '.description'],
      [
        { description: 'x'.repeat(MAX_NOTE_DESCRIPTION_LENGTH + 1) },
        '.description',
      ],
      [{ asset: 'icon-1' }, 'either kind or asset'],
    ];
    for (const kind of ['mountain', ...roster]) {
      for (const [patch, diagnostic] of invalid) {
        const file = JSON.parse(serializeProject(project));
        file.symbols = [
          { kind: 'mountain', x: 10, y: 20, scale: 1 },
          { kind, x: 30, y: 40, scale: 1, ...patch },
        ];
        const result = parseProjectFile(JSON.stringify(file));
        expect(result.ok, `${kind}: ${JSON.stringify(patch)}`).toBe(false);
        if (result.ok) throw new Error('Accepted malformed S2 record');
        expect(result.error).toContain('symbols[1]');
        expect(result.error).toContain(diagnostic);
      }
    }
  });

  it('S2 still rejects unknown IDs instead of treating them as built-ins', () => {
    const file = JSON.parse(
      serializeProject(createMapProject({ width: 256, height: 256 })),
    );
    file.symbols = [{ kind: 'unregistered-s2-kind', x: 20, y: 30, scale: 1 }];
    const result = parseProjectFile(JSON.stringify(file));
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('Accepted unknown kind');
    expect(result.error).toContain('symbols[0].kind');
  });

  it('S2 preserves legacy-only symbol records when opening v1 through v4', () => {
    const records = [
      { kind: 'village', x: 70, y: 80, scale: 1.5 },
      { kind: 'mountain', x: 20, y: 30, scale: MIN_SYMBOL_SCALE },
    ];
    for (const version of [1, 2, 3, 4]) {
      const project = createMapProject({ width: 256, height: 256 });
      const file = JSON.parse(serializeProject(project));
      file.version = version;
      file.symbols = records;
      if (version < 3) delete file.regions;
      const opened = parseProjectFile(JSON.stringify(file));
      expect(opened.ok, opened.ok ? '' : opened.error).toBe(true);
      if (!opened.ok) throw new Error(opened.error);
      expect(opened.project.symbols).toEqual(records);
      const saved = JSON.parse(serializeProject(opened.project));
      expect(saved.version).toBe(3);
      expect(saved.symbols).toEqual(records);
      const { symbols: _symbols, ...rest } = saved;
      const { symbols: _empty, ...plain } = JSON.parse(
        serializeProject(project),
      );
      expect(rest).toEqual(plain);
    }
  });
});
