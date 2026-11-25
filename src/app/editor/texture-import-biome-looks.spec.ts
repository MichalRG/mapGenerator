import { TestBed } from '@angular/core/testing';
import { BiomeCode } from '../map/catalog';
import { createMapProject, type MapProject } from '../map/map-project';
import { serializeProject } from '../map/project-file';
import { MAX_TEXTURE_DIMENSION, MAX_TEXTURE_FILE_BYTES } from '../map/textures';
import { EditorStore } from './editor-store';
import { IconDecoder } from './icon-decoder';
import {
  TextureImporter,
  type TextureFile,
  type TextureImportReport,
} from './texture-import';
import { TextureImages } from './texture-images';

interface BiomeImporter {
  importBiomeFile(
    project: MapProject,
    biome: BiomeCode,
    file: TextureFile,
  ): Promise<TextureImportReport>;
}
const original = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
);
function file(
  name = 'Forest leaf.png',
  options: {
    type?: string;
    bytes?: Uint8Array;
    size?: number;
    failRead?: boolean;
  } = {},
): TextureFile {
  const bytes = options.bytes ?? original;
  return {
    name,
    type: options.type ?? 'image/png',
    size: options.size ?? bytes.byteLength,
    arrayBuffer: async () => {
      if (options.failRead) throw new Error('forced read failure');
      return Uint8Array.from(bytes).buffer;
    },
  };
}
const snapshot = (store: EditorStore) => [
  serializeProject(store.project),
  store.documentRevision(),
  store.documentDirty(),
  store.canUndo(),
  store.canRedo(),
];

describe('T2 biome PNG import boundaries', () => {
  let store: EditorStore;
  let importer: BiomeImporter;
  let width: number;
  let height: number;
  let decodeFails: boolean;
  let gate: Promise<void>;
  beforeEach(() => {
    width = height = 1;
    decodeFails = false;
    gate = Promise.resolve();
    TestBed.configureTestingModule({
      providers: [
        EditorStore,
        TextureImporter,
        {
          provide: IconDecoder,
          useValue: {
            decode: vi.fn(async () => {
              await gate;
              if (decodeFails) throw new Error('forced decode failure');
              return { image: document.createElement('canvas'), width, height };
            }),
          },
        },
      ],
    });
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    importer = TestBed.inject(TextureImporter) as unknown as BiomeImporter;
  });

  function api(): BiomeImporter {
    expect(
      typeof importer.importBiomeFile,
      'PNG import accepts the picker project and biome',
    ).toBe('function');
    return importer;
  }

  it('T2 biome PNG imports accept A2 file and dimension limits and normalize the filename', async () => {
    const bytes = new Uint8Array(MAX_TEXTURE_FILE_BYTES);
    bytes.set(original);
    for (const [type, size] of [
      ['', 1],
      ['application/octet-stream', MAX_TEXTURE_DIMENSION],
      ['image/png', 1],
    ] as const) {
      TestBed.inject(TextureImages).retain({});
      width = height = size;
      const report = await api().importBiomeFile(
        store.project,
        BiomeCode.Forest,
        file('Forest leaf.PNG', { type, bytes }),
      );
      expect(report.message).toBeNull();
      const looks = Reflect.get(store.project.settings, 'biomeLooks');
      expect(looks?.[BiomeCode.Forest]?.mode).toBe('png');
      expect(looks?.[BiomeCode.Forest]?.png?.name).toBe('Forest leaf');
      expect(looks?.[BiomeCode.Forest]?.png?.data).toMatch(
        /^data:image\/png;base64,/,
      );
    }
  });

  it('T2 rejected PNG imports report each A2 reason without editing selection asset revision or history', async () => {
    expect(
      (await api().importBiomeFile(store.project, BiomeCode.Forest, file()))
        .applied,
    ).toBe(true);
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 20, y: 20 });
    store.undo();
    expect(store.canRedo()).toBe(true);
    const before = snapshot(store);
    const cases: {
      input: TextureFile;
      reason: RegExp;
      size?: [number, number];
      fail?: boolean;
    }[] = [
      {
        input: file('wrong.svg', { type: 'image/svg+xml' }),
        reason: /only PNG/i,
      },
      {
        input: file('wrong.png', { bytes: new Uint8Array(20) }),
        reason: /not a PNG/i,
      },
      {
        input: file('large.png', { size: MAX_TEXTURE_FILE_BYTES + 1 }),
        reason: /256 KiB/i,
      },
      {
        input: file('large-read.png', {
          size: 1,
          bytes: new Uint8Array(MAX_TEXTURE_FILE_BYTES + 1),
        }),
        reason: /256 KiB/i,
      },
      {
        input: file('unreadable.png', { failRead: true }),
        reason: /could not be read/i,
      },
      {
        input: file('undecodable.png'),
        reason: /could not be decoded/i,
        fail: true,
      },
      ...[
        [0, 1],
        [1, 0],
        [MAX_TEXTURE_DIMENSION + 1, 1],
        [1, MAX_TEXTURE_DIMENSION + 1],
      ].map((size) => ({
        input: file('dimensions.png'),
        reason: /1 to 1024/i,
        size: size as [number, number],
      })),
    ];
    for (const sample of cases) {
      // Rejected decodes must not be bypassed by a previously cached success.
      TestBed.inject(TextureImages).retain({});
      [width, height] = sample.size ?? [1, 1];
      decodeFails = sample.fail ?? false;
      const report = await api().importBiomeFile(
        store.project,
        BiomeCode.Forest,
        sample.input,
      );
      expect(report.applied, sample.input.name).toBe(false);
      expect(report.message).toMatch(/^Could not import texture /);
      expect(report.message).toContain(sample.input.name);
      expect(report.message).toMatch(sample.reason);
      expect(snapshot(store), sample.input.name).toEqual(before);
    }
  });

  it('T2 queued biome imports keep their captured target and never edit a replacement project', async () => {
    let release!: () => void;
    gate = new Promise((resolve) => {
      release = resolve;
    });
    const project = store.project;
    const first = api().importBiomeFile(
      project,
      BiomeCode.Forest,
      file('First.png'),
    );
    const queued = api().importBiomeFile(
      project,
      BiomeCode.Forest,
      file('Queued.png'),
    );
    store.selectTool('sand');
    release();
    await Promise.all([first, queued]);
    const looks = Reflect.get(project.settings, 'biomeLooks');
    expect(looks?.[BiomeCode.Forest]?.png?.name).toBe('Queued');
    expect(looks?.[BiomeCode.Sand]).toBeUndefined();
    gate = new Promise((resolve) => {
      release = resolve;
    });
    const late = api().importBiomeFile(
      project,
      BiomeCode.Forest,
      file('Late.png'),
    );
    const lateQueued = api().importBiomeFile(
      project,
      BiomeCode.Forest,
      file('Late queued.png'),
    );
    store.newProject();
    const fresh = snapshot(store);
    release();
    expect(await late).toEqual({ applied: false, message: null });
    expect(await lateQueued).toEqual({ applied: false, message: null });
    expect(snapshot(store)).toEqual(fresh);
  });
});
