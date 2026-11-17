import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Point } from '../../map/coordinates';
import { labelCurve, type PlacedLabel } from '../../map/labels';
import { EditorStore, type LabelCurveEditing, type LabelEditing } from '../editor-store';
import type { ToolId } from '../tools';
import { LabelProperties } from './label-properties';

/**
 * C1: the Curve control of the label Properties panel (the LabelProperties component), mounted alone
 * with a real EditorStore. It is a number input #label-curve labelled 'Curve' that behaves like
 * Letter spacing: a change commits through the store and the normalised value is written back, so an
 * unusable entry reverts and a fraction shows rounded. Store members are reached through casts.
 * Selections are followed by endLabelDrag() before any history check.
 */
async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

const tid = (id: string): ToolId => id as unknown as ToolId;
const pt = (x: number, y: number): Point => ({ x, y });

function lab(text: string, x: number, y: number, curve?: unknown): PlacedLabel {
  const base: Record<string, unknown> = {
    text,
    x,
    y,
    size: 32,
    font: 'serif',
    bold: false,
    italic: false,
    color: 'ink',
    halo: true,
    letterSpacing: 0,
  };
  if (curve !== undefined) base['curve'] = curve;
  return base as unknown as PlacedLabel;
}

describe('LabelProperties Curve control (mounted alone)', () => {
  let fixture: ComponentFixture<LabelProperties>;
  let store: EditorStore;
  let ed: LabelEditing;
  let cur: LabelCurveEditing;
  let root: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LabelProperties],
      providers: [EditorStore],
    }).compileComponents();
    fixture = TestBed.createComponent(LabelProperties);
    store = TestBed.inject(EditorStore);
    ed = store as unknown as LabelEditing;
    cur = store as unknown as LabelCurveEditing;
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const curve = (): HTMLInputElement => root.querySelector<HTMLInputElement>('input#label-curve') as HTMLInputElement;
  const spacing = (): HTMLInputElement =>
    root.querySelector<HTMLInputElement>('input#label-letter-spacing') as HTMLInputElement;
  const message = (): HTMLElement =>
    root.querySelector<HTMLElement>('[role="status"][data-testid="label-message"]') as HTMLElement;

  function enter(value: string): void {
    const input = curve();
    input.value = value;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function selectSeeded(label: PlacedLabel): void {
    store.project.labels.push({ ...label });
    store.selectTool(tid('select-label'));
    ed.selectLabelAt(pt(label.x, label.y));
    ed.endLabelDrag();
    expect(ed.selectedLabelIndex()).toBe(store.project.labels.length - 1);
    expect(store.canUndo()).toBe(false);
  }

  it('renders a number input labelled Curve with the range -180 to 180 and step 1', () => {
    expect(curve()).not.toBeNull();
    expect(curve().type).toBe('number');
    const label = root.querySelector<HTMLLabelElement>('label[for="label-curve"]');
    expect((label?.textContent ?? '').trim()).toBe('Curve');
    expect(curve().getAttribute('min')).toBe('-180');
    expect(curve().getAttribute('max')).toBe('180');
    expect(curve().getAttribute('step')).toBe('1');
  });

  it('sits after Letter spacing and before the label message line', () => {
    expect(spacing().compareDocumentPosition(curve()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(curve().compareDocumentPosition(message()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows 0 on a fresh store and follows the store value', async () => {
    store.selectTool(tid('add-label'));
    await settle(fixture);
    expect(curve().value).toBe('0');
    cur.setLabelCurve(60);
    await settle(fixture);
    expect(curve().value).toBe('60');
  });

  it('commits a changed value to the store', () => {
    store.selectTool(tid('add-label'));
    enter('45');
    expect(cur.labelCurve()).toBe(45);
    expect(curve().value).toBe('45');
    enter('-90');
    expect(cur.labelCurve()).toBe(-90);
  });

  it('writes the normalised value back: a fraction shows rounded and a large entry shows clamped', () => {
    store.selectTool(tid('add-label'));
    enter('45.4');
    expect(cur.labelCurve()).toBe(45);
    expect(curve().value).toBe('45');
    enter('500');
    expect(cur.labelCurve()).toBe(180);
    expect(curve().value).toBe('180');
    enter('-999');
    expect(curve().value).toBe('-180');
  });

  it('reverts an unusable entry to the stored value', () => {
    store.selectTool(tid('add-label'));
    enter('30');
    enter('abc');
    expect(cur.labelCurve()).toBe(30);
    expect(curve().value).toBe('30');
    enter('');
    expect(cur.labelCurve()).toBe(30);
    expect(curve().value).toBe('30');
  });

  it('shows the curve of a label that is selected, without any DOM input', async () => {
    selectSeeded(lab('Port', 500, 500, 90));
    await settle(fixture);
    expect(curve().value).toBe('90');
  });

  it('shows 0 for a straight selected label', async () => {
    cur.setLabelCurve(60);
    selectSeeded(lab('Port', 500, 500));
    await settle(fixture);
    expect(curve().value).toBe('0');
  });

  it('turns one change with a selected label into one undo step on that label', () => {
    selectSeeded(lab('Port', 500, 500));
    enter('90');
    expect(labelCurve(store.project.labels[0])).toBe(90);
    expect(store.canUndo()).toBe(true);
    store.undo();
    expect(labelCurve(store.project.labels[0])).toBe(0);
    expect(Object.keys(store.project.labels[0])).not.toContain('curve');
    expect(store.canUndo()).toBe(false);
  });

  it('adds no undo step when the entry equals the label curve', () => {
    selectSeeded(lab('Port', 500, 500, 90));
    enter('90');
    enter('90.2');
    expect(store.canUndo()).toBe(false);
    expect(curve().value).toBe('90');
  });

  it('only sets the next label default when no label is selected', () => {
    store.project.labels.push(lab('Port', 500, 500));
    store.selectTool(tid('add-label'));
    enter('75');
    expect(cur.labelCurve()).toBe(75);
    expect(store.canUndo()).toBe(false);
    expect(Object.keys(store.project.labels[0])).not.toContain('curve');
  });
});
