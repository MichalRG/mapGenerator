import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import { EditorStore } from '../editor-store';
import { IconImporter, type IconImportReport } from '../icon-import';
import { TEXTURE_MESSAGE_SINK } from '../texture-message';
import { CrestProperties } from './crest-properties';

/** The Crests picker, Import crest…, Size and Opacity of the Properties panel (Crest tool), mounted alone. */
describe('CrestProperties', () => {
  let fixture: ComponentFixture<CrestProperties>;
  let store: EditorStore;
  let root: HTMLElement;
  let report: IconImportReport;
  const messages: (string | null)[] = [];
  const importFiles = vi.fn();
  const PNG = 'data:image/png;base64,' + btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 3));

  beforeEach(async () => {
    messages.length = 0;
    importFiles.mockReset();
    importFiles.mockImplementation(async (_files: unknown, target: 'symbol' | 'crest') => {
      if (report.added.length === 0) return report;
      return { ...report, added: store.addIcons(store.project, report.added.map(({ name, data }) => ({ name, data })), target) };
    });
    report = { added: [], message: null };
    await TestBed.configureTestingModule({
      imports: [CrestProperties],
      providers: [
        EditorStore,
        { provide: IconImporter, useValue: { importFiles } },
        { provide: TEXTURE_MESSAGE_SINK, useValue: { showTextureMessage: (m: string | null) => messages.push(m) } },
      ],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 256, height: 192 }));
    store.selectTool('crest');
    fixture = TestBed.createComponent(CrestProperties);
    root = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    await fixture.whenStable();
  });

  const radios = (): HTMLButtonElement[] => [...root.querySelectorAll<HTMLButtonElement>('[role="radiogroup"][aria-label="Crests"] [role="radio"]')];
  const checked = (): string[] => radios().filter((r) => r.getAttribute('aria-checked') === 'true').map((r) => r.getAttribute('aria-label') ?? '');
  const button = (text: string): HTMLButtonElement => [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;

  async function choose(files: File[]): Promise<void> {
    const input = root.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    input.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();
  }

  it('lists the ten crests with shield icons and names, Lion chosen first', () => {
    expect(radios().map((r) => r.getAttribute('aria-label'))).toEqual(
      ['Lion', 'Eagle', 'Dragon', 'Tower', 'Crown', 'Swords', 'Stag', 'Rose', 'Wolf', 'Anchor']);
    for (const radio of radios()) {
      expect(radio.querySelector('svg path')).not.toBeNull();
      expect(radio.textContent?.trim()).toBe(radio.getAttribute('aria-label'));
    }
    expect(checked()).toEqual(['Lion']);
  });

  it('chooses the clicked crest, moves with the arrow keys and sets the Size and Opacity of the next placement', () => {
    radios()[3].click();
    fixture.detectChanges();
    expect(store.activeCrestKind()).toBe('crest-tower');
    expect(checked()).toEqual(['Tower']);
    radios()[3].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();
    expect(store.activeCrestKind()).toBe('crest-crown');
    const size = root.querySelector<HTMLInputElement>('#crest-scale')!;
    size.value = '2';
    size.dispatchEvent(new Event('input'));
    expect(store.crestScale()).toBe(2);
    const opacity = root.querySelector<HTMLInputElement>('#crest-opacity')!;
    expect(opacity.value).toBe('100');
    opacity.value = '60';
    opacity.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(store.crestOpacity()).toBe(0.6);
    const value = root.querySelector<HTMLInputElement>('input[aria-label="Crest opacity value (%)"]')!;
    expect(value.value).toBe('60');
    value.value = '3';
    value.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(store.crestOpacity()).toBe(0.1);
    expect(value.value).toBe('10');
  });

  it('imports a crest with Import crest…, lists it in the picker and chooses it', async () => {
    expect(button('Import crest…')).toBeDefined();
    report = { added: [{ id: '', name: 'House Mine', data: PNG }], message: null };
    await choose([new File(['x'], 'house-mine.png', { type: 'image/png' })]);
    expect(importFiles).toHaveBeenCalledTimes(1);
    expect(importFiles.mock.calls[0][1]).toBe('crest');
    expect(radios().at(-1)?.getAttribute('aria-label')).toBe('House Mine');
    expect(radios().at(-1)?.querySelector('img')?.getAttribute('src')).toBe(PNG);
    expect(checked()).toEqual(['House Mine']);
    expect(messages).toEqual([null]);
    radios()[0].click();
    fixture.detectChanges();
    expect(checked()).toEqual(['Lion']);
  });

  it('shows the existing import error for an invalid image and adds nothing', async () => {
    report = { added: [], message: 'Could not import icon "bad.png": the image could not be decoded.' };
    await choose([new File(['x'], 'bad.png', { type: 'image/png' })]);
    expect(messages).toEqual(['Could not import icon "bad.png": the image could not be decoded.']);
    expect(radios().length).toBe(10);
    expect(store.activeCrestIconId()).toBeNull();
  });
});
