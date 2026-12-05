import type { MapLayer } from '../map/layers';
import { ALL_TOOLS, toolLockLayers, type ToolId } from './tools';

/**
 * toolLockLayers (P1 LAYERS L2; the spec the L2 plan named and L3 adds): the layers whose lock can
 * block a tool. The expectation table is keyed by tool id, so a new tool must be added here too.
 */
const EXPECTED: Record<ToolId | 'draw-region' | 'select-region', MapLayer[]> = {
  pan: [],
  land: ['land', 'water'],
  water: ['land', 'water'],
  sea: ['land', 'water'],
  grass: ['land'],
  sand: ['land'],
  rocks: ['land'],
  forest: ['land'],
  snow: ['land'],
  swamp: ['land'],
  hills: ['land'],
  wilds: ['land'],
  'place-symbol': ['symbols'],
  'select-symbol': ['symbols'],
  'erase-symbol': ['symbols'],
  'draw-path': ['paths'],
  'select-path': ['paths'],
  'erase-path': ['paths'],
  'draw-region': ['regions' as unknown as MapLayer],
  'select-region': ['regions' as unknown as MapLayer],
  'add-label': ['labels'],
  'select-label': ['labels'],
  'erase-label': ['labels'],
  measure: [],
  resource: ['resources'],
  crest: ['crests'],
};

describe('toolLockLayers', () => {
  it('has an expectation for every tool and for no other id', () => {
    expect(ALL_TOOLS.map((t) => t.id).sort()).toEqual(Object.keys(EXPECTED).sort());
  });

  for (const tool of ALL_TOOLS) {
    it(`gives ${JSON.stringify(EXPECTED[tool.id])} for the ${tool.id} tool`, () => {
      expect(toolLockLayers(tool)).toEqual(EXPECTED[tool.id]);
    });
  }

  it('returns a fresh array on every call', () => {
    for (const tool of ALL_TOOLS) {
      const first = toolLockLayers(tool);
      const second = toolLockLayers(tool);
      expect(first, tool.id).not.toBe(second);
      first.push('water');
      expect(toolLockLayers(tool), `${tool.id} unaffected`).toEqual(EXPECTED[tool.id]);
    }
  });
});
