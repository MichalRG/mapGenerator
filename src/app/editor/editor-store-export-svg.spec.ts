import { createMapProject } from '../map/map-project';
import { serializeProject } from '../map/project-file';
import { EditorStore } from './editor-store';

/**
 * The store contract of the SVG format (P1 EXPORT X3, AC3, AC4): setExportFormat('svg') is accepted,
 * every other unknown value leaves the choice alone, the choice survives Close, New and Open, is not an
 * undo step and is never saved, and choosing SVG changes none of the other remembered choices (quality,
 * scale, layout, tile size). New members are reached through a local interface and a cast.
 */

interface FormatShape {
  readonly exportFormat: () => unknown;
  readonly exportQuality: () => unknown;
  readonly exportScale: () => unknown;
  readonly exportLayout: () => unknown;
  readonly exportTileSize: () => unknown;
  readonly canUndo: () => boolean;
  setExportFormat(input: unknown): void;
  setExportQuality(input: unknown): void;
  setExportScale(input: unknown): void;
  setExportLayout(input: unknown): void;
  setExportTileSize(input: unknown): void;
  openExportDialog(): void;
  closeExportDialog(): void;
}

interface RememberedShape {
  format: unknown;
  quality: unknown;
  scale: unknown;
  layout: unknown;
  tileSize: unknown;
}

describe('EditorStore export format SVG', () => {
  let store: EditorStore;
  let s: FormatShape;

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 256, height: 192 }));
    s = store as unknown as FormatShape;
  });

  const remembered = (): RememberedShape => ({
    format: s.exportFormat(),
    quality: s.exportQuality(),
    scale: s.exportScale(),
    layout: s.exportLayout(),
    tileSize: s.exportTileSize(),
  });

  it('accepts svg and still accepts png and jpeg', () => {
    s.setExportFormat('svg');
    expect(s.exportFormat()).toBe('svg');
    s.setExportFormat('jpeg');
    expect(s.exportFormat()).toBe('jpeg');
    s.setExportFormat('svg');
    s.setExportFormat('png');
    expect(s.exportFormat()).toBe('png');
  });

  it('ignores look-alike and invalid input and keeps the chosen format', () => {
    s.setExportFormat('svg');
    expect(s.exportFormat()).toBe('svg');
    const bad: unknown[] = ['SVG', ' svg', 'svgz', 'image/svg+xml', '', 'constructor', '__proto__', 'toString', 1, null, undefined, {}, ['svg']];
    for (const input of bad) {
      s.setExportFormat(input);
      expect(s.exportFormat(), String(input)).toBe('svg');
    }
    s.setExportFormat('jpeg');
    for (const input of bad) {
      s.setExportFormat(input);
      expect(s.exportFormat(), String(input)).toBe('jpeg');
    }
  });

  it('remembers svg across closing the dialog, New and Open', () => {
    s.setExportFormat('svg');
    s.openExportDialog();
    s.closeExportDialog();
    expect(s.exportFormat()).toBe('svg');
    store.newProject();
    expect(s.exportFormat()).toBe('svg');
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    expect(s.exportFormat()).toBe('svg');
  });

  it('is not an undo step and is not saved: the file is the same whatever the format', () => {
    const before = serializeProject(store.project);
    const undoBefore = s.canUndo();
    s.setExportFormat('svg');
    // Anchor: the choice took effect, so what follows is about a real change of the format.
    expect(s.exportFormat()).toBe('svg');
    expect(s.canUndo()).toBe(undoBefore);
    expect(serializeProject(store.project)).toBe(before);
    s.setExportFormat('jpeg');
    expect(serializeProject(store.project)).toBe(before);
    // Anchor: the format really changed in between.
    expect(s.exportFormat()).toBe('jpeg');
  });

  it('keeps quality, scale, layout and tile size when svg is chosen and when png or jpeg is chosen again', () => {
    s.setExportFormat('jpeg');
    s.setExportQuality(0.7);
    s.setExportLayout('tiles');
    s.setExportScale(8);
    s.setExportTileSize(2048);
    const expected = { quality: 0.7, scale: 8, layout: 'tiles', tileSize: 2048 };
    const read = (): Omit<RememberedShape, 'format'> => {
      const r = remembered();
      return { quality: r.quality, scale: r.scale, layout: r.layout, tileSize: r.tileSize };
    };
    expect(read()).toEqual(expected);

    s.setExportFormat('svg');
    // Anchor: the choice took effect, so the following equality is about the other choices.
    expect(s.exportFormat()).toBe('svg');
    expect(read()).toEqual(expected);

    s.setExportFormat('png');
    expect(s.exportFormat()).toBe('png');
    expect(read()).toEqual(expected);
    s.setExportFormat('jpeg');
    expect(read()).toEqual(expected);
  });
});
