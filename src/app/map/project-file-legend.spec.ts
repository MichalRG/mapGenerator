import { LABEL_FONTS, MAX_LABEL_TEXT_LENGTH, type LabelFont } from './labels';
import {
  createMapProject,
  MAX_MAP_DIMENSION,
  type MapProject,
} from './map-project';
import { parseProjectFile, serializeProject } from './project-file';
import { SYMBOL_CATEGORIES } from './symbol-categories';
import type { SymbolKind } from './symbols';

interface LegendRecord {
  visible: boolean;
  style: 'aged' | 'torn' | 'double-frame';
  title: string;
  titleFont: LabelFont;
  x: number;
  y: number;
  width: number;
  height: number;
  entries: { kind: SymbolKind; label: string }[];
}
function legend(): LegendRecord {
  return {
    visible: true,
    style: 'aged',
    title: 'Ports & <Cities>',
    titleFont: 'serif',
    x: 12.5,
    y: 18.25,
    width: 320,
    height: 180,
    entries: [
      { kind: 'city', label: 'Cities' },
      { kind: 'city', label: 'Old cities' },
    ],
  };
}
function incoming(value: unknown): string {
  const file = JSON.parse(
    serializeProject(createMapProject({ width: 512, height: 256 })),
  );
  file.legend = value;
  return JSON.stringify(file);
}
function opened(text: string): MapProject & { legend?: LegendRecord } {
  const result = parseProjectFile(text);
  expect(result.ok, result.ok ? '' : result.error).toBe(true);
  if (!result.ok) throw new Error(result.error);
  return result.project;
}

describe('LG1 public project legend contract', () => {
  it('LG1 visible and hidden legends round-trip every field without changing file version', () => {
    for (const visible of [true, false]) {
      for (const style of ['aged', 'torn', 'double-frame']) {
        for (const titleFont of LABEL_FONTS) {
          const value = { ...legend(), visible, style, titleFont };
          const map = opened(incoming(value));
          expect(map.legend).toEqual(value);
          const saved = JSON.parse(serializeProject(map));
          expect(saved.legend).toEqual(value);
          expect(saved.version).toBe(3);
          expect(opened(JSON.stringify(saved)).legend).toEqual(value);
          expect(serializeProject(opened(JSON.stringify(saved)))).toBe(
            JSON.stringify(saved),
          );
        }
      }
    }
  });

  it('LG1 accepts built-in catalogue rows and boundary text and sizes independently of map size', () => {
    const kinds = SYMBOL_CATEGORIES.flatMap((category) => [...category.kinds]);
    for (const kind of kinds) {
      const value = {
        ...legend(),
        width: MAX_MAP_DIMENSION,
        height: MAX_MAP_DIMENSION,
        title: 'T'.repeat(MAX_LABEL_TEXT_LENGTH),
        entries: [{ kind, label: 'L'.repeat(MAX_LABEL_TEXT_LENGTH) }],
      };
      expect(opened(incoming(value)).legend).toEqual(value);
    }
    const value = {
      ...legend(),
      width: 0.5,
      height: 0.5,
      title: '\ud83d\ude00'.repeat(MAX_LABEL_TEXT_LENGTH / 2),
      entries: Array.from({ length: 50 }, () => ({
        kind: 'city' as const,
        label: 'Cities',
      })),
    };
    expect(opened(incoming(value)).legend).toEqual(value);
  });

  it('LG1 rejects malformed nested legend fields with specific field or indexed entry errors', () => {
    const invalid: { value: unknown; field: string }[] = [];
    for (const value of [null, false, 1, 'Legend', []])
      invalid.push({ value, field: 'legend' });
    for (const key of Object.keys(legend())) {
      const value: Record<string, unknown> = { ...legend() };
      delete value[key];
      invalid.push({ value, field: `legend.${key}` });
    }
    invalid.push({ value: { ...legend(), surprise: 1 }, field: 'legend' });
    for (const visible of [null, 0, 'true', {}])
      invalid.push({
        value: { ...legend(), visible },
        field: 'legend.visible',
      });
    for (const style of ['unknown', 'Aged', '__proto__', null])
      invalid.push({ value: { ...legend(), style }, field: 'legend.style' });
    for (const titleFont of ['unknown', 'Serif', null])
      invalid.push({
        value: { ...legend(), titleFont },
        field: 'legend.titleFont',
      });
    for (const key of ['x', 'y', 'width', 'height']) {
      for (const bad of [null, '20', {}, 1e100])
        invalid.push({
          value: { ...legend(), [key]: bad },
          field: `legend.${key}`,
        });
    }
    for (const key of ['width', 'height']) {
      for (const bad of [0, -1, MAX_MAP_DIMENSION + 0.5])
        invalid.push({
          value: { ...legend(), [key]: bad },
          field: `legend.${key}`,
        });
    }
    for (const text of [
      '',
      '   ',
      'line\nbreak',
      'line\rbreak',
      '\u0000',
      '\u007f',
      'x'.repeat(MAX_LABEL_TEXT_LENGTH + 1),
      '\ud83d\ude00'.repeat(MAX_LABEL_TEXT_LENGTH / 2 + 1),
      9,
      null,
    ]) {
      invalid.push({
        value: { ...legend(), title: text },
        field: 'legend.title',
      });
      invalid.push({
        value: {
          ...legend(),
          entries: [
            { kind: 'city', label: 'Valid' },
            { kind: 'city', label: text },
          ],
        },
        field: 'legend.entries[1].label',
      });
    }
    for (const entries of [
      null,
      {},
      'rows',
      Array.from({ length: 51 }, () => ({ kind: 'city', label: 'Cities' })),
    ]) {
      invalid.push({
        value: { ...legend(), entries },
        field: 'legend.entries',
      });
    }
    for (const row of [
      null,
      [],
      {},
      { label: 'City' },
      { kind: 'city' },
      { kind: 'city', label: 'City', asset: 'custom' },
    ]) {
      invalid.push({
        value: {
          ...legend(),
          entries: [{ kind: 'city', label: 'Valid' }, row],
        },
        field: 'legend.entries[1]',
      });
    }
    for (const kind of ['custom', 'unknown', '__proto__', 'City', null]) {
      invalid.push({
        value: { ...legend(), entries: [{ kind, label: 'Cities' }] },
        field: 'legend.entries[0].kind',
      });
    }
    for (const { value, field } of invalid) {
      const result = parseProjectFile(incoming(value));
      expect(result.ok, `${field}: ${JSON.stringify(value)}`).toBe(false);
      if (result.ok) throw new Error(`Accepted invalid ${field}`);
      expect(result.error, JSON.stringify(value)).toContain(field);
    }
  });

  it('LG1 absent legends retain established no-legend bytes and v3 or v4 selection', () => {
    for (const linear of [false, true]) {
      const map = createMapProject({ width: 64, height: 48 });
      if (linear)
        map.paths.push({
          kind: 'road',
          width: 4,
          geometry: 'linear',
          points: [
            { x: 1, y: 1 },
            { x: 30, y: 20 },
          ],
        });
      const before = serializeProject(map);
      const saved = JSON.parse(before);
      expect(saved.version).toBe(linear ? 4 : 3);
      expect(saved).not.toHaveProperty('legend');
      const restored = opened(before);
      expect(restored).not.toHaveProperty('legend');
      expect(serializeProject(restored)).toBe(before);
    }
  });
});
