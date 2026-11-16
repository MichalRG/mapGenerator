import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EditorStore } from '../editor-store';
import type { ToolId } from '../tools';
import { Toolbar } from './toolbar';

/**
 * Guard for S4b2a: the label tools exist in the store but the Toolbar lists its groups explicitly, so
 * nothing for them may appear until S4b2b adds the Labels group. This passes at base and after S4b2a.
 */
const tid = (id: string): ToolId => id as unknown as ToolId;
const LABEL_TOOL_NAMES = ['Add label', 'Select label', 'Erase label'];

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

describe('Toolbar before the label UI exists', () => {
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

  /** Every name an element exposes: its own text, aria-label and title. */
  function exposedNames(): string[] {
    const names: string[] = [];
    for (const el of Array.from(root.querySelectorAll<HTMLElement>('*'))) {
      names.push((el.textContent ?? '').trim());
      names.push(el.getAttribute('aria-label') ?? '');
      names.push(el.getAttribute('title') ?? '');
    }
    return names;
  }

  function groupLabels(): string[] {
    return Array.from(root.querySelectorAll<HTMLElement>('[role="group"]')).map(
      (g) => g.getAttribute('aria-label') ?? '',
    );
  }

  it('renders no control named Add label, Select label or Erase label', () => {
    const names = exposedNames();
    for (const name of LABEL_TOOL_NAMES) {
      expect(names).not.toContain(name);
    }
  });

  it('renders no Labels group in the Tools strip', () => {
    expect(groupLabels()).not.toContain('Labels');
    const headings = Array.from(root.querySelectorAll<HTMLElement>('aside.tools *')).map((el) =>
      (el.textContent ?? '').trim(),
    );
    expect(headings).not.toContain('Labels');
  });

  it('still renders no label control after a label tool is selected through the store', async () => {
    store.selectTool(tid('add-label'));
    await settle(fixture);
    const names = exposedNames();
    for (const name of LABEL_TOOL_NAMES) {
      expect(names).not.toContain(name);
    }
    expect(groupLabels()).not.toContain('Labels');
  });
});
