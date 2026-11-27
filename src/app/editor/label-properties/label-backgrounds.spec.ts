import { ComponentFixture, TestBed } from '@angular/core/testing';
import { buildDetailProject } from '../../map/detail-project';
import { labelCurve, type PlacedLabel } from '../../map/labels';
import { createMapProject } from '../../map/map-project';
import { parseProjectFile, serializeProject } from '../../map/project-file';
import { EditorStore } from '../editor-store';
import { LabelProperties } from './label-properties';

type BackgroundLabel = PlacedLabel & { background?: string };
const effective = (entry: BackgroundLabel): string =>
  entry.background ?? (entry.halo ? 'halo' : 'none');

function label(extra: Partial<BackgroundLabel> = {}): BackgroundLabel {
  return {
    text: 'Bay',
    x: 100,
    y: 100,
    size: 24,
    font: 'serif',
    bold: false,
    italic: false,
    color: 'ink',
    halo: true,
    letterSpacing: 0,
    ...extra,
  };
}

describe('K1 mounted Background editing', () => {
  let fixture: ComponentFixture<LabelProperties>;
  let store: EditorStore;
  let root: HTMLElement;

  beforeEach(async () => {
    const context: Partial<CanvasRenderingContext2D> = {
      font: '32px serif',
      textBaseline: 'middle',
      letterSpacing: '0px',
      measureText: (value: string) => {
        const size = Number(/([\d.]+)px/.exec(context.font ?? '')?.[1] ?? 32);
        const width =
          value.length * (size / 2 + parseFloat(context.letterSpacing ?? '0'));
        const offset = context.textBaseline === 'alphabetic' ? 6 : 0;
        return {
          width,
          actualBoundingBoxLeft: width / 2 + 3,
          actualBoundingBoxRight: width / 2 + 1,
          actualBoundingBoxAscent: size * 0.65 + offset,
          actualBoundingBoxDescent: size * 0.25 - offset,
          alphabeticBaseline: offset ? 0 : -6,
        } as TextMetrics;
      },
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () => context as CanvasRenderingContext2D,
    );
    await TestBed.configureTestingModule({
      imports: [LabelProperties],
      providers: [EditorStore],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 512, height: 512 }));
    fixture = TestBed.createComponent(LabelProperties);
    root = fixture.nativeElement;
    document.body.appendChild(root);
    store.selectTool('add-label');
    await settle();
  });

  afterEach(() => {
    fixture.destroy();
    root.remove();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  function background(): HTMLSelectElement {
    const control = root.querySelector<HTMLSelectElement>('#label-background');
    expect(control, 'Background is a labelled native select').not.toBeNull();
    return control!;
  }
  async function choose(value: string): Promise<void> {
    const control = background();
    expect(
      Array.from(control.options).some((option) => option.value === value),
    ).toBe(true);
    control.value = value;
    control.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
  }
  async function curve(value: number): Promise<void> {
    const control = root.querySelector<HTMLInputElement>('#label-curve');
    expect(control).not.toBeNull();
    control!.value = String(value);
    control!.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
  }
  async function select(index = 0): Promise<void> {
    const entry = store.project.labels[index];
    store.selectTool('select-label');
    store.selectLabelAt({ x: entry.x, y: entry.y });
    store.endLabelDrag();
    expect(store.selectedLabelIndex()).toBe(index);
    await settle();
  }

  it('K1 Background offers ordered keyboard choices and selection only reads the effective style', async () => {
    const control = background();
    expect(
      root.querySelector('label[for="label-background"]')?.textContent?.trim(),
    ).toBe('Background');
    expect(control.disabled).toBe(false);
    expect(control.tabIndex).toBeGreaterThanOrEqual(0);
    expect(
      Array.from(control.options).map((option) => [
        option.value,
        option.textContent?.trim(),
      ]),
    ).toEqual([
      ['none', 'None'],
      ['halo', 'Halo'],
      ['ribbon', 'Ribbon'],
      ['scroll', 'Scroll'],
      ['plaque', 'Plaque'],
    ]);
    expect(control.value).toBe('halo');
    await choose('scroll');
    store.placeLabel({ x: 100, y: 100 });
    expect(effective(store.project.labels[0])).toBe('scroll');
    store.project.labels.push(label({ x: 350, halo: false }));
    const before = store.project.labels.map((entry) => ({ ...entry }));
    const revision = store.documentRevision();
    await select(1);
    expect(background().value).toBe('none');
    await select(0);
    expect(background().value).toBe('scroll');
    expect(store.project.labels).toEqual(before);
    expect(store.documentRevision()).toBe(revision);
    store.undo();
    expect(store.project.labels.map((entry) => entry.x)).toEqual([350]);
    expect(store.canUndo()).toBe(false);
  });

  it('K1 curved controls disable every banner with an accessible reason and reject forced changes', async () => {
    for (const value of [45, -45, 0.1, -0.1]) {
      store.loadProject(createMapProject({ width: 512, height: 512 }));
      store.project.labels.push(label({ curve: value }));
      await select();
      const control = background();
      expect(control.value).toBe('halo');
      expect(
        Array.from(control.options).map((option) => [
          option.value,
          option.disabled,
        ]),
      ).toEqual([
        ['none', false],
        ['halo', false],
        ['ribbon', true],
        ['scroll', true],
        ['plaque', true],
      ]);
      const ids = (control.getAttribute('aria-describedby') ?? '')
        .split(/\s+/)
        .filter(Boolean);
      expect(ids.length).toBeGreaterThan(0);
      const reason = ids
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ');
      expect(reason).toMatch(/straight/i);
      expect(reason).toMatch(/banner/i);
      const before = { ...store.project.labels[0] };
      for (const style of ['ribbon', 'scroll', 'plaque']) {
        await choose(style);
        expect(background().value).toBe('halo');
        expect(store.project.labels[0]).toEqual(before);
        expect(store.canUndo()).toBe(false);
      }
    }
  });

  it('CL3 straightening an opened fractional curve enables banners without reselecting the label', async () => {
    for (const storedCurve of [0.1, -0.1]) {
      const project = createMapProject({ width: 512, height: 512 });
      project.labels.push(label({ curve: storedCurve }));
      const opened = parseProjectFile(serializeProject(project));
      expect(opened.ok).toBe(true);
      if (!opened.ok) throw new Error(opened.error);
      expect(labelCurve(opened.project.labels[0])).toBe(storedCurve);
      store.loadProject(opened.project);
      await select();
      expect(root.querySelector<HTMLInputElement>('#label-curve')!.value).toBe(
        '0',
      );
      const banners = () =>
        Array.from(background().options).filter((option) =>
          ['ribbon', 'scroll', 'plaque'].includes(option.value),
        );
      expect(
        banners().map((option) => [option.value, option.disabled]),
      ).toEqual([
        ['ribbon', true],
        ['scroll', true],
        ['plaque', true],
      ]);
      const before = { ...store.project.labels[0] };
      await curve(0);
      expect(store.selectedLabelIndex()).toBe(0);
      expect({ ...store.project.labels[0], curve: 0 }).toEqual({
        ...before,
        curve: 0,
      });
      expect(labelCurve(store.project.labels[0])).toBe(0);
      expect(
        banners().map((option) => [option.value, option.disabled]),
      ).toEqual([
        ['ribbon', false],
        ['scroll', false],
        ['plaque', false],
      ]);
    }
  });

  it('K1 curving a selected banner falls back atomically and Undo Redo synchronize both controls', async () => {
    for (const halo of [false, true]) {
      for (const bend of [-60, 60]) {
        store.loadProject(createMapProject({ width: 512, height: 512 }));
        store.project.labels.push(label({ background: 'ribbon', halo }));
        await select();
        await curve(bend);
        expect(effective(store.project.labels[0])).toBe(halo ? 'halo' : 'none');
        expect(store.project.labels[0]).not.toHaveProperty('background');
        expect(labelCurve(store.project.labels[0])).toBe(bend);
        store.undo();
        await settle();
        expect(effective(store.project.labels[0])).toBe('ribbon');
        expect(labelCurve(store.project.labels[0])).toBe(0);
        expect(background().value).toBe('ribbon');
        expect(
          root.querySelector<HTMLInputElement>('#label-curve')!.value,
        ).toBe('0');
        expect(store.canUndo()).toBe(false);
        store.redo();
        await settle();
        expect(background().value).toBe(halo ? 'halo' : 'none');
        expect(
          root.querySelector<HTMLInputElement>('#label-curve')!.value,
        ).toBe(String(bend));
        expect(labelCurve(store.project.labels[0])).toBe(bend);
        await select();
        await curve(0);
        expect(effective(store.project.labels[0])).toBe(halo ? 'halo' : 'none');
      }
    }
  });

  it('K1 curving a placement banner clears it permanently without editing existing labels', async () => {
    for (const halo of [false, true]) {
      for (const bend of [-40, 40]) {
        store.loadProject(createMapProject({ width: 512, height: 512 }));
        store.project.labels.push(label({ background: 'plaque' }));
        const original = { ...store.project.labels[0] };
        store.selectTool('add-label');
        store.setLabelCurve(0);
        store.setLabelHalo(halo);
        await settle();
        await choose('scroll');
        await curve(bend);
        expect(background().value).toBe(halo ? 'halo' : 'none');
        store.placeLabel({ x: 250, y: 200 });
        expect(effective(store.project.labels[1])).toBe(halo ? 'halo' : 'none');
        expect(labelCurve(store.project.labels[1])).toBe(bend);
        await curve(0);
        expect(background().value).toBe(halo ? 'halo' : 'none');
        expect(
          Array.from(background().options).every((option) => !option.disabled),
        ).toBe(true);
        store.placeLabel({ x: 350, y: 300 });
        expect(effective(store.project.labels[2])).toBe(halo ? 'halo' : 'none');
        expect(store.project.labels[0]).toEqual(original);
      }
    }
  });

  it('K1 Background edits are single no-op-aware history entries and None Halo clear the override', async () => {
    store.project.labels.push(label({ background: 'none', halo: true }));
    await select();
    await choose('none');
    expect(store.canUndo()).toBe(false);
    expect(store.project.labels[0]).toHaveProperty('background', 'none');
    await choose('plaque');
    expect(store.project.labels[0]).toMatchObject({
      background: 'plaque',
      halo: true,
    });
    await choose('plaque');
    store.undo();
    await settle();
    expect(background().value).toBe('none');
    expect(effective(store.project.labels[0])).toBe('none');
    expect(store.canUndo()).toBe(false);
    store.redo();
    await settle();
    expect(background().value).toBe('plaque');
    expect(effective(store.project.labels[0])).toBe('plaque');
    await select();
    await choose('none');
    expect(store.project.labels[0].halo).toBe(false);
    expect(store.project.labels[0]).not.toHaveProperty('background');
    await choose('scroll');
    expect(store.project.labels[0].halo).toBe(false);
    await choose('halo');
    expect(store.project.labels[0].halo).toBe(true);
    expect(store.project.labels[0]).not.toHaveProperty('background');
  });

  it('K1 label edits add erase replay and detail creation preserve the banner', async () => {
    await choose('ribbon');
    store.placeLabel({ x: 100, y: 100 });
    store.undo();
    expect(store.project.labels).toEqual([]);
    store.redo();
    expect(effective(store.project.labels[0])).toBe('ribbon');
    await select();
    store.setLabelText('Silver Bay');
    store.setLabelBold(true);
    store.setLabelLetterSpacing(3);
    expect(effective(store.project.labels[0])).toBe('ribbon');
    store.undo();
    store.redo();
    expect(effective(store.project.labels[0])).toBe('ribbon');
    const detail = buildDetailProject(store.project, {
      area: { x: 64, y: 64, width: 128, height: 128 },
      scale: 2,
      name: 'Bay detail',
      addCoastlineDetail: false,
    });
    expect(detail.labels[0]).toMatchObject({
      background: 'ribbon',
      text: 'Silver Bay',
    });
    store.selectTool('erase-label');
    store.eraseLabelAt({ x: 100, y: 100 });
    expect(store.project.labels).toEqual([]);
    store.undo();
    expect(effective(store.project.labels[0])).toBe('ribbon');
    store.redo();
    expect(store.project.labels).toEqual([]);
  });

  it('K1 locked labels cannot be restyled through Background', async () => {
    store.project.labels.push(label({ background: 'scroll' }));
    await select();
    store.setLayerLocked('labels', true);
    expect(
      store.goToPlace({ kind: 'label', item: store.project.labels[0] }),
    ).toBe('selected');
    await settle();
    expect(background().disabled).toBe(true);
    const before = serializeProject(store.project);
    await choose('plaque');
    expect(serializeProject(store.project)).toBe(before);
  });
});
