import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Point } from '../../map/coordinates';
import type { PlacedLabel } from '../../map/labels';
import { EditorStore, type LabelEditing } from '../editor-store';
import type { ToolId } from '../tools';
import { LabelProperties } from './label-properties';

/**
 * S4b2b: the label controls of the Properties panel (the LabelProperties component), mounted alone
 * with a real EditorStore. The component renders every control unconditionally; the Toolbar gates it
 * to the label tools. Store members are reached through LabelEditing casts. Nothing here runs undo
 * while a drag is open: every selection is followed by endLabelDrag() before any history check.
 *
 * Geometry: view scale 1 and a zero offset, so a map point is also the local point. A 32 px serif
 * label 'Port' is about 70 x 38 map units, so a press at its anchor always hits.
 */
async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

const tid = (id: string): ToolId => id as unknown as ToolId;
const pt = (x: number, y: number): Point => ({ x, y });

function lab(text: string, x: number, y: number, extra: Partial<PlacedLabel> = {}): PlacedLabel {
  return {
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
    ...extra,
  };
}

describe('LabelProperties (mounted alone)', () => {
  let fixture: ComponentFixture<LabelProperties>;
  let store: EditorStore;
  let ed: LabelEditing;
  let root: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LabelProperties],
      providers: [EditorStore],
    }).compileComponents();
    fixture = TestBed.createComponent(LabelProperties);
    store = TestBed.inject(EditorStore);
    ed = store as unknown as LabelEditing;
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const text = (): HTMLInputElement => root.querySelector<HTMLInputElement>('input#label-text') as HTMLInputElement;
  const size = (): HTMLInputElement => root.querySelector<HTMLInputElement>('input#label-size') as HTMLInputElement;
  const spacing = (): HTMLInputElement =>
    root.querySelector<HTMLInputElement>('input#label-letter-spacing') as HTMLInputElement;
  const font = (): HTMLSelectElement => root.querySelector<HTMLSelectElement>('select#label-font') as HTMLSelectElement;
  // C2: the Colour control is a group of native radio swatches inside fieldset#label-color.
  const swatch = (id: string): HTMLInputElement =>
    root.querySelector<HTMLInputElement>(`#label-color input[type="radio"][value="${id}"]`) as HTMLInputElement;
  const checkedColor = (): string => {
    const checked = Array.from(
      root.querySelectorAll<HTMLInputElement>('#label-color input[type="radio"]'),
    ).filter((r) => r.checked);
    expect(checked.length, 'exactly one checked colour swatch').toBe(1);
    return checked[0].value;
  };
  const bold = (): HTMLInputElement => root.querySelector<HTMLInputElement>('input#label-bold') as HTMLInputElement;
  const italic = (): HTMLInputElement =>
    root.querySelector<HTMLInputElement>('input#label-italic') as HTMLInputElement;
  const background = (): HTMLSelectElement => {
    const control = root.querySelector<HTMLSelectElement>('select#label-background');
    expect(control, 'Background replaces the Halo checkbox').not.toBeNull();
    return control!;
  };
  const message = (): HTMLElement =>
    root.querySelector<HTMLElement>('[role="status"][data-testid="label-message"]') as HTMLElement;

  function listed(): PlacedLabel[] {
    return JSON.parse(JSON.stringify(store.project.labels)) as PlacedLabel[];
  }

  /** Seeds one label straight into the project, selects it under Select label and ends the select drag. */
  function selectSeeded(label: PlacedLabel = lab('Port', 500, 500)): void {
    store.project.labels.push({ ...label });
    store.selectTool(tid('select-label'));
    ed.selectLabelAt(pt(label.x, label.y));
    ed.endLabelDrag();
    expect(ed.selectedLabelIndex()).toBe(store.project.labels.length - 1);
    expect(store.canUndo()).toBe(false);
  }

  function typeText(value: string): HTMLInputElement {
    const input = text();
    input.focus();
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return input;
  }

  function press(el: HTMLElement, key: string): void {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  }

  function change(el: HTMLElement): void {
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  describe('controls mirror the store', () => {
    it('shows the default text and style on a fresh store under Add label', async () => {
      store.selectTool(tid('add-label'));
      await settle(fixture);
      expect(text().value).toBe('New label');
      expect(size().value).toBe('32');
      expect(font().value).toBe('serif');
      expect(checkedColor()).toBe('ink');
      expect(spacing().value).toBe('0');
      expect(bold().checked).toBe(false);
      expect(italic().checked).toBe(false);
      expect(background().value).toBe('halo');
      expect((message().textContent ?? '').trim()).toBe('');
    });

    it('shows the values of a label selected without any DOM input after the next change detection', async () => {
      store.project.labels.push(
        lab('Port', 500, 500, {
          size: 48,
          font: 'sans',
          bold: true,
          italic: true,
          color: 'red',
          halo: false,
          letterSpacing: 5,
        }),
      );
      store.selectTool(tid('select-label'));
      ed.selectLabelAt(pt(500, 500));
      ed.endLabelDrag();
      await settle(fixture);
      expect(text().value).toBe('Port');
      expect(size().value).toBe('48');
      expect(font().value).toBe('sans');
      expect(checkedColor()).toBe('red');
      expect(spacing().value).toBe('5');
      expect(bold().checked).toBe(true);
      expect(italic().checked).toBe(true);
      expect(background().value).toBe('none');
    });
  });

  describe('Label text', () => {
    it('does not commit the text or add a history step on input events alone', async () => {
      store.selectTool(tid('add-label'));
      await settle(fixture);
      typeText('Harbor');
      await settle(fixture);
      expect(ed.labelText()).toBe('New label');
      expect(store.canUndo()).toBe(false);
    });

    it('does not edit the selected label or add a step on input events alone', async () => {
      selectSeeded();
      await settle(fixture);
      typeText('Harbor');
      await settle(fixture);
      expect(store.project.labels[0].text).toBe('Port');
      expect(ed.labelText()).toBe('Port');
      expect(store.canUndo()).toBe(false);
    });

    it('commits the new-label text on Enter without a selection', async () => {
      store.selectTool(tid('add-label'));
      await settle(fixture);
      const input = typeText('Harbor');
      press(input, 'Enter');
      await settle(fixture);
      expect(ed.labelText()).toBe('Harbor');
      expect(input.value).toBe('Harbor');
      expect(store.canUndo()).toBe(false);
    });

    it('commits the selected label text on Enter as one undo step that undo restores', async () => {
      selectSeeded();
      await settle(fixture);
      const input = typeText('Harbor');
      press(input, 'Enter');
      await settle(fixture);
      expect(store.project.labels[0].text).toBe('Harbor');
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(store.project.labels[0].text).toBe('Port');
      expect(store.canUndo()).toBe(false);
    });

    it('commits the new-label text on blur without a selection', async () => {
      store.selectTool(tid('add-label'));
      await settle(fixture);
      const input = typeText('Harbor');
      input.blur();
      await settle(fixture);
      expect(ed.labelText()).toBe('Harbor');
      expect(store.canUndo()).toBe(false);
    });

    it('commits the selected label text on blur as one undo step that undo restores', async () => {
      selectSeeded();
      await settle(fixture);
      const input = typeText('Harbor');
      input.blur();
      await settle(fixture);
      expect(store.project.labels[0].text).toBe('Harbor');
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(store.project.labels[0].text).toBe('Port');
      expect(store.canUndo()).toBe(false);
    });

    it('adds exactly one undo step when Enter is followed by a blur', async () => {
      selectSeeded();
      await settle(fixture);
      const input = typeText('Harbor');
      press(input, 'Enter');
      input.blur();
      await settle(fixture);
      expect(store.project.labels[0].text).toBe('Harbor');
      store.undo();
      expect(store.project.labels[0].text).toBe('Port');
      expect(store.canUndo()).toBe(false);
    });

    it('reverts the field to the store text on Escape and commits nothing, also after the blur that follows', async () => {
      selectSeeded();
      await settle(fixture);
      const input = typeText('Harbor');
      press(input, 'Escape');
      expect(input.value).toBe('Port');
      input.blur();
      await settle(fixture);
      expect(store.project.labels[0].text).toBe('Port');
      expect(ed.labelText()).toBe('Port');
      expect(store.canUndo()).toBe(false);
    });

    it('reverts the field to the new-label text on Escape without a selection', async () => {
      store.selectTool(tid('add-label'));
      await settle(fixture);
      const input = typeText('Harbor');
      press(input, 'Escape');
      expect(input.value).toBe('New label');
      input.blur();
      await settle(fixture);
      expect(ed.labelText()).toBe('New label');
      expect(store.canUndo()).toBe(false);
    });

    it('sets the new-label text to an empty string for whitespace without a selection, then places nothing and says why', async () => {
      store.selectTool(tid('add-label'));
      await settle(fixture);
      const input = typeText('   ');
      press(input, 'Enter');
      await settle(fixture);
      expect(ed.labelText()).toBe('');
      expect(input.value).toBe('');
      ed.placeLabel(pt(300, 300));
      await settle(fixture);
      expect(store.project.labels).toEqual([]);
      expect(store.canUndo()).toBe(false);
      expect((message().textContent ?? '').trim()).toBe('Label not placed: enter a label text first.');
    });

    it('shows an empty field for whitespace even when the text was already empty', async () => {
      store.selectTool(tid('add-label'));
      await settle(fixture);
      ed.setLabelText('   ');
      await settle(fixture);
      expect(ed.labelText()).toBe('');
      const input = typeText('   ');
      expect(input.value).toBe('   ');
      press(input, 'Enter');
      await settle(fixture);
      expect(ed.labelText()).toBe('');
      expect(input.value).toBe('');
    });

    it('rejects whitespace for a selected label and shows the label text again', async () => {
      selectSeeded();
      await settle(fixture);
      const input = typeText('   ');
      press(input, 'Enter');
      await settle(fixture);
      expect(store.project.labels[0].text).toBe('Port');
      expect(store.canUndo()).toBe(false);
      expect(input.value).toBe('Port');
    });

    it('rejects whitespace for a selected label on blur and shows the label text again', async () => {
      selectSeeded();
      await settle(fixture);
      const input = typeText('   ');
      input.blur();
      await settle(fixture);
      expect(store.project.labels[0].text).toBe('Port');
      expect(store.canUndo()).toBe(false);
      expect(input.value).toBe('Port');
    });

    it('shows the normalized text after committing padded text', async () => {
      store.selectTool(tid('add-label'));
      await settle(fixture);
      const input = typeText('  Kingdom  ');
      press(input, 'Enter');
      await settle(fixture);
      expect(ed.labelText()).toBe('Kingdom');
      expect(input.value).toBe('Kingdom');
    });
  });

  describe('Size and Letter spacing', () => {
    async function commit(input: HTMLInputElement, value: string): Promise<void> {
      input.value = value;
      change(input);
      await settle(fixture);
    }

    it('commits Size through setLabelSize and shows the rounded value', async () => {
      store.selectTool(tid('add-label'));
      await settle(fixture);
      await commit(size(), '40.4');
      expect(ed.labelSize()).toBe(40);
      expect(size().value).toBe('40');
    });

    it('clamps a too large Size to 256 and shows it', async () => {
      store.selectTool(tid('add-label'));
      await settle(fixture);
      await commit(size(), '300');
      expect(ed.labelSize()).toBe(256);
      expect(size().value).toBe('256');
    });

    it('keeps the Size and resets the field when the value is empty', async () => {
      store.selectTool(tid('add-label'));
      await settle(fixture);
      await commit(size(), '');
      expect(ed.labelSize()).toBe(32);
      expect(size().value).toBe('32');
    });

    it('keeps the Size and resets the field when the value is not a number', async () => {
      store.selectTool(tid('add-label'));
      await settle(fixture);
      await commit(size(), 'abc');
      expect(ed.labelSize()).toBe(32);
      expect(size().value).toBe('32');
    });

    it('clamps a negative Letter spacing to 0 and shows it', async () => {
      store.selectTool(tid('add-label'));
      await settle(fixture);
      expect(ed.labelLetterSpacing()).toBe(0);
      await commit(spacing(), '-3');
      expect(ed.labelLetterSpacing()).toBe(0);
      expect(spacing().value).toBe('0');
    });

    it('clamps a too large Letter spacing to 64 and shows it', async () => {
      store.selectTool(tid('add-label'));
      await settle(fixture);
      await commit(spacing(), '99');
      expect(ed.labelLetterSpacing()).toBe(64);
      expect(spacing().value).toBe('64');
    });

    it('keeps the Letter spacing and resets the field when the value is unusable', async () => {
      store.selectTool(tid('add-label'));
      await settle(fixture);
      await commit(spacing(), '7');
      await commit(spacing(), 'abc');
      expect(ed.labelLetterSpacing()).toBe(7);
      expect(spacing().value).toBe('7');
      await commit(spacing(), '');
      expect(ed.labelLetterSpacing()).toBe(7);
      expect(spacing().value).toBe('7');
    });

    it('edits the selected label size as one undo step and adds none when the same value is committed again', async () => {
      selectSeeded();
      await settle(fixture);
      await commit(size(), '40');
      expect(store.project.labels[0].size).toBe(40);
      await commit(size(), '40');
      store.undo();
      expect(store.project.labels[0].size).toBe(32);
      expect(store.canUndo()).toBe(false);
    });

    it('edits the selected label letter spacing as one undo step and adds none when the same value is committed again', async () => {
      selectSeeded();
      await settle(fixture);
      await commit(spacing(), '6');
      expect(store.project.labels[0].letterSpacing).toBe(6);
      await commit(spacing(), '6');
      store.undo();
      expect(store.project.labels[0].letterSpacing).toBe(0);
      expect(store.canUndo()).toBe(false);
    });
  });

  describe('Font and Colour selects', () => {
    it('commits Font through setLabelFont and shows the store value', async () => {
      store.selectTool(tid('add-label'));
      await settle(fixture);
      font().value = 'sans';
      change(font());
      await settle(fixture);
      expect(ed.labelFont()).toBe('sans');
      expect(font().value).toBe('sans');
    });

    it('commits Colour through setLabelColor and shows the store value', async () => {
      store.selectTool(tid('add-label'));
      await settle(fixture);
      swatch('blue').checked = true;
      change(swatch('blue'));
      await settle(fixture);
      expect(ed.labelColor()).toBe('blue');
      expect(checkedColor()).toBe('blue');
    });

    it('edits the selected label font as one undo step and adds none when the same value is committed again', async () => {
      selectSeeded();
      await settle(fixture);
      font().value = 'sans';
      change(font());
      await settle(fixture);
      expect(store.project.labels[0].font).toBe('sans');
      change(font());
      await settle(fixture);
      store.undo();
      expect(store.project.labels[0].font).toBe('serif');
      expect(store.canUndo()).toBe(false);
    });

    it('edits the selected label colour as one undo step and adds none when the same value is committed again', async () => {
      selectSeeded();
      await settle(fixture);
      swatch('green').checked = true;
      change(swatch('green'));
      await settle(fixture);
      expect(store.project.labels[0].color).toBe('green');
      change(swatch('green'));
      await settle(fixture);
      store.undo();
      expect(store.project.labels[0].color).toBe('ink');
      expect(store.canUndo()).toBe(false);
    });
  });

  describe('Bold, Italic and Background controls', () => {
    it('commits Bold, Italic and Halo through their setters and shows the store values without a selection', async () => {
      store.selectTool(tid('add-label'));
      await settle(fixture);
      bold().checked = true;
      change(bold());
      italic().checked = true;
      change(italic());
      background().value = 'none';
      change(background());
      await settle(fixture);
      expect(ed.labelBold()).toBe(true);
      expect(ed.labelItalic()).toBe(true);
      expect(ed.labelHalo()).toBe(false);
      expect(bold().checked).toBe(true);
      expect(italic().checked).toBe(true);
      expect(background().value).toBe('none');
      expect(store.canUndo()).toBe(false);
    });

    it('edits the selected label with one undo step per Bold and Italic toggle', async () => {
      selectSeeded();
      await settle(fixture);
      bold().checked = true;
      change(bold());
      await settle(fixture);
      expect(store.project.labels[0].bold).toBe(true);
      expect(bold().checked).toBe(true);
      italic().checked = true;
      change(italic());
      await settle(fixture);
      expect(store.project.labels[0].italic).toBe(true);
      expect(italic().checked).toBe(true);
      store.undo();
      expect(listed()[0].italic).toBe(false);
      expect(listed()[0].bold).toBe(true);
      store.undo();
      expect(listed()[0].bold).toBe(false);
      expect(store.canUndo()).toBe(false);
    });

    it('edits the selected label with one undo step for a Halo toggle and none for the same value again', async () => {
      selectSeeded();
      await settle(fixture);
      background().value = 'none';
      change(background());
      await settle(fixture);
      expect(store.project.labels[0].halo).toBe(false);
      expect(background().value).toBe('none');
      change(background());
      await settle(fixture);
      store.undo();
      expect(store.project.labels[0].halo).toBe(true);
      expect(store.canUndo()).toBe(false);
    });
  });

  describe('message line', () => {
    it('shows the maximum-labels message exactly as the store reports it', async () => {
      for (let i = 0; i < 2000; i++) store.project.labels.push(lab('Fill', 2000, 2000));
      store.selectTool(tid('add-label'));
      ed.placeLabel(pt(100, 100));
      await settle(fixture);
      expect(ed.labelMessage()).toBe('Label not placed: the map already has 2000 labels.');
      expect((message().textContent ?? '').trim()).toBe('Label not placed: the map already has 2000 labels.');
      expect(store.project.labels.length).toBe(2000);
    });

    it('empties the message line after a successful placement', async () => {
      store.selectTool(tid('add-label'));
      ed.setLabelText('   ');
      ed.placeLabel(pt(300, 300));
      await settle(fixture);
      expect((message().textContent ?? '').trim()).toBe('Label not placed: enter a label text first.');
      ed.setLabelText('Ok');
      ed.placeLabel(pt(300, 300));
      await settle(fixture);
      expect(store.project.labels.length).toBe(1);
      expect(ed.labelMessage()).toBe('');
      expect((message().textContent ?? '').trim()).toBe('');
    });

    it('empties the message line after a switch to another label tool', async () => {
      store.selectTool(tid('add-label'));
      ed.setLabelText('   ');
      ed.placeLabel(pt(300, 300));
      await settle(fixture);
      expect((message().textContent ?? '').trim()).not.toBe('');
      store.selectTool(tid('erase-label'));
      await settle(fixture);
      expect((message().textContent ?? '').trim()).toBe('');
    });
  });
});
