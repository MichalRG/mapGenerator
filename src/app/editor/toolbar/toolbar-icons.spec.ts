import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { MapAsset } from '../../map/assets';
import { EditorStore, type IconChoice } from '../editor-store';
import { IconDecoder } from '../icon-decoder';
import type { IconFile } from '../icon-import';
import { ALL_TOOLS } from '../tools';
import { FileDownload } from '../file-download';
import { PngEncoder } from '../png-export';
import { Toolbar } from './toolbar';
import { revealSymbolCategory, rootSymbolCategoryNames, SYMBOL_LIBRARY_ROOT_LABELS } from './symbol-picker-test-helpers';

/**
 * A1 T12 (AC1, AC2, AC5, AC7, AC9, AC11, AC12): the Import icons… control and the Custom section of
 * the Symbol palette. Toolbar is mounted alone on a plain host. Decoding is a fake IconDecoder and
 * the file picker is driven by defining `files` on the hidden input.
 */

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}
async function completeNew(fixture: ComponentFixture<unknown>, dirty: boolean): Promise<void> {
  await settle(fixture);
  const root = fixture.nativeElement as HTMLElement;
  const dialog = root.querySelector<HTMLElement>('[role="dialog"]');
  expect(dialog, 'New size picker').not.toBeNull();
  const create = Array.from(dialog!.querySelectorAll<HTMLButtonElement>('button'))
    .find((b) => /^(?:Create|New)(?: (?:new )?map)?$/i.test(b.textContent?.trim() ?? '') && !b.disabled);
  expect(create).toBeDefined();
  create!.click();
  await settle(fixture);
  if (dirty) {
    const discard = Array.from(root.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'))
      .find((b) => /^(?:Discard|Replace)\b/i.test(b.textContent?.trim() ?? '') && !b.disabled);
    expect(discard).toBeDefined();
    discard!.click();
    await settle(fixture);
  }
}
const flush = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const SVG_TEXT = '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>';
function png(name: string, tag = 0): IconFile {
  const bytes = new Uint8Array(16);
  bytes.set(SIGNATURE);
  bytes[8] = tag;
  return {
    name,
    type: 'image/png',
    size: bytes.length,
    arrayBuffer: () => Promise.resolve(bytes.buffer.slice(0)),
  };
}
function svg(name: string, text = SVG_TEXT): IconFile {
  const bytes = new TextEncoder().encode(text);
  return {
    name,
    type: 'image/svg+xml',
    size: bytes.length,
    arrayBuffer: () => Promise.resolve(bytes.buffer.slice(0)),
  };
}
const pngData = (n: number): string =>
  'data:image/png;base64,' + btoa(String.fromCharCode(...SIGNATURE, n));

describe('Toolbar icon import and the Custom palette section (Toolbar mounted alone)', () => {
  let fixture: ComponentFixture<Toolbar>;
  let toolbar: Toolbar;
  let store: EditorStore;
  let choice: IconChoice;
  let root: HTMLElement;

  beforeEach(async () => {
    const decoder = {
      decode: vi.fn((url: string) =>
        Promise.resolve({ image: { url } as unknown as CanvasImageSource, width: 8, height: 8 }),
      ),
    };
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [
        EditorStore,
        { provide: IconDecoder, useValue: decoder },
        { provide: FileDownload, useValue: { download: vi.fn() } },
        { provide: PngEncoder, useValue: { encode: vi.fn(() => Promise.resolve(new Blob(['png']))) } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    toolbar = fixture.componentInstance;
    store = TestBed.inject(EditorStore);
    choice = store as unknown as IconChoice;
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const all = <T extends Element = HTMLElement>(selector: string, scope: ParentNode = root): T[] =>
    Array.from(scope.querySelectorAll<T>(selector));
  const text = (el: Element | null | undefined): string => el?.textContent?.trim() ?? '';
  const properties = (): HTMLElement => {
    const found = all('aside.properties[aria-label="Properties"]');
    expect(found.length, 'one Properties panel').toBe(1);
    return found[0];
  };
  const menuBar = (): HTMLElement => {
    const found = all('nav.menu-bar');
    expect(found.length, 'one menu bar').toBe(1);
    return found[0];
  };
  const palette = (): HTMLElement => {
    const found = all('[role="group"][aria-label="Symbol palette"]');
    expect(found.length, 'exactly one Symbol palette').toBe(1);
    return found[0];
  };
  const radios = (): HTMLButtonElement[] => all<HTMLButtonElement>('[role="radio"]', palette());
  const customRadios = (): HTMLButtonElement[] => radios().filter((radio) => radio.querySelector('img') !== null);
  async function openCategory(label: string | RegExp): Promise<void> {
    revealSymbolCategory(fixture, label);
    const button = all<HTMLButtonElement>('button', palette()).find((b) => {
      const name = b.getAttribute('aria-label') ?? text(b);
      return typeof label === 'string' ? name === label : label.test(name);
    });
    expect(button, String(label)).toBeDefined();
    button!.click();
    await settle(fixture);
  }
  const categoryNames = () => rootSymbolCategoryNames(palette());
  const builtInCategories = SYMBOL_LIBRARY_ROOT_LABELS;
  const importButtons = (): HTMLButtonElement[] =>
    all<HTMLButtonElement>('button', properties()).filter((b) => text(b) === 'Import icons…');
  const importButton = (): HTMLButtonElement => {
    const found = importButtons();
    expect(found.length, 'exactly one Import icons… button').toBe(1);
    return found[0];
  };
  const fileInputs = (): HTMLInputElement[] => all<HTMLInputElement>('input[type="file"]');
  const importInput = (): HTMLInputElement => {
    const found = all<HTMLInputElement>('input[type="file"]', properties());
    expect(found.length, 'exactly one file input in the Properties panel').toBe(1);
    return found[0];
  };
  const alerts = (): HTMLElement[] => all('[role="alert"]');

  async function useTool(id: Parameters<EditorStore['selectTool']>[0]): Promise<void> {
    store.selectTool(id);
    await settle(fixture);
  }

  /** Drives the hidden import input like a file picker and returns every value assigned to it. */
  async function pick(files: IconFile[] | null): Promise<string[]> {
    const input = importInput();
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    const assigned: string[] = [];
    Object.defineProperty(input, 'value', {
      configurable: true,
      get: () => 'C:\\fakepath\\icon.png',
      set: (v: string) => {
        assigned.push(v);
      },
    });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await flush();
    await settle(fixture);
    return assigned;
  }

  async function withIcons(...names: string[]): Promise<void> {
    await useTool('place-symbol');
    choice.addIcons(
      store.project,
      names.map((name, i) => ({ name, data: pngData(i + 1) })),
    );
    await settle(fixture);
    await openCategory('Custom');
  }

  describe('the Import icons… control', () => {
    it('is a button after the Symbol palette, outside it, with a hidden multiple PNG and SVG file input', async () => {
      await useTool('place-symbol');
      const button = importButton();
      expect(button.type).toBe('button');
      expect(palette().contains(button)).toBe(false);
      expect(palette().compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      const input = importInput();
      expect(input.multiple).toBe(true);
      expect(input.hidden).toBe(true);
      expect(input.accept).toMatch(/png/i);
      expect(input.accept).toMatch(/svg/i);
      expect(palette().contains(input)).toBe(false);
      expect(radios()).toEqual([]);
      expect(categoryNames()).toEqual(builtInCategories);
    });

    it('opens the picker by clicking the hidden input', async () => {
      await useTool('place-symbol');
      const click = vi.spyOn(importInput(), 'click').mockImplementation(() => undefined);
      importButton().click();
      expect(click).toHaveBeenCalledTimes(1);
    });

    it('leaves the menu-bar Open input as the first file input in the document', async () => {
      await useTool('place-symbol');
      importButton();
      expect(fileInputs().length).toBe(2);
      expect(menuBar().contains(fileInputs()[0])).toBe(true);
      expect(fileInputs()[0].accept).toMatch(/json/);
    });

    it('exists only under Place symbol: no other tool has the button or a second file input', async () => {
      await useTool('place-symbol');
      expect(importButtons().length).toBe(1);
      expect(fileInputs().length).toBe(2);
      for (const tool of ALL_TOOLS) {
        if (tool.id === 'place-symbol') continue;
        await useTool(tool.id);
        expect(importButtons().length, `Import icons… under ${tool.id}`).toBe(0);
        // The Crest tool has its own Import crest… input (crest-properties).
        expect(fileInputs().length, `file inputs under ${tool.id}`).toBe(tool.id === 'crest' ? 2 : 1);
        expect(menuBar().contains(fileInputs()[0])).toBe(true);
      }
    });

    it('adds no control to the menu bar', async () => {
      await useTool('place-symbol');
      importButton();
      const labels = all('button', menuBar()).map((b) => text(b));
      expect(labels.some((l) => /import|icon/i.test(l))).toBe(false);
    });
  });

  describe('choosing files', () => {
    it('imports every chosen file in picker order and resets the input value', async () => {
      await useTool('place-symbol');
      const assigned = await pick([png('Dragon.png', 1), svg('Tree.svg'), png('Castle two.png', 3)]);
      expect(assigned).toContain('');
      expect(customRadios().map((r) => r.getAttribute('aria-label'))).toEqual(['Dragon', 'Tree', 'Castle two']);
      expect(choice.icons().map((a: MapAsset) => a.name)).toEqual(['Dragon', 'Tree', 'Castle two']);
      expect(alerts()).toEqual([]);
    });

    it('changes nothing and shows no message for a change without files', async () => {
      await useTool('place-symbol');
      importButton();
      for (const files of [[], null]) {
        await pick(files);
        expect(choice.icons()).toEqual([]);
        expect(alerts()).toEqual([]);
      }
    });

    it('shows one located message in the menu-bar alert for a rejected file and still imports the others', async () => {
      await useTool('place-symbol');
      const bad: IconFile = { name: 'notes.txt', type: 'text/plain', size: 3, arrayBuffer: () => Promise.resolve(new ArrayBuffer(3)) };
      await pick([bad, png('Good.png', 2)]);
      expect(alerts().length).toBe(1);
      expect(menuBar().contains(alerts()[0])).toBe(true);
      expect(text(alerts()[0]).startsWith('Could not import icon ')).toBe(true);
      expect(text(alerts()[0])).toContain('notes.txt');
      expect(choice.icons().map((a: MapAsset) => a.name)).toEqual(['Good']);
      expect(store.canUndo()).toBe(false);
    });

    it('changes nothing when every file of the pick is rejected', async () => {
      await useTool('place-symbol');
      await pick([{ name: 'a.gif', type: 'image/gif', size: 1, arrayBuffer: () => Promise.resolve(new ArrayBuffer(1)) }]);
      expect(alerts().length).toBe(1);
      expect(choice.icons()).toEqual([]);
      expect('assets' in store.project).toBe(false);
      expect(radios()).toEqual([]);
      expect(categoryNames()).toEqual(builtInCategories);
    });

    it('clears an earlier message when a later import succeeds', async () => {
      await useTool('place-symbol');
      toolbar.message.set('Could not import icon "old.gif": only PNG and SVG files can be imported.');
      await settle(fixture);
      expect(alerts().length).toBe(1);
      await pick([png('Fine.png', 1)]);
      expect(alerts()).toEqual([]);
      expect(customRadios().length).toBe(1);
    });
  });

  describe('the Custom section', () => {
    it('S1 Custom is absent without icons while all built-in categories remain available', async () => {
      await useTool('place-symbol');
      importButton();
      expect(radios()).toEqual([]);
      expect(categoryNames()).toEqual(builtInCategories);
      expect(text(properties())).not.toContain('Custom');
    });

    it('S1 Custom lists project icons in order with their names and thumbnails', async () => {
      await withIcons('Dragon', 'Tree');
      const group = palette();
      expect(radios().length).toBe(choice.icons().length);
      const [dragon, tree] = customRadios();
      for (const [radio, name, n] of [[dragon, 'Dragon', 1], [tree, 'Tree', 2]] as const) {
        expect(radio.type).toBe('button');
        expect(radio.getAttribute('role')).toBe('radio');
        expect(radio.getAttribute('aria-label')).toBe(name);
        expect(radio.getAttribute('title')).toBe(name);
        expect(radio.hasAttribute('aria-pressed')).toBe(false);
        expect(group.contains(radio)).toBe(true);
        const image = radio.querySelector('img');
        expect(image, `thumbnail of ${name}`).not.toBeNull();
        expect(image?.getAttribute('alt')).toBe('');
        expect(image?.getAttribute('aria-hidden')).toBe('true');
        expect(image?.getAttribute('src')).toBe(pngData(n));
        expect(radio.querySelector('svg')).toBeNull();
      }
    });

    it('S1 Custom is the last category and opens only imported icon swatches', async () => {
      await withIcons('Dragon');
      expect(radios().map((radio) => radio.getAttribute('aria-label'))).toEqual(['Dragon']);
      await openCategory(/back|categories/i);
      expect(categoryNames()).toEqual([...builtInCategories, 'Custom']);
      await openCategory('Custom');
      expect(radios()).toEqual(customRadios());
    });

    it('keeps every button inside the palette a radio', async () => {
      await withIcons('Dragon', 'Tree');
      const group = palette().querySelector('[role="radiogroup"]');
      expect(group).not.toBeNull();
      expect(all('button', group!).length).toBe(radios().length);
    });

    it('makes the first imported icon the active choice, with no built-in checked', async () => {
      await withIcons('Dragon', 'Tree');
      expect(customRadios().map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false']);
      await openCategory(/back|categories/i);
      await openCategory('Mountains');
      expect(radios().map((r) => r.getAttribute('aria-label'))).toEqual(['Mountain', 'Mountain range', 'Mountain trio', 'Snowy peak', 'Ice Mountains', 'Rock Mountains', 'Hill', 'Blended peak', 'Blended range', 'Foothills', 'Shaded peak', 'Sketched peak', 'Sketched range', 'Sketched ridge', 'Hill pair', 'Hill range', 'Desert hill', 'Dune', 'Dune pair', 'Dune field', 'Mountains and hills', 'Mountains and dunes', '3D peak', '3D peak (outlined)', '3D snowy peak', '3D snowy peak (outlined)', '3D mountain range', '3D mountain range (outlined)', '3D hill', '3D hill (outlined)', '3D foothills', '3D foothills (outlined)', '3D snowy hill', '3D snowy foothills']);
      expect(radios().some((r) => r.getAttribute('aria-checked') === 'true')).toBe(false);
    });

    it('checks only the clicked Custom radio and shows its name in the status text', async () => {
      await withIcons('Dragon', 'Tree');
      customRadios()[1].click();
      await settle(fixture);
      expect(radios().filter((r) => r.getAttribute('aria-checked') === 'true')).toEqual([customRadios()[1]]);
      expect(choice.activeIconId()).toBe('icon-2');
      expect(store.statusText()).toBe('Place symbol: Tree · Scale 1');
      expect(store.canUndo()).toBe(false);
      expect(store.project.symbols).toEqual([]);
    });

    it('returns to a built-in kind when its radio is clicked, with no Custom radio checked', async () => {
      await withIcons('Dragon');
      await openCategory(/back|categories/i);
      await openCategory('Fortifications');
      radios()[0].click();
      await settle(fixture);
      expect(radios().filter((r) => r.getAttribute('aria-checked') === 'true')).toEqual([radios()[0]]);
      expect(choice.activeIconId()).toBeNull();
      expect(store.activeSymbolKind()).toBe('castle');
      await openCategory(/back|categories/i);
      await openCategory('Custom');
      expect(customRadios()[0].getAttribute('aria-checked')).toBe('false');
    });

    it('shows an icon name as plain text, never as markup', async () => {
      const name = '<img src=x onerror=alert(1)>';
      await withIcons(name);
      const radio = customRadios()[0];
      expect(radio.getAttribute('aria-label')).toBe(name);
      expect(radio.getAttribute('title')).toBe(name);
      expect(root.querySelector('img[src="x"]')).toBeNull();
    });

    it('S1 Custom disappears after New leaving the built-in category list', async () => {
      await withIcons('Dragon', 'Tree');
      expect(customRadios().length).toBe(2);
      Array.from(menuBar().querySelectorAll('button')).find((b) => text(b) === 'New')?.click();
      await completeNew(fixture, store.documentDirty());
      await settle(fixture);
      expect(radios()).toEqual([]);
      expect(categoryNames()).toEqual(builtInCategories);
      expect(text(properties())).not.toContain('Custom');
    });
  });
});
