import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import { type DesktopApi } from '../desktop-bridge';
import { EditorStore } from '../editor-store';
import { IconDecoder } from '../icon-decoder';
import { Toolbar } from './toolbar';

function projectText(transform: Record<string, unknown>, custom = false): string {
  const project = createMapProject({ width: 128, height: 128 });
  project.settings.name = 'Oriented map';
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
  file.symbols = [
    { kind: 'tower', x: 10, y: 10, scale: 1 },
    {
      ...(custom ? { asset: 'arrow' } : { kind: 'conifer' }),
      x: 64,
      y: 64,
      scale: 1,
      ...transform,
    },
  ];
  return JSON.stringify(file);
}

describe('R1 browser and desktop Open transform validation', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let root: HTMLElement;
  let nativeText: string;
  let channel: 'browser' | 'desktop';

  async function mount(selectedChannel: 'browser' | 'desktop'): Promise<void> {
    channel = selectedChannel;
    const NativeBlob = Blob;
    class ReadableProjectBlob extends NativeBlob {
      override text(): Promise<string> {
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error('R1 project blob read failed'));
          reader.readAsText(this);
        });
      }
    }
    vi.stubGlobal('Blob', ReadableProjectBlob);
    const api: DesktopApi = {
      openProject: async () => ({
        status: 'opened',
        file: 'r1-open',
        bytes: new TextEncoder().encode(nativeText).buffer,
      }),
      writeProject: async () => ({ status: 'cancelled' }),
      writeExport: async () => ({ status: 'cancelled' }),
      releaseFile: () => undefined,
      onMenuCommand: () => () => undefined,
      onCloseRequest: () => () => undefined,
      editText: () => undefined,
      setDocumentState: () => undefined,
      ready: () => undefined,
      requestCloseDecision: async () => 'cancel',
      completeClose: () => undefined,
    };
    vi.stubGlobal('mapGeneratorDesktop', channel === 'desktop' ? api : undefined);
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [
        EditorStore,
        {
          provide: IconDecoder,
          useValue: {
            decode: async () => ({ image: document.createElement('img'), width: 8, height: 4 }),
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    root = fixture.nativeElement as HTMLElement;
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    fixture.detectChanges();
  }

  afterEach(() => {
    fixture?.destroy();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function open(text: string): Promise<void> {
    fixture.componentInstance.message.set(null);
    if (channel === 'desktop') {
      nativeText = text;
      fixture.componentInstance.openPicker();
    } else {
      const input = root.querySelector<HTMLInputElement>('input[type="file"][accept*=".json"]');
      expect(input, 'browser Open input exists').not.toBeNull();
      const file = new Blob([text], { type: 'application/json' });
      Object.defineProperty(input!, 'files', { configurable: true, value: [file] });
      input!.dispatchEvent(new Event('change', { bubbles: true }));
    }
    for (let i = 0; i < 200; i++) {
      fixture.detectChanges();
      if (fixture.componentInstance.message() || store.project.settings.name === 'Oriented map')
        return;
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    throw new Error('R1 Open did not reach either a loaded document or a visible error');
  }

  async function accepts(selectedChannel: 'browser' | 'desktop'): Promise<void> {
    await mount(selectedChannel);
    for (const custom of [false, true]) {
      store.loadProject(createMapProject({ width: 128, height: 128 }));
      await open(projectText({ rotation: 180, mirror: true }, custom));
      expect(fixture.componentInstance.message()).toBeNull();
      expect(store.project.settings.name).toBe('Oriented map');
      expect(store.project.symbols[1]).toMatchObject({ rotation: 180, mirror: true });
    }
  }

  async function rejects(selectedChannel: 'browser' | 'desktop'): Promise<void> {
    await mount(selectedChannel);
    store.setMapTitle('Unsaved active map');
    const active = store.project;
    const saved = serializeProject(active),
      revision = store.documentRevision();
    for (const [field, value] of [
      ['rotation', null],
      ['rotation', '4'],
      ['rotation', 180.01],
      ['mirror', 1],
      ['mirror', null],
    ] as const) {
      await open(projectText({ [field]: value }));
      const alert = root.querySelector('[role="alert"]');
      expect(alert, 'Open error is displayed in the existing alert').not.toBeNull();
      expect(alert!.textContent).toContain('Could not open file:');
      expect(alert!.textContent).toContain(`symbols[1].${field}`);
      expect(store.project).toBe(active);
      expect(serializeProject(active)).toBe(saved);
      expect(store.documentRevision()).toBe(revision);
      expect(store.documentDirty()).toBe(true);
    }
  }

  it('R1 browser Open accepts and retains stored transforms before installing the map', () =>
    accepts('browser'));
  it('R1 desktop Open accepts and retains stored transforms before installing the map', () =>
    accepts('desktop'));
  it('R1 browser Open reports indexed transform errors and retains the active document', () =>
    rejects('browser'));
  it('R1 desktop Open reports indexed transform errors and retains the active document', () =>
    rejects('desktop'));
});
