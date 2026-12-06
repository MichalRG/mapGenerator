import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { MapAsset } from '../../map/assets';
import { EditorStore, type IconChoice, type IconRemoval } from '../editor-store';
import { FileDownload } from '../file-download';
import { IconDecoder } from '../icon-decoder';
import { PngEncoder } from '../png-export';
import { ALL_TOOLS } from '../tools';
import { Toolbar } from './toolbar';

/**
 * A1 T14 (AC29, AC30, AC35): the Remove icon button under the Symbol palette. Every absence check is
 * anchored on a fixture where the button exists. States are read through the disabled attribute, the
 * title, the visible reason and aria-describedby after change detection; a disabled button is never
 * clicked, because the store guard is covered in editor-store-icon-removal.spec.ts.
 */

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

const pngData = (n: number): string =>
  'data:image/png;base64,' + btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n));

const NO_ICON_REASON = 'Choose an imported icon in the Custom section to remove it.';
const inUseReason = (name: string): string =>
  `The icon "${name}" is used on the map or in the undo history, so it cannot be removed.`;
const removableTitle = (name: string): string => `Remove the icon "${name}" from the palette.`;

describe('Toolbar Remove icon button (Toolbar mounted alone)', () => {
  let fixture: ComponentFixture<Toolbar>;
  let toolbar: Toolbar;
  let store: EditorStore;
  let choice: IconChoice;
  let removal: IconRemoval;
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
    removal = store as unknown as IconRemoval;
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
  const menuBar = (): HTMLElement => all('nav.menu-bar')[0];
  const palette = (): HTMLElement => {
    const found = all('[role="group"][aria-label="Symbol palette"]');
    expect(found.length, 'exactly one Symbol palette').toBe(1);
    return found[0];
  };
  const radios = (): HTMLButtonElement[] => all<HTMLButtonElement>('[role="radio"]', palette());
  const customRadios = (): HTMLButtonElement[] => radios().filter((radio) => radio.querySelector('img') !== null);
  const builtInCategories = ['Mountains', 'Trees', 'Settlements', 'Markers', 'Fortifications', 'Landmarks', 'Sea', 'Weather', 'Creatures', 'People', 'Beastfolk'];
  const categoryNames = (): string[] =>
    all<HTMLButtonElement>('button', palette()).map((b) => b.getAttribute('aria-label') ?? text(b));
  async function openCategory(label: string | RegExp): Promise<void> {
    const button = all<HTMLButtonElement>('button', palette()).find((b) => {
      const name = b.getAttribute('aria-label') ?? text(b);
      return typeof label === 'string' ? name === label : label.test(name);
    });
    expect(button, String(label)).toBeDefined();
    button!.click();
    await settle(fixture);
  }
  const panelButtons = (label: string): HTMLButtonElement[] =>
    all<HTMLButtonElement>('button', properties()).filter((b) => text(b) === label);
  const removeButton = (): HTMLButtonElement => {
    const found = panelButtons('Remove icon');
    expect(found.length, 'exactly one Remove icon button').toBe(1);
    return found[0];
  };
  const alerts = (): HTMLElement[] => all('[role="alert"]');

  async function useTool(id: Parameters<EditorStore['selectTool']>[0]): Promise<void> {
    store.selectTool(id);
    await settle(fixture);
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

  /** The visible reason that aria-describedby of the button names, or null. */
  function describedReason(button: HTMLButtonElement): string | null {
    const id = button.getAttribute('aria-describedby');
    if (!id) return null;
    const target = root.ownerDocument.getElementById(id) ?? root.querySelector(`[id="${id}"]`);
    return target ? text(target) : null;
  }

  describe('where it is', () => {
    it('is one button after Import icons… and the palette, outside the palette, while icons exist', async () => {
      await withIcons('Dragon', 'Tree');
      const button = removeButton();
      expect(button.type).toBe('button');
      expect(palette().contains(button)).toBe(false);
      expect(palette().compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      const importButton = panelButtons('Import icons…')[0];
      expect(importButton).toBeDefined();
      expect(importButton.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      const group = palette().querySelector('[role="radiogroup"]');
      expect(group).not.toBeNull();
      expect(all('button', group!).length).toBe(radios().length);
      expect(text(button)).toBe('Remove icon');
    });

    it('is absent while the project has no icons, with the rest of the panel in place', async () => {
      await withIcons('Dragon');
      removeButton();
      removal.removeIcon('icon-1');
      await settle(fixture);
      expect(panelButtons('Import icons…').length).toBe(1);
      expect(radios()).toEqual([]);
      expect(categoryNames()).toEqual(builtInCategories);
      expect(panelButtons('Remove icon').length).toBe(0);
    });

    it('is absent under every other tool and never in the menu bar', async () => {
      await withIcons('Dragon', 'Tree');
      removeButton();
      expect(all('button', menuBar()).some((b) => /remove/i.test(text(b)))).toBe(false);
      for (const tool of ALL_TOOLS) {
        if (tool.id === 'place-symbol') continue;
        await useTool(tool.id);
        expect(panelButtons('Remove icon').length, `Remove icon under ${tool.id}`).toBe(0);
        expect(all('button').some((b) => text(b) === 'Remove icon'), `anywhere under ${tool.id}`).toBe(false);
      }
      await useTool('place-symbol');
      removeButton();
    });
  });

  describe('its three states', () => {
    it('is disabled with a reason while a built-in kind is the active choice', async () => {
      await withIcons('Dragon');
      store.selectSymbolKind('castle');
      await settle(fixture);
      const button = removeButton();
      expect(button.disabled).toBe(true);
      expect(button.getAttribute('title')).toBe(NO_ICON_REASON);
      expect(describedReason(button)).toBe(NO_ICON_REASON);
      expect(text(button)).toBe('Remove icon');
    });

    it('is disabled with a reason while the active icon is in use', async () => {
      await withIcons('Dragon');
      store.placeSymbol({ x: 100, y: 100 });
      await settle(fixture);
      const button = removeButton();
      expect(button.disabled).toBe(true);
      expect(button.getAttribute('title')).toBe(inUseReason('Dragon'));
      expect(describedReason(button)).toBe(inUseReason('Dragon'));
      expect(text(button)).toBe('Remove icon');
    });

    it('is enabled without a reason for an unused active icon', async () => {
      await withIcons('Dragon', 'Tree');
      customRadios()[1].click();
      await settle(fixture);
      const button = removeButton();
      expect(button.disabled).toBe(false);
      expect(button.getAttribute('title')).toBe(removableTitle('Tree'));
      expect(describedReason(button) ?? '').toBe('');
      expect(text(button)).toBe('Remove icon');
    });

    it('follows place, undo and an edit that clears the redo stack', async () => {
      await withIcons('Dragon');
      expect(removeButton().disabled).toBe(false);
      store.placeSymbol({ x: 100, y: 100 });
      await settle(fixture);
      expect(removeButton().disabled).toBe(true);
      store.undo();
      await settle(fixture);
      expect(removeButton().disabled).toBe(true);
      expect(removeButton().getAttribute('title')).toBe(inUseReason('Dragon'));
      store.selectTool('land');
      store.beginStroke({ x: 100, y: 100 });
      store.endStroke();
      await useTool('place-symbol');
      expect(removeButton().disabled).toBe(false);
      expect(removeButton().getAttribute('title')).toBe(removableTitle('Dragon'));
    });

    it('follows the clicked radio between a used and an unused icon', async () => {
      await withIcons('Dragon', 'Tree');
      store.placeSymbol({ x: 100, y: 100 });
      await settle(fixture);
      expect(removeButton().disabled).toBe(true);
      customRadios()[1].click();
      await settle(fixture);
      expect(removeButton().disabled).toBe(false);
      customRadios()[0].click();
      await settle(fixture);
      expect(removeButton().disabled).toBe(true);
      await openCategory(/back|categories/i);
      await openCategory('Mountains');
      radios()[0].click();
      await settle(fixture);
      expect(removeButton().disabled).toBe(true);
      expect(removeButton().getAttribute('title')).toBe(NO_ICON_REASON);
    });

    it('shows its reason as plain text, not as an alert, so the menu bar keeps its single alert', async () => {
      await withIcons('Dragon');
      store.placeSymbol({ x: 100, y: 100 });
      await settle(fixture);
      expect(describedReason(removeButton())).toBe(inUseReason('Dragon'));
      expect(alerts()).toEqual([]);
      toolbar.message.set('Could not import icon "x.gif": only PNG and SVG files can be imported.');
      await settle(fixture);
      expect(alerts().length).toBe(1);
      expect(menuBar().contains(alerts()[0])).toBe(true);
    });
  });

  describe('clicking it', () => {
    it('removes the active unused icon, keeps the others in order and returns to the last built-in kind', async () => {
      await withIcons('Dragon', 'Tree', 'Spare');
      store.selectSymbolKind('castle');
      customRadios()[1].click();
      await settle(fixture);
      removeButton().click();
      await settle(fixture);
      expect(customRadios().map((r) => r.getAttribute('aria-label'))).toEqual(['Dragon', 'Spare']);
      expect(choice.icons().map((a: MapAsset) => a.id)).toEqual(['icon-1', 'icon-3']);
      expect(radios().filter((r) => r.getAttribute('aria-checked') === 'true')).toEqual([]);
      expect(store.activeSymbolKind()).toBe('castle');
      expect(choice.activeIconId()).toBeNull();
      expect(store.statusText()).toBe('Place symbol: Castle · Scale 1');
      expect(store.canUndo()).toBe(false);
      expect(removeButton().disabled).toBe(true);
      await openCategory(/back|categories/i);
      await openCategory('Fortifications');
      expect(radios().filter((r) => r.getAttribute('aria-checked') === 'true').map(
        (r) => r.getAttribute('aria-label'),
      )).toEqual(['Castle']);
    });

    it('removes the Custom heading, the button and every Custom radio with the last icon', async () => {
      await withIcons('Dragon');
      removeButton().click();
      await settle(fixture);
      expect(radios()).toEqual([]);
      expect(categoryNames()).toEqual(builtInCategories);
      expect(panelButtons('Remove icon').length).toBe(0);
      expect(text(properties())).not.toContain('Custom');
      expect(panelButtons('Import icons…').length).toBe(1);
      expect('assets' in store.project).toBe(false);
      expect(choice.activeIconId()).toBeNull();
      await openCategory('Mountains');
      expect(radios().filter((r) => r.getAttribute('aria-checked') === 'true').map(
        (r) => r.getAttribute('aria-label'),
      )).toEqual(['Mountain']);
    });

    it('clears an earlier menu-bar message when the removal succeeds', async () => {
      await withIcons('Dragon', 'Tree');
      toolbar.message.set('Could not import icon "x.gif": only PNG and SVG files can be imported.');
      await settle(fixture);
      expect(alerts().length).toBe(1);
      removeButton().click();
      await settle(fixture);
      expect(alerts()).toEqual([]);
      expect(choice.icons().map((a: MapAsset) => a.name)).toEqual(['Tree']);
    });
  });
});
