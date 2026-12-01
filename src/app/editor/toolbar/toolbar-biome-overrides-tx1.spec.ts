import { ComponentFixture, TestBed } from '@angular/core/testing';
import { projectBiomeLook } from '../../map/biome-looks';
import { resolveCell } from '../../map/brush';
import {
  BIOME_TYPES,
  BiomeCode,
  DEFAULT_LAND_BIOME,
  TerrainCode,
} from '../../map/catalog';
import { buildDetailProject } from '../../map/detail-project';
import { createMapProject, type MapProject } from '../../map/map-project';
import { parseProjectFile, serializeProject } from '../../map/project-file';
import { EditorStore } from '../editor-store';
import { IconDecoder } from '../icon-decoder';
import { snapshotProject } from '../png-export';
import { TOOLS } from '../tools';
import { Toolbar } from './toolbar';

const png = {
  name: 'Retained leaf',
  data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
};
const marker = (project: MapProject, biome: BiomeCode): unknown =>
  Reflect.get(projectBiomeLook(project, biome), 'overrideLandTexture');
function reopen(project: MapProject): MapProject {
  const parsed = parseProjectFile(serializeProject(project));
  expect(parsed.ok, parsed.ok ? '' : parsed.error).toBe(true);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.project;
}

describe('TX1 public texture choice transactions', () => {
  let store: EditorStore;
  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 128, height: 128 }));
  });

  it('TX1 terrain brushes preserve default and existing land biomes and clear biomes for Water and Sea', () => {
    for (const { code } of BIOME_TYPES) {
      expect(
        resolveCell(
          { kind: 'terrain', terrain: TerrainCode.Land },
          TerrainCode.Land,
          code,
        ),
      ).toEqual({ terrain: TerrainCode.Land, biome: code });
      for (const terrain of [TerrainCode.Water, TerrainCode.Sea]) {
        expect(
          resolveCell(
            { kind: 'terrain', terrain: TerrainCode.Land },
            terrain,
            code,
          ),
        ).toEqual({ terrain: TerrainCode.Land, biome: DEFAULT_LAND_BIOME });
        expect(
          resolveCell({ kind: 'terrain', terrain }, TerrainCode.Land, code),
        ).toEqual({ terrain, biome: BiomeCode.None });
      }
    }
    expect(DEFAULT_LAND_BIOME).toBe(BiomeCode.Grass);
  });

  it('TX1 a selected default survives Save Open snapshots and Detail independently of unmarked legacy choices', () => {
    Object.assign(store.project.settings, {
      biomeLooks: {
        [BiomeCode.Sand]: {
          mode: 'built-in',
          builtInVariant: 3,
          randomiseTexture: true,
        },
      },
    });
    expect(
      store.setBiomeLook(store.project, BiomeCode.Forest, {
        type: 'select-built-in',
        variant: 2,
      }),
    ).toBe(true);
    expect(
      store.setBiomeLook(store.project, BiomeCode.Forest, {
        type: 'randomise',
        enabled: true,
      }),
    ).toBe(true);
    expect(
      store.setBiomeLook(store.project, BiomeCode.Forest, {
        type: 'select-built-in',
        variant: 1,
      }),
    ).toBe(true);
    expect(
      store.setBiomeLook(store.project, BiomeCode.Forest, {
        type: 'randomise',
        enabled: false,
      }),
    ).toBe(true);
    expect(
      store.setBiomeLook(store.project, BiomeCode.Snow, {
        type: 'randomise',
        enabled: true,
      }),
    ).toBe(true);
    const opened = reopen(store.project);
    expect(projectBiomeLook(opened, BiomeCode.Forest)).toEqual({
      mode: 'built-in',
      overrideLandTexture: true,
    });
    expect(projectBiomeLook(opened, BiomeCode.Snow)).toEqual({
      mode: 'built-in',
      randomiseTexture: true,
      overrideLandTexture: true,
    });
    expect(projectBiomeLook(opened, BiomeCode.Sand)).toEqual({
      mode: 'built-in',
      builtInVariant: 3,
      randomiseTexture: true,
    });
    for (const copy of [
      snapshotProject(opened),
      buildDetailProject(opened, {
        area: { x: 16, y: 16, width: 64, height: 64 },
        scale: 2,
        name: 'Chosen textures',
        addCoastlineDetail: false,
      }),
    ]) {
      expect(projectBiomeLook(copy, BiomeCode.Forest)).toEqual(
        projectBiomeLook(opened, BiomeCode.Forest),
      );
      Reflect.set(
        projectBiomeLook(copy, BiomeCode.Forest),
        'builtInVariant',
        3,
      );
      expect(projectBiomeLook(opened, BiomeCode.Forest)).toEqual({
        mode: 'built-in',
        overrideLandTexture: true,
      });
    }
  });

  it('TX1 unchanged built-in selections add no intent or history and one Undo Redo restores the first explicit choice', () => {
    const project = store.project;
    const initial = serializeProject(project);
    expect(
      store.setBiomeLook(project, BiomeCode.Forest, {
        type: 'select-built-in',
        variant: 1,
      }),
    ).toBe(false);
    expect(
      store.setBiomeLook(project, BiomeCode.Forest, {
        type: 'randomise',
        enabled: false,
      }),
    ).toBe(false);
    expect(store.canUndo()).toBe(false);
    expect(marker(project, BiomeCode.Forest)).toBeUndefined();
    const revision = store.documentRevision();
    expect(
      store.setBiomeLook(project, BiomeCode.Forest, {
        type: 'randomise',
        enabled: true,
      }),
    ).toBe(true);
    expect(marker(project, BiomeCode.Forest)).toBe(true);
    expect(store.documentRevision()).toBe(revision + 1);
    const selected = serializeProject(project);
    expect(
      store.setBiomeLook(project, BiomeCode.Forest, {
        type: 'randomise',
        enabled: true,
      }),
    ).toBe(false);
    expect(store.documentRevision()).toBe(revision + 1);
    store.undo();
    expect(serializeProject(project)).toBe(initial);
    expect(store.canUndo()).toBe(false);
    store.redo();
    expect(serializeProject(project)).toBe(selected);
    expect(store.canRedo()).toBe(false);
    const legacy = createMapProject({ width: 128, height: 128 });
    Object.assign(legacy.settings, {
      biomeLooks: {
        [BiomeCode.Forest]: {
          mode: 'built-in',
          builtInVariant: 2,
          randomiseTexture: true,
        },
      },
    });
    store.loadProject(legacy);
    const legacySaved = serializeProject(legacy);
    expect(
      store.setBiomeLook(legacy, BiomeCode.Forest, {
        type: 'select-built-in',
        variant: 2,
      }),
    ).toBe(false);
    expect(
      store.setBiomeLook(legacy, BiomeCode.Forest, {
        type: 'randomise',
        enabled: true,
      }),
    ).toBe(false);
    expect(marker(legacy, BiomeCode.Forest)).toBeUndefined();
    expect(store.canUndo()).toBe(false);
    expect(serializeProject(legacy)).toBe(legacySaved);
  });

  it('TX1 PNG randomisation and automatic removal do not grant intent while deliberate built-in selection retains it across modes', () => {
    const project = store.project;
    expect(
      store.setBiomeLook(project, BiomeCode.Forest, {
        type: 'install-png',
        png,
      }),
    ).toBe(true);
    expect(
      store.setBiomeLook(project, BiomeCode.Forest, {
        type: 'randomise',
        enabled: true,
      }),
    ).toBe(true);
    expect(marker(reopen(project), BiomeCode.Forest)).toBeUndefined();
    expect(
      store.setBiomeLook(project, BiomeCode.Forest, { type: 'remove-png' }),
    ).toBe(true);
    expect(marker(reopen(project), BiomeCode.Forest)).toBeUndefined();
    expect(
      store.setBiomeLook(project, BiomeCode.Forest, {
        type: 'install-png',
        png,
      }),
    ).toBe(true);
    expect(
      store.setBiomeLook(project, BiomeCode.Forest, {
        type: 'select',
        mode: 'built-in',
      }),
    ).toBe(true);
    expect(marker(project, BiomeCode.Forest)).toBe(true);
    for (const edit of [
      { type: 'select', mode: 'manual' },
      { type: 'install-png', png: { ...png, name: 'Replacement' } },
      { type: 'remove-png' },
      { type: 'select', mode: 'manual' },
      { type: 'select-built-in', variant: 1 },
    ] as const) {
      expect(store.setBiomeLook(project, BiomeCode.Forest, edit)).toBe(true);
      expect(marker(reopen(project), BiomeCode.Forest)).toBe(true);
    }
  });

  it('TX1 Open accepts optional boolean precedence normalizes false and preserves legacy None preferences', () => {
    const original = JSON.parse(serializeProject(store.project));
    for (const value of [undefined, false, true]) {
      const file = {
        ...original,
        settings: {
          ...original.settings,
          biomeLooks: {
            [BiomeCode.None]: {
              mode: 'built-in',
              builtInVariant: 3,
              randomiseTexture: true,
            },
            [BiomeCode.Forest]: {
              mode: 'built-in',
              ...(value === undefined ? {} : { overrideLandTexture: value }),
            },
          },
        },
      };
      const parsed = parseProjectFile(JSON.stringify(file));
      expect(parsed.ok, parsed.ok ? '' : parsed.error).toBe(true);
      if (!parsed.ok) throw new Error(parsed.error);
      expect(marker(parsed.project, BiomeCode.Forest)).toBe(
        value === true ? true : undefined,
      );
      expect(projectBiomeLook(reopen(parsed.project), BiomeCode.None)).toEqual(
        file.settings.biomeLooks[BiomeCode.None],
      );
    }
  });
});

describe('TX1 mounted Properties and invalid Open', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let root: HTMLElement;
  beforeEach(async () => {
    vi.stubGlobal('mapGeneratorDesktop', undefined);
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [
        EditorStore,
        {
          provide: IconDecoder,
          useValue: {
            decode: async () => ({
              image: document.createElement('canvas'),
              width: 1,
              height: 1,
            }),
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    root = fixture.nativeElement;
    document.body.appendChild(root);
    await settle();
  });
  afterEach(() => {
    fixture?.destroy();
    root?.remove();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  it('TX1 every biome keeps its PNG randomisation control and published selection when textures are off', async () => {
    for (const entry of TOOLS) {
      if (entry.brush?.kind !== 'biome') continue;
      const biome = entry.brush.biome;
      store.selectTool(entry.id);
      expect(
        store.setBiomeLook(store.project, biome, { type: 'install-png', png }),
      ).toBe(true);
      await settle();
      const panel = root.querySelector('[aria-label="Properties"]');
      expect(panel?.textContent).toMatch(/Biome look/);
      const selected = panel!.querySelector<HTMLInputElement>(
        'input[type=radio]:checked',
      );
      expect(selected?.getAttribute('aria-label')).toMatch(
        /Retained leaf|imported/i,
      );
      const checkbox = panel!.querySelector<HTMLInputElement>(
        '[aria-label="Randomise texture"]',
      );
      expect(checkbox, entry.label).not.toBeNull();
      expect(checkbox!.disabled).toBe(false);
      checkbox!.click();
      await settle();
      expect(checkbox!.checked).toBe(true);
      expect(projectBiomeLook(store.project, biome)).toMatchObject({
        mode: 'png',
        randomiseTexture: true,
      });
      expect(marker(store.project, biome)).toBeUndefined();
      expect(store.biomeTextures()).toBe(false);
    }
  });

  it('TX1 invalid precedence Open reports the full field and preserves document identity content and history', async () => {
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 30, y: 30 });
    const project = store.project;
    const before = serializeProject(project);
    const revision = store.documentRevision();
    const undo = store.canUndo(),
      redo = store.canRedo();
    for (const [biome, value] of [
      [BiomeCode.Forest, 'true'],
      [BiomeCode.Forest, 1],
      [BiomeCode.Forest, null],
      [BiomeCode.Forest, []],
      [BiomeCode.Forest, {}],
      [BiomeCode.None, true],
      [BiomeCode.None, false],
    ] as const) {
      const file = JSON.parse(
        serializeProject(createMapProject({ width: 128, height: 128 })),
      );
      file.settings.biomeLooks = {
        [biome]: { mode: 'built-in', overrideLandTexture: value },
      };
      const text = JSON.stringify(file);
      const blob = new Blob([text]);
      Object.defineProperty(blob, 'text', { value: async () => text });
      await fixture.componentInstance.openFile(blob);
      await settle();
      const alert = root.querySelector('[role=alert]');
      expect(alert, 'Open reports rejected input').not.toBeNull();
      expect(alert!.textContent).toContain(
        `settings.biomeLooks.${biome}.overrideLandTexture`,
      );
      expect(store.project).toBe(project);
      expect(serializeProject(project)).toBe(before);
      expect(store.documentRevision()).toBe(revision);
      expect(store.canUndo()).toBe(undo);
      expect(store.canRedo()).toBe(redo);
    }
    store.undo();
    expect(store.project.symbols).toEqual([]);
    store.redo();
    expect(serializeProject(project)).toBe(before);
  });
});
