import { createMapProject } from './map-project';
import { parseProjectFile, serializeProject } from './project-file';
import type { PlacedSymbol } from './symbols';

type ShadedSymbol = PlacedSymbol & { shade?: number };

function documentObject(version: number): Record<string, unknown> {
  const project = createMapProject({ width: 128, height: 128 });
  project.assets = [
    {
      id: 'arrow',
      name: 'Arrow',
      data:
        'data:image/svg+xml;base64,' +
        btoa(
          '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="4"><path d="M0 0L8 4L0 4Z"/></svg>',
        ),
    },
  ];
  const file = JSON.parse(serializeProject(project));
  file.version = version;
  if (version < 3) delete file.regions;
  if (version === 4)
    file.settings.detailOf = {
      parentTitle: 'World',
      x: 0,
      y: 0,
      width: 64,
      height: 64,
      scale: 2,
    };
  return file;
}

describe('R3 shade file contract', () => {
  it('R3 round trips precise shades and legacy records without changing file versions or admitting invalid shade', () => {
    for (const version of [1, 2, 3, 4]) {
      const file = documentObject(version);
      const legacy = [{ kind: 'conifer' }, { asset: 'arrow' }].map(
        (identity) => ({
          ...identity,
          x: 64,
          y: 64,
          scale: 1.37,
        }),
      );
      file['symbols'] = legacy;
      const old = parseProjectFile(JSON.stringify(file));
      expect(old.ok, old.ok ? '' : old.error).toBe(true);
      if (!old.ok) throw new Error(old.error);
      expect(JSON.parse(serializeProject(old.project)).symbols).toEqual(legacy);

      const values = [
        undefined,
        0,
        -1,
        1,
        -0.123456789012345,
        0.876543210987654,
      ];
      file['symbols'] = legacy.flatMap((symbol) =>
        values.map((shade) => ({
          ...symbol,
          ...(shade === undefined ? {} : { shade }),
        })),
      );
      const opened = parseProjectFile(JSON.stringify(file));
      expect(opened.ok, opened.ok ? '' : opened.error).toBe(true);
      if (!opened.ok) throw new Error(opened.error);
      expect(
        opened.project.symbols.map((s) => (s as ShadedSymbol).shade ?? 0),
      ).toEqual(legacy.flatMap(() => values.map((value) => value ?? 0)));
      const saved = JSON.parse(serializeProject(opened.project));
      expect(saved.version).toBe(version === 4 ? 4 : 3);
      expect(saved.symbols).toEqual(
        legacy.flatMap((symbol) =>
          values.map((shade) => ({
            ...symbol,
            ...(!shade ? {} : { shade }),
          })),
        ),
      );
      const reopened = parseProjectFile(JSON.stringify(saved));
      if (!reopened.ok) throw new Error(reopened.error);
      expect(
        reopened.project.symbols.map((s) => (s as ShadedSymbol).shade ?? 0),
      ).toEqual(
        opened.project.symbols.map((s) => (s as ShadedSymbol).shade ?? 0),
      );
    }

    for (const identity of [{ kind: 'conifer' }, { asset: 'arrow' }]) {
      for (const value of [
        null,
        '0.2',
        true,
        false,
        {},
        [],
        -1.0000001,
        1.0000001,
        'OVERFLOW',
      ]) {
        const file = documentObject(3);
        file['symbols'] = [
          { kind: 'tower', x: 8, y: 8, scale: 1 },
          { ...identity, x: 64, y: 64, scale: 1, shade: value },
        ];
        const text = JSON.stringify(file).replace('"OVERFLOW"', '1e400');
        const result = parseProjectFile(text);
        expect(result.ok, text).toBe(false);
        if (result.ok) throw new Error('Invalid shade was accepted');
        expect(result.error).toContain('symbols[1].shade');
      }
    }
  });
});
