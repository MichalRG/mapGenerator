import { ComponentFixture, TestBed } from '@angular/core/testing';
import { projectBorderFrame, projectCompassRose, setProjectBorderFrame, setProjectCompassRose } from '../../map/map-decorations';
import { createMapProject } from '../../map/map-project';
import { parseProjectFile, serializeProject } from '../../map/project-file';
import { EditorStore, type MapDecorationsChoice } from '../editor-store';
import { FileDownload } from '../file-download';
import { PngEncoder } from '../png-export';
import { Toolbar } from './toolbar';

/**
 * The Border frame and Compass rose controls in the menu bar: two labelled native checkboxes after the
 * Theme select. The Toolbar is mounted alone with the real store, so no assertion relies on an
 * app-toolbar ancestor. A checkbox is changed the way a user does it, by clicking it.
 */

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

const flush = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** A Blob whose text() and size are forced on the instance, so no jsdom Blob behaviour is relied on. */
function textFile(content: string): Blob {
  const file = new Blob(['placeholder']);
  Object.defineProperty(file, 'text', { value: () => Promise.resolve(content), configurable: true });
  Object.defineProperty(file, 'size', { value: content.length, configurable: true });
  return file;
}

function fileText(frame: boolean, compass: boolean): string {
  const project = createMapProject({ width: 256, height: 192 });
  setProjectBorderFrame(project, frame);
  setProjectCompassRose(project, compass);
  return serializeProject(project);
}

describe('Toolbar map decoration checkboxes', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let choice: MapDecorationsChoice;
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
    choice = store as unknown as MapDecorationsChoice;
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const box = (id: string): HTMLInputElement => {
    const found = root.querySelector<HTMLInputElement>(`nav.menu-bar input[type="checkbox"]#${id}`);
    expect(found, `input[type=checkbox]#${id} in nav.menu-bar`).not.toBeNull();
    return found as HTMLInputElement;
  };
  const frameBox = (): HTMLInputElement => box('map-frame');
  const designButton = (): HTMLButtonElement => root.querySelector('.frame-options > button')!;
  const design = (name: string): HTMLButtonElement =>
    [...root.querySelectorAll<HTMLButtonElement>('.frame-designs button')]
      .find((button) => button.textContent?.trim() === name)!;
  const compassBox = (): HTMLInputElement => box('map-compass');
  const labelFor = (id: string): HTMLLabelElement | null => root.querySelector<HTMLLabelElement>(`nav.menu-bar label[for="${id}"]`);
  const themeSelect = (): HTMLSelectElement => root.querySelector('nav.menu-bar select#map-theme') as HTMLSelectElement;
  const alerts = (): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>('nav.menu-bar [role="alert"]'));

  /** Clicks the way a user does: the box toggles and fires input and change. */
  async function click(target: HTMLInputElement): Promise<void> {
    target.click();
    await settle(fixture);
  }

  it('saves a frame style and remembers it while the frame is hidden', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    expect(designButton().disabled).toBe(true);
    await click(frameBox());
    expect(designButton().disabled).toBe(false);
    designButton().click();
    await settle(fixture);
    expect(root.querySelectorAll('.frame-designs canvas')).toHaveLength(7);
    design('Floral scrollwork').click();
    await settle(fixture);
    expect(design('Floral scrollwork').getAttribute('aria-pressed')).toBe('true');
    expect(root.querySelector('#frame-colour-inner')).toBeNull();
    await click(frameBox());
    expect(designButton().disabled).toBe(true);
    expect(root.querySelector('#frame-design-panel')).toBeNull();
    const parsed = parseProjectFile(serializeProject(store.project));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.project.settings.borderFrameStyle).toBe('floral');
    await click(frameBox());
    designButton().click();
    await settle(fixture);
    expect(design('Floral scrollwork').getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps saved frames and colours until a new design is picked', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const project = createMapProject({ width: 256, height: 192 });
    setProjectBorderFrame(project, true);
    project.settings.borderFrameStyle = 'nautical';
    project.settings.borderFrameOptions = { ornament: 'botanical', outer: '#495136', inner: '#796640' };
    store.loadProject(project);
    await settle(fixture);
    designButton().click();
    await settle(fixture);
    expect(design('Saved design').getAttribute('aria-pressed')).toBe('true');
    expect(store.project.settings.borderFrameOptions).toEqual({ ornament: 'botanical', outer: '#495136', inner: '#796640' });
    design('Floral scrollwork').click();
    await settle(fixture);
    expect(store.project.settings.borderFrameOptions).toEqual({ outer: '#495136', inner: '#796640' });
    const leaves = root.querySelector<HTMLInputElement>('#frame-colour-ornamentColor')!;
    expect(leaves.value).toBe('#495136');
    leaves.value = '#37332a';
    leaves.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(fixture);
    expect(store.project.settings.borderFrameOptions?.ornamentColor).toBe('#37332a');
    root.querySelector<HTMLButtonElement>('[aria-label="Reset leaves and scrolls"]')!.click();
    await settle(fixture);
    expect(leaves.value).toBe('#495136');
    expect(store.project.settings.borderFrameOptions).toEqual({ outer: '#495136', inner: '#796640' });
  });

  it('edits and restores the outline independently of the decoration', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    await click(frameBox());
    designButton().click();
    await settle(fixture);
    const shape = (label: string) => [...root.querySelectorAll<HTMLButtonElement>('.frame-shapes button')]
      .find(button => button.textContent?.trim() === label)!;
    expect(root.querySelector('#frame-corner-depth')).toBeNull();
    shape('Scalloped').click();
    await settle(fixture);
    const depth = root.querySelector<HTMLInputElement>('#frame-corner-depth')!;
    depth.value = '8';
    depth.dispatchEvent(new Event('change', { bubbles: true }));
    design('Diamond inlay').click();
    await settle(fixture);
    const restored = parseProjectFile(serializeProject(store.project));
    if (!restored.ok) throw new Error('shape could not be restored');
    expect(restored.project.settings).toMatchObject({
      borderFrameStyle: 'inlaid',
      borderFrameOptions: { shape: 'scalloped', cornerDepth: 8 },
    });
    store.loadProject(restored.project);
    await settle(fixture);
    expect(shape('Scalloped').getAttribute('aria-pressed')).toBe('true');
    expect(depth.value).toBe('8');
    shape('Square').click();
    await settle(fixture);
    expect(root.querySelector('#frame-corner-depth')).toBeNull();
    expect(store.borderFrameOptions().shape).toBeUndefined();
  });

  it('keeps the compass controls in place when visibility changes', async () => {
    const select = root.querySelector<HTMLSelectElement>('[aria-label="Compass rose style"]')!;
    const move = root.querySelector<HTMLButtonElement>('.compass-move')!;
    expect(select.disabled).toBe(true);
    expect(move.disabled).toBe(true);
    await click(compassBox());
    expect(select.disabled).toBe(false);
    expect(move.disabled).toBe(false);
    await click(compassBox());
    expect(root.querySelector('[aria-label="Compass rose style"]')).toBe(select);
    expect(root.querySelector('.compass-move')).toBe(move);
    expect(select.disabled).toBe(true);
    expect(move.disabled).toBe(true);
  });

  it('chooses a compass design and saves the position moved with the keyboard', async () => {
    await click(compassBox());
    const select = root.querySelector<HTMLSelectElement>('[aria-label="Compass rose style"]')!;
    expect([...select.options].map((option) => option.value)).toEqual(['classic', 'nautical', 'star', 'north-arrow']);
    select.value = 'nautical';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    const move = root.querySelector<HTMLButtonElement>('.compass-move')!;
    move.click();
    move.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    const position = store.project.settings.compassPosition;
    expect(position).toBeDefined();
    const parsed = parseProjectFile(serializeProject(store.project));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.project.settings.compassStyle).toBe('nautical');
    expect(parsed.project.settings.compassPosition).toEqual(position);
  });

  describe('markup', () => {
    it('labels the checkboxes Border frame and Compass rose with native labels', () => {
      expect(labelFor('map-frame')?.textContent?.trim()).toBe('Border frame');
      expect(labelFor('map-compass')?.textContent?.trim()).toBe('Compass rose');
    });

    it('places both checkboxes after the Theme select, the frame first', () => {
      const after = (a: Element, b: Element): boolean => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
      expect(after(themeSelect(), frameBox())).toBe(true);
      expect(after(themeSelect(), compassBox())).toBe(true);
      expect(after(frameBox(), compassBox())).toBe(true);
      expect(after(themeSelect(), labelFor('map-frame') as HTMLElement)).toBe(true);
      expect(after(themeSelect(), labelFor('map-compass') as HTMLElement)).toBe(true);
    });

    it('uses plain native checkboxes that are not buttons or ARIA menu controls', () => {
      for (const el of [frameBox(), compassBox()]) {
        expect(el.tagName).toBe('INPUT');
        expect(el.type).toBe('checkbox');
        expect(el.closest('button, a, [role="button"], [role="menu"], [role="menuitem"], [role="tab"]')).toBeNull();
      }
    });

    it('carries no aria-label or test id that mentions layers or visibility on the controls, labels or wrappers', () => {
      const bar = root.querySelector('nav.menu-bar') as HTMLElement;
      const elements = new Set<Element>([frameBox(), compassBox(), labelFor('map-frame') as Element, labelFor('map-compass') as Element]);
      for (const el of [frameBox(), compassBox()]) {
        for (let parent = el.parentElement; parent && parent !== bar; parent = parent.parentElement) elements.add(parent);
      }
      for (const el of elements) {
        for (const attr of ['aria-label', 'data-testid']) {
          expect(el.getAttribute(attr) ?? '', `${el.tagName} ${attr}`).not.toMatch(/layer|visib/i);
        }
      }
    });
  });

  describe('behaviour', () => {
    it('starts with both unchecked', () => {
      expect(frameBox().checked).toBe(false);
      expect(compassBox().checked).toBe(false);
    });

    it('turns the frame on and off in the store and the project when it is clicked', async () => {
      await click(frameBox());
      expect(choice.borderFrame()).toBe(true);
      expect(projectBorderFrame(store.project)).toBe(true);
      expect(choice.compassRose()).toBe(false);
      expect(frameBox().checked).toBe(true);
      await click(frameBox());
      expect(choice.borderFrame()).toBe(false);
      expect(Object.keys(store.project.settings)).toEqual(['name']);
      expect(frameBox().checked).toBe(false);
    });

    it('turns the compass on and off in the store and the project when it is clicked', async () => {
      await click(compassBox());
      expect(choice.compassRose()).toBe(true);
      expect(projectCompassRose(store.project)).toBe(true);
      expect(choice.borderFrame()).toBe(false);
      expect(compassBox().checked).toBe(true);
      await click(compassBox());
      expect(choice.compassRose()).toBe(false);
      expect(Object.keys(store.project.settings)).toEqual(['name']);
    });

    it('calls the matching setter with the checked value', async () => {
      const frame = vi.spyOn(choice, 'setBorderFrame');
      const compass = vi.spyOn(choice, 'setCompassRose');
      await click(frameBox());
      expect(frame).toHaveBeenCalledTimes(1);
      expect(frame).toHaveBeenCalledWith(true);
      expect(compass).not.toHaveBeenCalled();
      await click(compassBox());
      expect(compass).toHaveBeenCalledTimes(1);
      expect(compass).toHaveBeenCalledWith(true);
      await click(frameBox());
      expect(frame).toHaveBeenLastCalledWith(false);
    });

    it('puts a checkbox back on the store value when the store rejects the change', async () => {
      vi.spyOn(choice, 'setBorderFrame').mockReturnValue(false);
      vi.spyOn(choice, 'setCompassRose').mockReturnValue(false);
      await click(frameBox());
      await click(compassBox());
      expect(frameBox().checked).toBe(false);
      expect(compassBox().checked).toBe(false);
      expect(choice.borderFrame()).toBe(false);
      expect(choice.compassRose()).toBe(false);
    });

    it('puts a checked box back on the store value when the store rejects unchecking it', async () => {
      await click(frameBox());
      expect(frameBox().checked).toBe(true);
      vi.spyOn(choice, 'setBorderFrame').mockReturnValue(false);
      await click(frameBox());
      expect(frameBox().checked).toBe(true);
      expect(choice.borderFrame()).toBe(true);
    });

    it('shows no alert and adds no undo step after a change', async () => {
      await click(frameBox());
      await click(compassBox());
      expect(alerts().length).toBe(0);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
    });
  });

  describe('following the store', () => {
    it('follows a change made through the store', async () => {
      choice.setBorderFrame(true);
      await settle(fixture);
      expect(frameBox().checked).toBe(true);
      expect(compassBox().checked).toBe(false);
      choice.setCompassRose(true);
      choice.setBorderFrame(false);
      await settle(fixture);
      expect(frameBox().checked).toBe(false);
      expect(compassBox().checked).toBe(true);
    });

    it('unchecks both after New', async () => {
      choice.setBorderFrame(true);
      choice.setCompassRose(true);
      await settle(fixture);
      expect(frameBox().checked).toBe(true);
      store.newProject();
      await settle(fixture);
      expect(frameBox().checked).toBe(false);
      expect(compassBox().checked).toBe(false);
    });

    it('checks the boxes of a project that is loaded, and unchecks them again for an older one', async () => {
      const project = createMapProject({ width: 256, height: 192 });
      setProjectBorderFrame(project, true);
      setProjectCompassRose(project, true);
      store.loadProject(project);
      await settle(fixture);
      expect(frameBox().checked).toBe(true);
      expect(compassBox().checked).toBe(true);
      store.loadProject(createMapProject({ width: 256, height: 192 }));
      await settle(fixture);
      expect(frameBox().checked).toBe(false);
      expect(compassBox().checked).toBe(false);
    });
  });

  describe('opening a file', () => {
    async function openFile(content: string): Promise<void> {
      const input = root.querySelector('input[type="file"]') as HTMLInputElement;
      Object.defineProperty(input, 'files', { value: [textFile(content)], configurable: true });
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await flush();
      await settle(fixture);
    }

    it('checks the boxes for the decorations of the opened file', async () => {
      await openFile(fileText(true, true));
      expect(alerts().length).toBe(0);
      expect(frameBox().checked).toBe(true);
      expect(compassBox().checked).toBe(true);
      expect(projectBorderFrame(store.project)).toBe(true);
      expect(projectCompassRose(store.project)).toBe(true);
    });

    it('checks only the one decoration that the opened file has', async () => {
      await openFile(fileText(false, true));
      expect(frameBox().checked).toBe(false);
      expect(compassBox().checked).toBe(true);
    });

    it('keeps the boxes and the settings when the opened file is invalid', async () => {
      choice.setBorderFrame(true);
      choice.setCompassRose(true);
      await settle(fixture);
      const before = store.project;
      await openFile('nonsense');
      expect(alerts().length).toBe(1);
      expect(store.project).toBe(before);
      expect(frameBox().checked).toBe(true);
      expect(compassBox().checked).toBe(true);
      expect(choice.borderFrame()).toBe(true);
      expect(choice.compassRose()).toBe(true);
    });

    it('rejects a file with a non-boolean decoration and keeps the current boxes', async () => {
      choice.setCompassRose(true);
      await settle(fixture);
      const file = JSON.parse(fileText(false, false)) as { settings: Record<string, unknown> };
      file.settings['borderFrame'] = 'yes';
      await openFile(JSON.stringify(file));
      expect(alerts().length).toBe(1);
      expect(alerts()[0].textContent).toContain('settings.borderFrame must be a boolean');
      expect(frameBox().checked).toBe(false);
      expect(compassBox().checked).toBe(true);
    });
  });
});
