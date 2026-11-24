import { TestBed } from '@angular/core/testing';
import { iconDataUrl } from '../map/assets';
import { createMapProject } from '../map/map-project';
import { serializeProject } from '../map/project-file';
import { EditorStore } from './editor-store';
import { IconDecoder } from './icon-decoder';
import { IconImporter, type IconFile } from './icon-import';
import type { SymbolIcon } from '../map/symbol-render';

const bytes = new TextEncoder().encode(
  '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><path d="M0 0L8 8"/></svg>',
);
function iconFile(name: string): IconFile {
  return {
    name,
    type: 'image/svg+xml',
    size: bytes.length,
    arrayBuffer: async () => bytes.buffer.slice(0),
  };
}

describe('S1 queued import project ownership', () => {
  it('S1 discards both decoding and queued icon batches after project replacement', async () => {
    let release!: (icon: SymbolIcon) => void;
    let started!: () => void;
    const entered = new Promise<void>((resolve) => {
      started = resolve;
    });
    const held = new Promise<SymbolIcon>((resolve) => {
      release = resolve;
    });
    const ready: SymbolIcon = {
      image: document.createElement('img'),
      width: 8,
      height: 8,
    };
    const decode = vi
      .fn()
      .mockImplementationOnce(() => {
        started();
        return held;
      })
      .mockResolvedValue(ready);
    TestBed.configureTestingModule({
      providers: [
        EditorStore,
        IconImporter,
        { provide: IconDecoder, useValue: { decode } },
      ],
    });
    const store = TestBed.inject(EditorStore);
    const importer = TestBed.inject(IconImporter);
    store.selectTool('place-symbol');
    const first = importer.importFiles([iconFile('decoding.svg')]);
    await entered;
    const second = importer.importFiles([iconFile('queued.svg')]);
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    store.addIcons(store.project, [
      { name: 'Replacement', data: iconDataUrl('svg', bytes) },
    ]);
    store.selectSymbolKind('bridge');
    store.markDocumentSaved(store.documentRevision());
    const before = serializeProject(store.project);
    const revision = store.documentRevision();
    release(ready);
    const reports = await Promise.all([first, second]);
    expect(serializeProject(store.project)).toBe(before);
    expect(reports).toEqual([
      { added: [], message: null },
      { added: [], message: null },
    ]);
    expect(store.icons().map((icon) => icon.name)).toEqual(['Replacement']);
    expect(store.activeIconId()).toBeNull();
    expect(store.activeSymbolKind()).toBe('bridge');
    expect(store.documentRevision()).toBe(revision);
    expect(store.documentDirty()).toBe(false);
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(false);
  });
});
