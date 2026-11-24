import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import { EditorStore } from '../editor-store';
import { Toolbar } from './toolbar';

describe('P1 Scatter Properties', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let root: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [EditorStore],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    root = fixture.nativeElement as HTMLElement;
    document.body.appendChild(root);
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 256, height: 256 }));
    store.selectTool('place-symbol');
    await settle();
  });

  afterEach(() => {
    fixture.destroy();
    root.remove();
    TestBed.resetTestingModule();
  });

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function panel(): HTMLElement {
    const result = root.querySelector<HTMLElement>('[aria-label="Properties"]');
    expect(result, 'Place symbol has a Properties panel').not.toBeNull();
    expect(result!.textContent).toContain('Symbol');
    return result!;
  }

  function findControl(
    name: string,
  ): HTMLInputElement | HTMLSelectElement | undefined {
    return Array.from(
      panel().querySelectorAll<HTMLInputElement | HTMLSelectElement>(
        'input, select',
      ),
    ).find((element) => {
      const label =
        element.getAttribute('aria-label') ??
        Array.from(element.labels ?? [])
          .map((item) => item.textContent?.trim())
          .join(' ');
      return label === name || label.startsWith(name + ' (');
    });
  }

  function control(name: string): HTMLInputElement | HTMLSelectElement {
    const result = findControl(name);
    expect(result, `P1 Properties exposes labelled ${name}`).toBeDefined();
    return result!;
  }

  async function scatterMode(): Promise<void> {
    const mode = control('Placement mode');
    expect(mode).toBeInstanceOf(HTMLSelectElement);
    mode.value = 'scatter';
    mode.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
  }

  it('P1 keyboard-focusable native mode control defaults to Single and reveals Scatter preferences', async () => {
    const mode = control('Placement mode');
    expect(mode).toBeInstanceOf(HTMLSelectElement);
    expect(mode.value).toBe('single');
    expect(
      Array.from((mode as HTMLSelectElement).options).map((option) =>
        option.textContent?.trim(),
      ),
    ).toEqual(expect.arrayContaining(['Single', 'Scatter']));
    mode.focus();
    expect(document.activeElement).toBe(mode);
    expect(mode.disabled).toBe(false);
    expect(mode.tabIndex).toBeGreaterThanOrEqual(0);
    for (const name of ['Scatter radius', 'Density', 'Only on land'])
      expect(findControl(name), `${name} is Scatter-only`).toBeUndefined();
    await scatterMode();
    expect(control('Scatter radius').value).toBe('32');
    expect(control('Density').value).toBe('4');
    const land = control('Only on land') as HTMLInputElement;
    expect(land.type).toBe('checkbox');
    expect(land.checked).toBe(true);
    for (const name of ['Scatter radius', 'Density', 'Only on land']) {
      control(name).focus();
      expect(document.activeElement).toBe(control(name));
      expect(control(name).tabIndex).toBeGreaterThanOrEqual(0);
    }
    land.click();
    await settle();
    expect((control('Only on land') as HTMLInputElement).checked).toBe(false);
    mode.value = 'single';
    mode.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    for (const name of ['Scatter radius', 'Density', 'Only on land'])
      expect(findControl(name)).toBeUndefined();
    await scatterMode();
    expect((control('Only on land') as HTMLInputElement).checked).toBe(false);
  });

  it('P1 numeric controls normalize finite input restore invalid text and never edit terrain radius', async () => {
    store.setBrushRadius(79);
    await scatterMode();
    for (const [name, cases] of [
      [
        'Scatter radius',
        [
          ['48.6', '49'],
          ['-1', '4'],
          ['0', '4'],
          ['999', '256'],
          ['300', '256'],
          ['', '256'],
          ['Infinity', '256'],
          ['NaN', '256'],
          ['32', '32'],
        ],
      ],
      [
        'Density',
        [
          ['7.6', '8'],
          ['-1', '1'],
          ['0', '1'],
          ['99', '16'],
          ['17', '16'],
          ['', '16'],
          ['Infinity', '16'],
          ['NaN', '16'],
          ['4', '4'],
        ],
      ],
    ] as const) {
      for (const [submitted, expected] of cases) {
        const input = control(name);
        input.value = submitted;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await settle();
        expect(control(name).value, `${name}: ${submitted}`).toBe(expected);
        expect(store.brushRadius()).toBe(79);
      }
    }
  });
});
