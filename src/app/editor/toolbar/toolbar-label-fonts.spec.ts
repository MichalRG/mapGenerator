import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LABEL_FONT_CATALOG } from '../../map/labels';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import { EditorStore } from '../editor-store';
import { Toolbar } from './toolbar';

const CHOICES = [
  ['serif', 'Serif'],
  ['sans', 'Sans-serif'],
  ['uncial-antiqua', 'Uncial Antiqua'],
  ['medieval-sharp', 'MedievalSharp'],
  ['im-fell-dw-pica', 'IM FELL DW Pica'],
  ['cinzel-decorative', 'Cinzel Decorative'],
  ['pirata-one', 'Pirata One'],
  ['almendra', 'Almendra'],
] as const;

describe('N1 labelled Font control and Open', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let root: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [EditorStore],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 256, height: 192 }));
    fixture = TestBed.createComponent(Toolbar);
    root = fixture.nativeElement as HTMLElement;
    document.body.appendChild(root);
    store.selectTool('add-label');
    await settle();
  });

  afterEach(() => {
    fixture?.destroy();
    root?.remove();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  function select(): HTMLSelectElement {
    const control = root.querySelector<HTMLSelectElement>('select#label-font');
    expect(control, 'label Font native select is rendered').not.toBeNull();
    return control!;
  }

  async function choose(id: string): Promise<void> {
    const control = select();
    expect(
      Array.from(control.options).some((o) => o.value === id),
      id,
    ).toBe(true);
    control.value = id;
    control.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
  }

  it('N1 offers readable native fantasy choices with per-family previews after unchanged defaults', () => {
    const control = select();
    expect(
      root.querySelector('label[for="label-font"]')?.textContent?.trim(),
    ).toBe('Font');
    expect(control.disabled).toBe(false);
    expect(control.tabIndex).toBeGreaterThanOrEqual(0);
    expect(control.value).toBe('serif');
    expect(
      Array.from(control.options).map((o) => [o.value, o.textContent?.trim()]),
    ).toEqual(CHOICES.map((c) => [...c]));
    for (const option of Array.from(control.options)) {
      const entry = LABEL_FONT_CATALOG.find((e) => e.id === option.value)!;
      const expected = document.createElement('option');
      expected.style.fontFamily = entry.family;
      expect(option.style.fontFamily, option.textContent ?? '').toBe(
        expected.style.fontFamily,
      );
    }
  });

  it('N1 applies the chosen font to placement and edits with reversible font-only history', async () => {
    store.setLabelText('The Silver Coast');
    store.setLabelBold(true);
    store.setLabelItalic(true);
    store.setLabelSize(40);
    store.setLabelLetterSpacing(3);
    await choose('almendra');
    store.placeLabel({ x: 120, y: 90 });
    expect(store.project.labels[0].font).toBe('almendra');
    const original = { ...store.project.labels[0] };
    store.selectTool('select-label');
    store.selectLabelAt({ x: 120, y: 90 });
    store.endLabelDrag();
    await settle();
    await choose('pirata-one');
    expect(store.project.labels[0]).toEqual({
      ...original,
      font: 'pirata-one',
    });
    store.undo();
    expect(store.project.labels[0]).toEqual(original);
    store.redo();
    expect(store.project.labels[0]).toEqual({
      ...original,
      font: 'pirata-one',
    });
    expect(select().disabled).toBe(false);
  });

  it('N1 rejects untrusted font values on Open without replacing the active project', async () => {
    store.setMapTitle('Unsaved active map');
    const active = store.project;
    const before = serializeProject(active);
    const revision = store.documentRevision();
    for (const font of [
      'unknown',
      'Almendra-Regular.ttf',
      'https://example.invalid/font.ttf',
      '__proto__',
      'constructor',
      'toString',
      null,
      2,
      {},
      ['serif'],
    ]) {
      const incoming = JSON.parse(
        serializeProject(createMapProject({ width: 64, height: 48 })),
      );
      incoming.labels = [
        {
          text: 'Bay',
          x: 20,
          y: 20,
          size: 20,
          font,
          bold: false,
          italic: false,
          color: 'ink',
          halo: true,
          letterSpacing: 0,
        },
      ];
      const text = JSON.stringify(incoming);
      const file = new Blob([text], { type: 'application/json' });
      Object.defineProperty(file, 'text', { value: async () => text });
      await fixture.componentInstance.openFile(file);
      await settle();
      const alert = root.querySelector('[role="alert"]');
      expect(alert, 'Open reports the invalid label font').not.toBeNull();
      expect(alert!.textContent).toContain('labels[0].font');
      expect(store.project).toBe(active);
      expect(serializeProject(active)).toBe(before);
      expect(store.documentRevision()).toBe(revision);
    }
  });
});
