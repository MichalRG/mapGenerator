import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import type { DesktopApi } from '../desktop-bridge';
import { EditorStore } from '../editor-store';
import { IconDecoder } from '../icon-decoder';
import { Toolbar } from './toolbar';

function projectText(shade: unknown, custom: boolean): string {
  const project = createMapProject({ width: 128, height: 128 });
  project.settings.name = 'Replacement';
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
    { kind: 'tower', x: 8, y: 8, scale: 1 },
    {
      ...(custom ? { asset: 'arrow' } : { kind: 'conifer' }),
      x: 64,
      y: 64,
      scale: 1,
      shade,
    },
  ];
  return JSON.stringify(file).replace('"OVERFLOW"', '1e400');
}

describe('R3 Open shade errors', () => {
  let fixture: ComponentFixture<Toolbar> | undefined;
  let root: HTMLElement;
  let store: EditorStore;
  let nativeText = '';

  function unmount(): void {
    fixture?.destroy();
    fixture = undefined;
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
  afterEach(unmount);

  async function mount(channel: 'browser' | 'desktop'): Promise<void> {
    const NativeBlob = Blob;
    class ReadableProjectBlob extends NativeBlob {
      override text(): Promise<string> {
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () =>
            reject(new Error('Project blob could not be read'));
          reader.readAsText(this);
        });
      }
    }
    vi.stubGlobal('Blob', ReadableProjectBlob);
    const api: DesktopApi = {
      openProject: async () => ({
        status: 'opened',
        file: 'r3-open',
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
    vi.stubGlobal(
      'mapGeneratorDesktop',
      channel === 'desktop' ? api : undefined,
    );
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [
        EditorStore,
        {
          provide: IconDecoder,
          useValue: {
            decode: async () => ({
              image: document.createElement('img'),
              width: 8,
              height: 4,
            }),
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

  async function open(
    channel: 'browser' | 'desktop',
    text: string,
  ): Promise<void> {
    fixture!.componentInstance.message.set(null);
    if (channel === 'desktop') {
      nativeText = text;
      fixture!.componentInstance.openPicker();
    } else {
      const input = root.querySelector<HTMLInputElement>(
        'input[type="file"][accept*=".json"]',
      );
      expect(input, 'browser Open input exists').not.toBeNull();
      Object.defineProperty(input!, 'files', {
        configurable: true,
        value: [new Blob([text], { type: 'application/json' })],
      });
      input!.dispatchEvent(new Event('change', { bubbles: true }));
    }
    for (let attempt = 0; attempt < 200; attempt++) {
      fixture!.detectChanges();
      if (
        fixture!.componentInstance.message() ||
        store.project.settings.name === 'Replacement'
      )
        return;
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    throw new Error('Open did not settle to a document or an error');
  }

  it('R3 browser and desktop Open identify invalid shade without replacing the document or losing undo', async () => {
    for (const channel of ['browser', 'desktop'] as const) {
      await mount(channel);
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 64, y: 64 });
      const active = store.project;
      const before = serializeProject(active),
        revision = store.documentRevision();
      expect(store.canUndo()).toBe(true);
      for (const custom of [false, true]) {
        for (const shade of [
          null,
          '0.2',
          true,
          false,
          'OVERFLOW',
          -1.0000001,
          1.0000001,
        ]) {
          await open(channel, projectText(shade, custom));
          const alert = root.querySelector('[role="alert"]');
          expect(
            alert,
            `${channel} Open displays its rejection`,
          ).not.toBeNull();
          expect(alert!.textContent).toContain('Could not open file:');
          expect(alert!.textContent).toContain('symbols[1].shade');
          expect(store.project).toBe(active);
          expect(serializeProject(store.project)).toBe(before);
          expect(store.documentRevision()).toBe(revision);
          expect(store.documentDirty()).toBe(true);
          expect(store.canUndo()).toBe(true);
        }
      }
      store.undo();
      expect(store.project.symbols).toEqual([]);
      expect(store.canUndo()).toBe(false);
      store.redo();
      expect(serializeProject(store.project)).toBe(before);
      unmount();
    }
  });
});
