import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Toolbar } from '../editor/toolbar/toolbar';
import { EditorStore } from '../editor/editor-store';
import { distanceToSegment, type Point } from './coordinates';
import { createMapProject } from './map-project';
import { INK, type SymbolArt } from './symbol-art';
import { SYMBOL_CATEGORIES } from './symbol-categories';
import { drawSymbol, symbolThumbnail } from './symbol-render';
import { SvgRecordingContext } from './svg-recording-context';
import { SvgDocumentWriter } from './svg-writer';
import { SYMBOL_DESIGN_SIZE, symbolEntry } from './symbols';
import { MAP_THEMES, themeSymbolColor } from './themes';

function flattened(art: SymbolArt) {
  return art.map((shape) => {
    const rings: Point[][] = [];
    let current = { x: 0, y: 0 };
    let start = current;
    for (const command of shape.path) {
      if (command[0] === 'M') {
        current = { x: command[1], y: command[2] };
        start = current;
        rings.push([current]);
      } else if (command[0] === 'L') {
        current = { x: command[1], y: command[2] };
        rings.at(-1)!.push(current);
      } else if (command[0] === 'Z') {
        current = start;
        rings.at(-1)!.push(current);
      } else {
        const from = current;
        for (let step = 1; step <= 64; step++) {
          const t = step / 64,
            u = 1 - t;
          current =
            command[0] === 'Q'
              ? {
                  x:
                    u * u * from.x +
                    2 * u * t * command[1] +
                    t * t * command[3],
                  y:
                    u * u * from.y +
                    2 * u * t * command[2] +
                    t * t * command[4],
                }
              : {
                  x:
                    u ** 3 * from.x +
                    3 * u * u * t * command[1] +
                    3 * u * t * t * command[3] +
                    t ** 3 * command[5],
                  y:
                    u ** 3 * from.y +
                    3 * u * u * t * command[2] +
                    3 * u * t * t * command[4] +
                    t ** 3 * command[6],
                };
          rings.at(-1)!.push(current);
        }
      }
    }
    return { ...shape, rings };
  });
}

function contains(ring: readonly Point[], q: Point): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (
      a.y > q.y !== b.y > q.y &&
      q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x
    )
      inside = !inside;
  }
  return inside;
}

function isGreen(color: string | null): boolean {
  if (!color) return false;
  const [r, g, b] = [1, 3, 5].map((at) =>
    parseInt(color.slice(at, at + 2), 16),
  );
  return g > r && g > b;
}

function filledAt(art: ReturnType<typeof flattened>, q: Point): string | null {
  let fill: string | null = null;
  for (const shape of art)
    if (shape.fill && shape.rings.some((ring) => contains(ring, q)))
      fill = shape.fill;
  return fill;
}

describe('CL2 Bush artwork', () => {
  it('CL2 Bush has a broad leafy canopy and a painted ground shadow distinct without colour', () => {
    const entry = symbolEntry('bush')!;
    const art = flattened(entry.art);
    const grid = Array.from({ length: SYMBOL_DESIGN_SIZE ** 2 }, (_, i) => ({
      x: (i % SYMBOL_DESIGN_SIZE) + 0.5,
      y: Math.floor(i / SYMBOL_DESIGN_SIZE) + 0.5,
    }));
    const foliage = grid.filter((q) => isGreen(filledAt(art, q)));
    expect(
      foliage.length,
      'the shrub has visible green foliage',
    ).toBeGreaterThan(SYMBOL_DESIGN_SIZE);
    const left = Math.min(...foliage.map((q) => q.x));
    const right = Math.max(...foliage.map((q) => q.x));
    const top = Math.min(...foliage.map((q) => q.y));
    const bottom = Math.max(...foliage.map((q) => q.y));
    expect(
      (right - left) / (bottom - top),
      'low rounded canopy',
    ).toBeGreaterThan(1.4);
    const leafInk = grid.filter(
      (q) =>
        isGreen(filledAt(art, q)) &&
        art.some(
          (shape) =>
            shape.stroke === INK &&
            shape.rings.some((ring) =>
              ring.some(
                (p, i) =>
                  i > 0 &&
                  distanceToSegment(q, ring[i - 1], p) < (shape.width ?? 2) / 2,
              ),
            ),
        ) &&
        foliage.some((p) => Math.abs(p.x - q.x) < 1 && p.y < q.y - 2) &&
        foliage.some((p) => Math.abs(p.x - q.x) < 1 && p.y > q.y + 2),
    );
    expect(
      leafInk.length,
      'ink details inside the foliage, not only the outline',
    ).toBeGreaterThan(4);
    const shadow = grid.filter(
      (q) => q.y >= bottom - 2 && filledAt(art, q) === INK,
    );
    expect(
      shadow.length,
      'a painted ground shadow has area, unlike a straight baseline stroke',
    ).toBeGreaterThan(SYMBOL_DESIGN_SIZE / 4);
    const shadowWidth =
      Math.max(...shadow.map((q) => q.x)) - Math.min(...shadow.map((q) => q.x));
    const shadowHeight =
      Math.max(...shadow.map((q) => q.y)) - Math.min(...shadow.map((q) => q.y));
    expect(shadowWidth).toBeGreaterThan(shadowHeight * 3);
    expect(shadowWidth).toBeLessThanOrEqual(right - left + 4);
    const monochromeMask = (kind: 'bush' | 'cloud' | 'desert-bush') => {
      const shapes = flattened(symbolEntry(kind)!.art);
      return grid.map((q) => filledAt(shapes, q) !== null);
    };
    const shrub = monochromeMask('bush');
    for (const kind of ['cloud', 'desert-bush'] as const) {
      const other = monochromeMask(kind);
      expect(
        shrub.filter((paint, i) => paint !== other[i]).length,
        `silhouette differs from ${kind} independently of colour`,
      ).toBeGreaterThan(SYMBOL_DESIGN_SIZE);
    }
    expect(symbolThumbnail(entry).every((path) => path.d.length > 0)).toBe(
      true,
    );
  });
});

describe('CL2 Bush palette and placed theme contract', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [EditorStore],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 256, height: 256 }));
    store.selectTool('place-symbol');
  });
  afterEach(() => {
    fixture.destroy();
    TestBed.resetTestingModule();
  });
  async function settle() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('CL2 Trees places Bush at the chosen scale and keeps preview and placed theme colours', async () => {
    const entry = symbolEntry('bush')!;
    expect(entry.label).toBe('Bush');
    expect(
      SYMBOL_CATEGORIES.find((category) => category.label === 'Trees')!.kinds,
    ).toContain('bush');
    await settle();
    const root: HTMLElement = fixture.nativeElement;
    const trees = Array.from(
      root.querySelectorAll<HTMLButtonElement>('button'),
    ).find((button) => button.textContent?.trim() === 'Trees');
    expect(trees).toBeDefined();
    trees!.click();
    await settle();
    const bush = root.querySelector<HTMLButtonElement>(
      '[role="radio"][aria-label="Bush"]',
    );
    expect(bush).not.toBeNull();
    bush!.click();
    store.setSymbolScale(1.75);
    store.placeSymbol({ x: 120, y: 140 });
    expect(store.project.symbols).toEqual([
      { kind: 'bush', x: 120, y: 140, scale: 1.75 },
    ]);
    for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
      store.setTheme(theme);
      await settle();
      const preview = Array.from(bush!.querySelectorAll('svg path'));
      expect(preview.map((path) => path.getAttribute('fill'))).toEqual(
        symbolThumbnail(entry).map((path) => path.fill),
      );
      expect(preview.map((path) => path.getAttribute('stroke'))).toEqual(
        symbolThumbnail(entry).map((path) => path.stroke),
      );
      const writer = new SvgDocumentWriter(256, 256, 'Bush');
      drawSymbol(
        new SvgRecordingContext(
          writer,
          () => null,
          () => null,
        ),
        store.project.symbols[0],
        theme,
      );
      const xml = new DOMParser().parseFromString(
        writer.finish().join(''),
        'image/svg+xml',
      );
      const paths = Array.from(xml.querySelectorAll('path'));
      expect(paths.length).toBeGreaterThan(0);
      const fills = paths
        .map((path) => path.getAttribute('fill'))
        .filter((fill) => fill && fill !== 'none');
      if (theme === 'parchment') {
        expect(fills.length).toBeGreaterThan(0);
        for (const fill of fills) {
          expect(fill).toMatch(/^#[0-9a-f]{6}$/i);
          const [r, g, b] = [1, 3, 5].map((start) =>
            parseInt(fill!.slice(start, start + 2), 16),
          );
          expect(r >= g && g > b, `Bush paper or sepia fill ${fill}`).toBe(
            true,
          );
          expect(r - b).toBeLessThan(112);
        }
        expect(
          fills.some((fill) => parseInt(fill!.slice(1, 3), 16) > 180),
        ).toBe(true);
      } else {
        for (const shape of entry.art.filter((shape) => shape.fill))
          expect(fills).toContain(themeSymbolColor(theme, shape.fill!));
      }
      expect(
        paths.some(
          (path) =>
            path.getAttribute('stroke') === themeSymbolColor(theme, INK),
        ),
      ).toBe(true);
      const matrix = paths[0]
        .getAttribute('transform')!
        .match(/[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi)!
        .map(Number);
      expect(matrix[0]).toBe(1.75);
      expect(matrix[3]).toBe(1.75);
      expect(matrix[4] + (SYMBOL_DESIGN_SIZE / 2) * 1.75).toBe(120);
      expect(matrix[5] + (SYMBOL_DESIGN_SIZE / 2) * 1.75).toBe(140);
    }
  });
});
