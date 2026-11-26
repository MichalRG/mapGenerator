import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BiomeCode } from '../../map/catalog';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import { EditorStore } from '../editor-store';
import { IconDecoder } from '../icon-decoder';
import { Toolbar } from './toolbar';

const png = {
  name: 'Inactive PNG',
  data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
};

describe('T3 mounted Open preference validation', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let failDecode: boolean;
  beforeEach(async () => {
    failDecode = false;
    vi.stubGlobal('mapGeneratorDesktop', undefined);
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [
        EditorStore,
        {
          provide: IconDecoder,
          useValue: {
            decode: vi.fn(async () => {
              if (failDecode)
                throw new Error('forced retained PNG decode failure');
              return {
                image: document.createElement('canvas'),
                width: 1,
                height: 1,
              };
            }),
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    fixture.detectChanges();
    await fixture.whenStable();
  });
  afterEach(() => {
    fixture?.destroy();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  async function open(looks: unknown): Promise<void> {
    const file = JSON.parse(
      serializeProject(createMapProject({ width: 128, height: 128 })),
    );
    file.settings.biomeLooks = looks;
    const blob = new Blob(['project']);
    Object.defineProperty(blob, 'text', {
      value: async () => JSON.stringify(file),
    });
    await fixture.componentInstance.openFile(blob);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  function alert(): string {
    return (
      (fixture.nativeElement as HTMLElement).querySelector('[role=alert]')
        ?.textContent ?? ''
    );
  }

  it('T3 Open accepts valid inactive preferences then rejects located malformed fields without replacing the document', async () => {
    await open({
      0: { mode: 'built-in', builtInVariant: 3, randomiseTexture: true },
      4: {
        mode: 'manual',
        color: '#123456',
        builtInVariant: 2,
        randomiseTexture: true,
        png,
      },
    });
    expect(alert()).toBe('');
    expect(
      Reflect.get(
        store.project.settings.biomeLooks ?? {},
        String(BiomeCode.None),
      ),
    ).toEqual({ mode: 'built-in', builtInVariant: 3, randomiseTexture: true });
    store.selectTool('forest');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const panel = root.querySelector<HTMLElement>('[aria-label="Properties"]');
    expect(panel?.textContent).toMatch(/biome look/i);
    const boxes = () =>
      Array.from(
        panel!.querySelectorAll<HTMLInputElement>('input[type=checkbox]'),
      ).filter((box) =>
        /randomise texture/i.test(
          box.getAttribute('aria-label') ?? box.labels?.[0]?.textContent ?? '',
        ),
      );
    expect(boxes()).toEqual([]);
    const imported = Array.from(
      panel!.querySelectorAll<HTMLInputElement>('input[type=radio]'),
    ).find((radio) =>
      /imported PNG/i.test(radio.getAttribute('aria-label') ?? ''),
    );
    expect(imported).toBeDefined();
    imported!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(imported!.checked).toBe(true);
    expect(boxes()[0]?.checked).toBe(true);
    expect(boxes()[0]?.disabled).toBe(false);
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 20, y: 20 });
    const project = store.project;
    const state = () => [
      serializeProject(store.project),
      store.documentRevision(),
      store.canUndo(),
      store.canRedo(),
    ];
    const before = state();
    const invalid: { looks: unknown; location: string }[] = [];
    for (const value of [0, 4, -1, 1.5, '2', null, true])
      for (const mode of ['built-in', 'manual', 'png'])
        invalid.push({
          looks: {
            4: {
              mode,
              ...(mode === 'manual' ? { color: '#123456' } : {}),
              ...(mode === 'png' ? { png } : {}),
              builtInVariant: value,
            },
          },
          location: 'settings.biomeLooks.4',
        });
    for (const value of [0, 1, 'true', null, {}, []])
      for (const mode of ['built-in', 'manual', 'png'])
        invalid.push({
          looks: {
            4: {
              mode,
              ...(mode === 'manual' ? { color: '#123456' } : {}),
              ...(mode === 'png' ? { png } : {}),
              randomiseTexture: value,
            },
          },
          location: 'settings.biomeLooks.4',
        });
    for (const key of ['00', '01', '-1', '8', 'Forest'])
      invalid.push({
        looks: { [key]: { mode: 'built-in', builtInVariant: 2 } },
        location: `settings.biomeLooks.${key}`,
      });
    for (const look of [
      { mode: 'manual', color: '#123456' },
      { mode: 'png', png },
      { mode: 'built-in', png },
    ])
      invalid.push({ looks: { 0: look }, location: 'settings.biomeLooks.0' });
    invalid.push(
      {
        looks: { 4: { mode: 'built-in', builtInVariant: 2, unknown: true } },
        location: 'settings.biomeLooks.4',
      },
      {
        looks: {
          4: {
            mode: 'manual',
            color: '#123456',
            builtInVariant: 2,
            png: { ...png, data: 'bad' },
          },
        },
        location: 'settings.biomeLooks.4.png',
      },
    );
    for (const sample of invalid) {
      await open(sample.looks);
      expect(alert(), JSON.stringify(sample.looks)).toContain(sample.location);
      expect(store.project).toBe(project);
      expect(state()).toEqual(before);
    }
    failDecode = true;
    await open({
      4: {
        mode: 'built-in',
        builtInVariant: 2,
        randomiseTexture: true,
        png: {
          ...png,
          data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAAEUlEQVR4nGOIkrvUAMMMyBwAiDQKvdr5HGoAAAAASUVORK5CYII=',
        },
      },
    });
    expect(alert()).toMatch(/biomeLooks.*could not be decoded/i);
    expect(store.project).toBe(project);
    expect(state()).toEqual(before);
  });
});
