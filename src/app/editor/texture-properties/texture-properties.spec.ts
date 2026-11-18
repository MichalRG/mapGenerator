import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { MapTexture, TextureArea } from '../../map/textures';
import { EditorStore, type TextureChoice } from '../editor-store';
import { IconDecoder } from '../icon-decoder';
import type { TextureFile } from '../texture-import';
import { TextureProperties } from './texture-properties';

/**
 * A2 T11: the Textures controls on their own. TextureProperties is mounted on a plain host with a real
 * store (it needs no ancestor), and reports through its `message` output: null after an applied import or
 * a removal, the rejection text after a rejected file. Decoding is a fake IconDecoder and the file picker
 * is driven by defining `files` on the hidden inputs.
 */

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}
const flush = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
function fileOf(name: string, bytes: Uint8Array, type = 'image/png'): TextureFile {
  return { name, type, size: bytes.length, arrayBuffer: () => Promise.resolve(bytes.slice().buffer) };
}
function png(name: string, tag = 0): TextureFile {
  const bytes = new Uint8Array(16);
  bytes.set(SIGNATURE);
  bytes[8] = tag;
  return fileOf(name, bytes);
}
const tex = (name: string, n: number): MapTexture => ({
  name,
  data: 'data:image/png;base64,' + btoa(String.fromCharCode(...SIGNATURE, n)),
});

interface MessageOutput {
  subscribe(listener: (value: string | null) => void): unknown;
}

describe('TextureProperties (mounted alone)', () => {
  let fixture: ComponentFixture<TextureProperties>;
  let store: EditorStore;
  let choice: TextureChoice;
  let root: HTMLElement;
  let messages: Array<string | null>;

  beforeEach(async () => {
    const decoder = {
      decode: vi.fn((url: string) => Promise.resolve({ image: { url } as unknown as CanvasImageSource, width: 8, height: 8 })),
    };
    await TestBed.configureTestingModule({
      imports: [TextureProperties],
      providers: [EditorStore, { provide: IconDecoder, useValue: decoder }],
    }).compileComponents();
    fixture = TestBed.createComponent(TextureProperties);
    store = TestBed.inject(EditorStore);
    choice = store as unknown as TextureChoice;
    root = fixture.nativeElement as HTMLElement;
    messages = [];
    ((fixture.componentInstance as unknown as { message: MessageOutput }).message).subscribe((m) => messages.push(m));
    await settle(fixture);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const all = <T extends Element = HTMLElement>(selector: string): T[] => Array.from(root.querySelectorAll<T>(selector));
  const text = (el: Element | null | undefined): string => el?.textContent?.trim() ?? '';
  const group = (label: string): HTMLElement => {
    const found = all('[role="group"]').filter((g) => g.getAttribute('aria-label') === label);
    expect(found.length, `one ${label} group`).toBe(1);
    return found[0];
  };
  const buttonIn = (scope: HTMLElement, label: string): HTMLButtonElement => {
    const found = Array.from(scope.querySelectorAll<HTMLButtonElement>('button')).filter((b) => text(b) === label);
    expect(found.length, `one ${label} button`).toBe(1);
    return found[0];
  };
  const inputId = (area: TextureArea): string => `#texture-file-${area}`;

  async function pick(area: TextureArea, file: TextureFile): Promise<void> {
    const input = root.querySelector<HTMLInputElement>(inputId(area));
    expect(input, `the ${area} input`).not.toBeNull();
    if (!input) return;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    Object.defineProperty(input, 'value', { configurable: true, get: () => 'C:\\fakepath\\t.png', set: () => undefined });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await flush();
    await settle(fixture);
  }

  it('has a Land and a Sea and water group, each with an import and a remove button and a no-texture state', () => {
    for (const [label, importLabel, removeLabel] of [
      ['Land texture', 'Import land texture…', 'Remove land texture'],
      ['Sea and water texture', 'Import sea and water texture…', 'Remove sea and water texture'],
    ]) {
      const g = group(label);
      expect(text(g)).toContain('No texture');
      expect(buttonIn(g, importLabel).disabled).toBe(false);
      expect(buttonIn(g, removeLabel).disabled).toBe(true);
    }
    expect(all('input[type="checkbox"]').length).toBe(0);
    expect(all('input[type="file"]').length).toBe(2);
  });

  it('emits null after an applied import and shows the file name as the state', async () => {
    await pick('land', png('Grass.png', 1));
    expect(messages).toEqual([null]);
    expect(choice.textures().land?.name).toBe('Grass');
    expect(text(group('Land texture'))).toContain('Grass');
    expect(text(group('Sea and water texture'))).toContain('No texture');
  });

  it('emits the rejection message for a rejected file and leaves the texture', async () => {
    choice.setTexture(store.project, 'sea', tex('Keep', 4));
    await settle(fixture);
    await pick('sea', fileOf('shape.svg', new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/svg+xml'));
    expect(messages).toEqual(['Could not import texture "shape.svg": only PNG files can be used as textures.']);
    expect(choice.textures().sea).toEqual(tex('Keep', 4));
    expect(text(group('Sea and water texture'))).toContain('Keep');
  });

  it('removes only the texture of its area, emits null and is not an undo step', async () => {
    choice.setTexture(store.project, 'land', tex('Grass', 1));
    choice.setTexture(store.project, 'sea', tex('Waves', 2));
    await settle(fixture);
    buttonIn(group('Land texture'), 'Remove land texture').click();
    await settle(fixture);
    expect(messages).toEqual([null]);
    expect(choice.textures()).toEqual({ sea: tex('Waves', 2) });
    expect(text(group('Land texture'))).toContain('No texture');
    expect(buttonIn(group('Land texture'), 'Remove land texture').disabled).toBe(true);
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(false);
  });
});
