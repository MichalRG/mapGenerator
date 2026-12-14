import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import { parseProjectFile, serializeProject } from '../../map/project-file';
import { MAP_THEMES, MAP_THEME_CATALOG, projectTheme, setProjectTheme, type MapTheme } from '../../map/themes';
import { EditorStore, type ThemeChoice } from '../editor-store';
import { FileDownload } from '../file-download';
import { PngEncoder } from '../png-export';
import type { ToolId } from '../tools';
import { Toolbar } from './toolbar';
import { revealSymbolCategory } from './symbol-picker-test-helpers';

/**
 * The Theme control in the menu bar: a labelled native select with the three themes. The Toolbar is
 * mounted alone with the real store, so no assertion relies on an app-toolbar ancestor. The select's
 * value is read after detectChanges.
 */

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

describe('Toolbar Theme control', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let choice: ThemeChoice;
  let root: HTMLElement;
  const pngBlob = new Blob(['png'], { type: 'image/png' });

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [
        EditorStore,
        { provide: FileDownload, useValue: { download: vi.fn() } },
        { provide: PngEncoder, useValue: { encode: vi.fn(() => Promise.resolve(pngBlob)) } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    store = TestBed.inject(EditorStore);
    choice = store as unknown as ThemeChoice;
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const select = (): HTMLSelectElement => {
    const found = root.querySelector<HTMLSelectElement>('nav.menu-bar select#map-theme');
    expect(found, 'select#map-theme in nav.menu-bar').not.toBeNull();
    return found as HTMLSelectElement;
  };

  /** Chooses an option the way a user does: set the value and fire change. */
  async function choose(value: string): Promise<void> {
    const el = select();
    el.value = value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(fixture);
  }

  function parsedProject(theme: MapTheme) {
    const source = createMapProject({ width: 64, height: 48 });
    setProjectTheme(source, theme);
    const result = parseProjectFile(serializeProject(source));
    if (!result.ok) throw new Error(result.error);
    return result.project;
  }

  const alerts = (): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>('nav.menu-bar [role="alert"]'));

  describe('markup', () => {
    it('labels the select Theme with a native label', () => {
      const label = root.querySelector<HTMLLabelElement>('nav.menu-bar label[for="map-theme"]');
      expect(label?.textContent?.trim()).toBe('Theme');
    });

    it('offers coloured, parchment and monochrome in that order with their display texts', () => {
      const options = Array.from(select().options);
      expect(options.map((o) => o.value)).toEqual([...MAP_THEMES]);
      expect(options.map((o) => o.textContent?.trim())).toEqual(MAP_THEME_CATALOG.map((e) => e.label));
      expect(options.map((o) => o.textContent?.trim())).toEqual(['Coloured', 'Parchment', 'Parchment (tinted)', 'Monochrome']);
    });

    it('is a plain select, not a button, link or ARIA menu control, and sits outside .menu-actions', () => {
      const el = select();
      expect(el.tagName).toBe('SELECT');
      expect(el.closest('.menu-actions')).toBeNull();
      expect(el.closest('button, a, [role="button"], [role="menu"], [role="menuitem"], [role="tab"]')).toBeNull();
      expect(root.querySelector('nav.menu-bar [role="menu"], nav.menu-bar [role="menuitem"]')).toBeNull();
    });

    it('carries no aria-label or test id that mentions layers or visibility', () => {
      const label = root.querySelector('nav.menu-bar label[for="map-theme"]') as HTMLElement;
      for (const el of [select(), label, ...Array.from(select().options)]) {
        for (const attr of ['aria-label', 'data-testid']) {
          expect(el.getAttribute(attr) ?? '', `${el.tagName} ${attr}`).not.toMatch(/layer|visib/i);
        }
      }
    });
  });

  describe('behaviour', () => {
    it('starts on Coloured', () => {
      expect(select().value).toBe('coloured');
    });

    it('sets the theme of the store and project when an option is chosen', async () => {
      await choose('parchment');
      expect(choice.theme()).toBe('parchment');
      expect(projectTheme(store.project)).toBe('parchment');
      await choose('monochrome');
      expect(choice.theme()).toBe('monochrome');
      await choose('coloured');
      expect(choice.theme()).toBe('coloured');
      expect(Object.keys(store.project.settings)).toEqual(['name']);
    });

    it('keeps the choice on screen after the change', async () => {
      await choose('monochrome');
      expect(select().value).toBe('monochrome');
    });

    it('shows no alert and adds no Properties button or checkbox after a change', async () => {
      await choose('parchment');
      expect(alerts().length).toBe(0);
      expect(Array.from(root.querySelectorAll('aside.properties button')).filter((b) => !b.matches('fieldset.coast button.coast-color-reset')).length).toBe(0);
      for (const box of Array.from(root.querySelectorAll<HTMLInputElement>('aside.properties input[type="checkbox"]')))
        expect(box.matches('fieldset.coast #map-soft-coast') ||
          (box.getAttribute('aria-label') ?? box.labels?.[0]?.textContent?.trim()) === 'Randomise texture', `unexpected checkbox #${box.id}`).toBe(true);
    });

    it('follows a theme set through the store', async () => {
      choice.setTheme('parchment');
      await settle(fixture);
      expect(select().value).toBe('parchment');
    });

    it('shows Coloured again after New', async () => {
      await choose('monochrome');
      store.newProject();
      await settle(fixture);
      expect(select().value).toBe('coloured');
    });

    it('shows the theme of an opened Parchment or Monochrome project', async () => {
      for (const theme of ['parchment', 'monochrome'] as const) {
        store.loadProject(parsedProject(theme));
        await settle(fixture);
        expect(select().value, theme).toBe(theme);
      }
    });

    it('shows Coloured for an opened project saved without a theme', async () => {
      await choose('parchment');
      store.loadProject(parsedProject('coloured'));
      await settle(fixture);
      expect(select().value).toBe('coloured');
    });

    it('leaves the Symbol palette thumbnails in their Coloured art in every theme', async () => {
      store.selectTool('place-symbol' as unknown as ToolId);
      await settle(fixture);
      revealSymbolCategory(fixture, 'Mountains');
      const category = Array.from(root.querySelectorAll<HTMLButtonElement>('aside.properties button'))
        .find((button) => (button.getAttribute('aria-label') ?? button.textContent?.trim()) === 'Mountains');
      expect(category, 'Mountains category').toBeDefined();
      category!.click();
      await settle(fixture);
      const thumbnails = (): string[] =>
        Array.from(root.querySelectorAll('aside.properties svg path')).map(
          (p) => `${p.getAttribute('d')}|${p.getAttribute('fill')}|${p.getAttribute('stroke')}`,
        );
      const before = thumbnails();
      expect(before.length).toBeGreaterThan(0);
      for (const theme of ['parchment', 'monochrome'] as const) {
        await choose(theme);
        expect(thumbnails(), theme).toEqual(before);
      }
    });
  });
});
