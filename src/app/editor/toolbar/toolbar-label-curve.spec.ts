import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EditorStore, type LabelCurveEditing } from '../editor-store';
import { LABEL_TOOLS, PATH_TOOLS, SYMBOL_TOOLS, TOOLS, type ToolId } from '../tools';
import { Toolbar } from './toolbar';

/**
 * C1: the Curve control is part of the label Properties panel, so it is shown for each label tool and
 * for no other tool. Toolbar-only fixture: TestBed mounts Toolbar on a plain div host, so nothing here
 * asserts an app-toolbar ancestor. The store is real.
 */
async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

const tid = (id: string): ToolId => id as unknown as ToolId;

describe('Toolbar Curve control (Toolbar mounted alone)', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let root: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [EditorStore],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    store = TestBed.inject(EditorStore);
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const curveInputs = (): HTMLInputElement[] =>
    Array.from(root.querySelectorAll<HTMLInputElement>('aside.properties[aria-label="Properties"] #label-curve'));

  async function useTool(id: string): Promise<void> {
    store.selectTool(tid(id));
    await settle(fixture);
  }

  it('shows one Curve input in the Properties panel for each label tool', async () => {
    for (const tool of LABEL_TOOLS) {
      await useTool(tool.id);
      expect(curveInputs().length, tool.id).toBe(1);
      expect(curveInputs()[0].type).toBe('number');
    }
  });

  it('shows no Curve input for the view, terrain, biome, symbol and path tools', async () => {
    for (const tool of [...TOOLS, ...SYMBOL_TOOLS, ...PATH_TOOLS]) {
      await useTool(tool.id);
      expect(curveInputs().length, tool.id).toBe(0);
      expect(root.querySelectorAll('#label-curve').length, tool.id).toBe(0);
    }
  });

  it('shows the store curve in the panel and commits a change through the input', async () => {
    await useTool('add-label');
    (store as unknown as LabelCurveEditing).setLabelCurve(60);
    await settle(fixture);
    expect(curveInputs()[0].value).toBe('60');
    curveInputs()[0].value = '-30';
    curveInputs()[0].dispatchEvent(new Event('change', { bubbles: true }));
    expect((store as unknown as LabelCurveEditing).labelCurve()).toBe(-30);
  });
});
