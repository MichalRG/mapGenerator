import { TestBed } from '@angular/core/testing';
import {
  labelBounds,
  labelOutline,
  hitTestLabel,
  type LabelLayoutMetrics,
} from './label-geometry';
import { LABEL_HIT_TOLERANCE_PX, type PlacedLabel } from './labels';
import { createMapProject } from './map-project';
import { EditorStore } from '../editor/editor-store';
import { labelFontMetrics } from '../editor/label-fonts';

type BackgroundLabel = PlacedLabel & { background?: string };
function label(extra: Partial<BackgroundLabel> = {}): BackgroundLabel {
  return {
    text: 'Wi',
    x: 256,
    y: 200,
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
const measured: LabelLayoutMetrics = {
  width: 70,
  left: 45,
  right: 32,
  ascent: 20,
  descent: 8,
  advances: [55, 15],
  overhang: 10,
  baselineOffset: 6,
};

describe('K1 banner interaction envelope', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('K1 banner bounds outline and topmost hits include padded ends with screen-space tolerance', () => {
    for (const background of ['ribbon', 'scroll', 'plaque'] as const) {
      const entry = label({ background });
      const text = labelBounds(label(), measured);
      const bounds = labelBounds(entry, measured);
      expect(bounds.left).toBeLessThan(text.left);
      expect(bounds.left + bounds.width).toBeGreaterThan(
        text.left + text.width,
      );
      const point = { x: (bounds.left + text.left) / 2, y: entry.y };
      for (const scale of [0.5, 1, 4]) {
        const pad = LABEL_HIT_TOLERANCE_PX / scale;
        const outline = labelOutline(entry, pad, measured);
        expect(Math.min(...outline.map((p) => p.x))).toBeLessThanOrEqual(
          bounds.left,
        );
        expect(Math.max(...outline.map((p) => p.x))).toBeGreaterThanOrEqual(
          bounds.left + bounds.width,
        );
        expect(Math.min(...outline.map((p) => p.y))).toBeLessThanOrEqual(
          bounds.top,
        );
        expect(Math.max(...outline.map((p) => p.y))).toBeGreaterThanOrEqual(
          bounds.top + bounds.height,
        );
        expect(
          hitTestLabel([entry, { ...entry }], point, scale, () => measured),
        ).toBe(1);
        const near = { x: bounds.left - pad / 2, y: entry.y };
        const far = { x: bounds.left - pad * 2, y: entry.y };
        expect(hitTestLabel([entry], near, scale, () => measured)).toBe(0);
        expect(hitTestLabel([entry], far, scale, () => measured)).toBe(-1);
      }
    }
  });

  it('K1 Select and Erase reach banner ends while hidden and locked labels retain their restrictions', () => {
    const context: Partial<CanvasRenderingContext2D> = {
      measureText: () =>
        ({
          width: measured.width,
          actualBoundingBoxLeft: measured.left,
          actualBoundingBoxRight: measured.right,
          actualBoundingBoxAscent: measured.ascent,
          actualBoundingBoxDescent: measured.descent,
          alphabeticBaseline: -measured.baselineOffset,
        }) as TextMetrics,
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () => context as CanvasRenderingContext2D,
    );
    TestBed.configureTestingModule({ providers: [EditorStore] });
    const store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 512, height: 512 }));
    const entry = label({ background: 'ribbon' });
    const metrics = labelFontMetrics(entry);
    const text = labelBounds(label(), metrics);
    const bounds = labelBounds(entry, metrics);
    expect(bounds.left).toBeLessThan(text.left);
    const end = { x: (bounds.left + text.left) / 2, y: entry.y };
    store.project.labels.push(entry, { ...entry, text: entry.text });
    store.selectTool('select-label');
    store.selectLabelAt(end);
    store.endLabelDrag();
    expect(store.selectedLabelIndex()).toBe(1);
    store.setLayerVisible('labels', false);
    store.selectLabelAt(end);
    expect(store.selectedLabelIndex()).toBe(-1);
    store.selectTool('erase-label');
    store.eraseLabelAt(end);
    expect(store.project.labels).toHaveLength(2);
    store.setLayerVisible('labels', true);
    store.setLayerLocked('labels', true);
    store.eraseLabelAt(end);
    expect(store.project.labels).toHaveLength(2);
    store.setLayerLocked('labels', false);
    store.eraseLabelAt(end);
    expect(store.project.labels).toHaveLength(1);
    store.undo();
    expect(store.project.labels[1]).toHaveProperty('background', 'ribbon');
  });
});
