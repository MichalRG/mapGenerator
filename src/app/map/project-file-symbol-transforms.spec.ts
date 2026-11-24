import { createMapProject } from './map-project';
import { parseProjectFile, serializeProject } from './project-file';

function documentObject(version = 3): Record<string, unknown> {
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
    file.settings.detailOf = { parentTitle: 'World', x: 0, y: 0, width: 64, height: 64, scale: 2 };
  return file;
}

describe('R1 transform file boundary', () => {
  it('R1 v1 to v4 round trips absent explicit identity and bounded transforms for both symbol representations', () => {
    for (const version of [1, 2, 3, 4]) {
      const file = documentObject(version);
      const symbols = [{ kind: 'conifer' }, { asset: 'arrow' }].flatMap((identity) =>
        [
          {},
          { rotation: 0, mirror: false },
          { rotation: -180, mirror: true },
          { rotation: 180 },
          { mirror: true },
        ].map((transform) => ({
          ...identity,
          x: 64,
          y: 64,
          scale: 1.37,
          ...transform,
        })),
      );
      file['symbols'] = symbols;
      const opened = parseProjectFile(JSON.stringify(file));
      expect(opened.ok, opened.ok ? '' : opened.error).toBe(true);
      if (!opened.ok) throw new Error(opened.error);
      const saved = JSON.parse(serializeProject(opened.project));
      expect(saved.symbols).toEqual(symbols);
      expect(saved.version).toBe(version === 4 ? 4 : 3);
      const reopened = parseProjectFile(JSON.stringify(saved));
      expect(reopened.ok).toBe(true);
      if (!reopened.ok) throw new Error(reopened.error);
      expect(reopened.project.symbols).toEqual(opened.project.symbols);
    }
  });

  it('R1 legacy identity symbols stay free of transform keys on Save', () => {
    for (const version of [1, 2, 3, 4]) {
      const file = documentObject(version);
      file['symbols'] = [
        { kind: 'conifer', x: 10, y: 20, scale: 1 },
        { asset: 'arrow', x: 30, y: 40, scale: 0.5 },
      ];
      const opened = parseProjectFile(JSON.stringify(file));
      if (!opened.ok) throw new Error(opened.error);
      expect(JSON.parse(serializeProject(opened.project)).symbols).toEqual(file['symbols']);
    }
  });

  it('R1 invalid transform primitives identify the actual field and symbol index', () => {
    const invalid: [string, unknown][] = [
      ...[null, '8', true, {}, [], -180.001, 180.001].map((value): [string, unknown] => [
        'rotation',
        value,
      ]),
      ...[null, 'false', 0, 1, {}, []].map((value): [string, unknown] => ['mirror', value]),
    ];
    for (const identity of [{ kind: 'conifer' }, { asset: 'arrow' }]) {
      for (const [field, value] of invalid) {
        const file = documentObject();
        file['symbols'] = [
          { kind: 'tower', x: 8, y: 8, scale: 1 },
          { ...identity, x: 64, y: 64, scale: 1, [field]: value },
        ];
        const result = parseProjectFile(JSON.stringify(file));
        expect(result.ok, `${field}=${JSON.stringify(value)}`).toBe(false);
        if (result.ok) throw new Error('R1 invalid transform accepted');
        expect(result.error).toContain(`symbols[1].${field}`);
      }
    }
    for (const raw of ['1e400', '-1e400']) {
      const file = documentObject();
      file['symbols'] = [{ kind: 'tower', x: 64, y: 64, scale: 1, rotation: 'RAW_ANGLE' }];
      const result = parseProjectFile(JSON.stringify(file).replace('"RAW_ANGLE"', raw));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain('symbols[0].rotation');
    }
  });

  it('R1 admitting transforms does not admit unknown keys or invalid identities', () => {
    for (const [patch, message] of [
      [{ wobble: 1, kind: 'dragon' }, 'unknown key "wobble"'],
      [{ kind: 'dragon' }, '.kind'],
      [{ asset: 'missing' }, '.asset'],
    ] as const) {
      const file = documentObject();
      const { kind: _kind, ...base } = { kind: 'tower', x: 64, y: 64, scale: 1 };
      file['symbols'] = [{ ...base, rotation: 10, mirror: true, ...patch }];
      const result = parseProjectFile(JSON.stringify(file));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain(message);
    }
  });
});
