import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import type { SymbolShape } from '../../map/symbol-art';
import { symbolEntry } from '../../map/symbols';
import { EditorStore } from '../editor-store';
import { Toolbar } from './toolbar';
import { revealSymbolCategory } from './symbol-picker-test-helpers';

type FadingShape = SymbolShape & {
  readonly fade?: { readonly from: number; readonly to: number };
};
function stopPaint(stop: Element): { channels: number[]; alpha: number } {
  const value = stop.getAttribute('stop-color')!;
  if (/^#[0-9a-f]{6}$/i.test(value))
    return {
      channels: [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)),
      alpha: Number(stop.getAttribute('stop-opacity') ?? 1),
    };
  const match = /^rgba?\(([^)]+)\)$/.exec(value);
  if (!match) throw new Error(`Unsupported preview stop ${value}`);
  const parts = match[1].split(',').map(Number);
  return {
    channels: parts.slice(0, 3),
    alpha: (parts[3] ?? 1) * Number(stop.getAttribute('stop-opacity') ?? 1),
  };
}
describe('S8 simultaneous mountain palette previews', () => {
  const fixtures: ComponentFixture<Toolbar>[] = [];
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [EditorStore],
    }).compileComponents();
    const store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 256, height: 256 }));
    store.selectTool('place-symbol');
  });
  afterEach(() => {
    for (const fixture of fixtures.splice(0)) {
      const root: HTMLElement = fixture.nativeElement;
      fixture.destroy();
      root.remove();
    }
    TestBed.resetTestingModule();
  });
  async function settle(fixture: ComponentFixture<Toolbar>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  async function click(
    fixture: ComponentFixture<Toolbar>,
    label: string,
  ): Promise<void> {
    const root: HTMLElement = fixture.nativeElement;
    revealSymbolCategory(fixture, label);
    const button = [...root.querySelectorAll<HTMLButtonElement>('button')].find(
      (item) =>
        (item.getAttribute('aria-label') ?? item.textContent?.trim()) === label,
    );
    expect(button, `visible ${label} control`).toBeDefined();
    button!.click();
    await settle(fixture);
  }
  it('S8 simultaneous previews resolve local continuous gradients in palette colours while ordinary and Marker paints remain flat', async () => {
    const references = new Map<string, Element>();
    for (let instance = 0; instance < 2; instance++) {
      const fixture = TestBed.createComponent(Toolbar);
      fixtures.push(fixture);
      document.body.appendChild(fixture.nativeElement);
      await settle(fixture);
      await click(fixture, 'Mountains');
      const root: HTMLElement = fixture.nativeElement;
      for (const [kind, label] of [
        ['blended-peak', 'Blended peak'],
        ['blended-range', 'Blended range'],
        ['foothills', 'Foothills'],
        ['shaded-peak', 'Shaded peak'],
      ]) {
        const button = root.querySelector(
          `[role="radio"][aria-label="${label}"]`,
        )!;
        expect(button).not.toBeNull();
        const svg = button.querySelector('svg')!;
        expect(svg).not.toBeNull();
        const art: readonly FadingShape[] = symbolEntry(kind)!.art;
        const paths = [...svg.querySelectorAll('path')];
        const faded = paths.filter((path) =>
          /^url\(#/.test(path.getAttribute('fill') ?? ''),
        );
        expect(
          faded.length,
          `${label} preview actually shows its fade`,
        ).toBeGreaterThan(0);
        paths.forEach((path, index) => {
          const shape = art[index];
          if (!shape.fade || shape.fill === null) {
            expect(path.getAttribute('fill')).toBe(shape.fill ?? 'none');
          } else {
            const id = /^url\(#([^)]+)\)$/.exec(
              path.getAttribute('fill') ?? '',
            )?.[1];
            expect(id).toBeDefined();
            const gradient = [...svg.querySelectorAll('linearGradient')].find(
              (item) => item.id === id,
            )!;
            expect(
              gradient,
              'reference resolves inside its own preview',
            ).toBeDefined();
            expect(document.getElementById(id!)).toBe(gradient);
            if (references.has(id!)) expect(references.get(id!)).toBe(gradient);
            else references.set(id!, gradient);
            expect(gradient.getAttribute('gradientUnits')).toBe(
              'userSpaceOnUse',
            );
            expect(
              ['y1', 'y2'].map((key) => Number(gradient.getAttribute(key))),
            ).toEqual([shape.fade.from, shape.fade.to]);
            expect(Number(gradient.getAttribute('x1'))).toBe(
              Number(gradient.getAttribute('x2')),
            );
            const stops = [...gradient.querySelectorAll('stop')];
            expect(
              stops.map(
                (stop) =>
                  parseFloat(stop.getAttribute('offset')!) /
                  (stop.getAttribute('offset')!.endsWith('%') ? 100 : 1),
              ),
            ).toEqual([0, 1]);
            expect(stops.map((stop) => stopPaint(stop).alpha)).toEqual([1, 0]);
            const colour = [1, 3, 5].map((i) =>
              parseInt(shape.fill!.slice(i, i + 2), 16),
            );
            expect(stops.map((stop) => stopPaint(stop).channels)).toEqual([
              colour,
              colour,
            ]);
          }
          expect(path.getAttribute('stroke')).toBe(shape.stroke ?? 'none');
          expect(Number(path.getAttribute('fill-opacity') ?? 1)).toBe(
            shape.opacity ?? 1,
          );
          expect(Number(path.getAttribute('stroke-opacity') ?? 1)).toBe(
            shape.opacity ?? 1,
          );
        });
      }
      for (const label of ['Mountain', 'Snowy peak']) {
        const button = root.querySelector(
          `[role="radio"][aria-label="${label}"]`,
        )!;
        expect(button).not.toBeNull();
        expect(button.querySelector('svg path')).not.toBeNull();
        for (const path of button.querySelectorAll('svg path'))
          expect(path.getAttribute('fill')).toMatch(/^(#[0-9a-f]{6}|none)$/i);
      }
      await click(fixture, 'Back to categories');
      await click(fixture, 'Markers');
      const marker = root.querySelector('[role="radio"][aria-label="Dot"]')!;
      expect(marker).not.toBeNull();
      expect(marker.querySelector('svg path')).not.toBeNull();
      for (const path of marker.querySelectorAll('svg path'))
        expect(path.getAttribute('fill')).toMatch(/^(#[0-9a-f]{6}|none)$/i);
    }
  });
});
