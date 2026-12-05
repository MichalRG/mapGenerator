import { ALL_TOOLS, DEFAULT_TOOL_ID, LABEL_TOOLS, PATH_TOOLS, REGION_TOOLS, RESOURCE_TOOLS, SYMBOL_TOOLS, TOOLS, WILDS_TOOLS } from './tools';

/** Group values are compared through string casts, so this file never depends on the widened union. */
const groupOf = (t: { group: unknown }): string => t.group as string;

describe('LABEL_TOOLS', () => {
  it('lists Add label, Select label and Erase label in the label group, in that order', () => {
    expect(LABEL_TOOLS).toEqual([
      { id: 'add-label', label: 'Add label', group: 'label', brush: null },
      { id: 'select-label', label: 'Select label', group: 'label', brush: null },
      { id: 'erase-label', label: 'Erase label', group: 'label', brush: null },
    ]);
  });

  it('appends LABEL_TOOLS after TOOLS, WILDS_TOOLS, SYMBOL_TOOLS, PATH_TOOLS and REGION_TOOLS in ALL_TOOLS', () => {
    expect(ALL_TOOLS).toEqual([...TOOLS, ...WILDS_TOOLS, ...SYMBOL_TOOLS, ...PATH_TOOLS, ...REGION_TOOLS, ...LABEL_TOOLS, ...RESOURCE_TOOLS]);
    expect(ALL_TOOLS.length).toBe(TOOLS.length + WILDS_TOOLS.length + SYMBOL_TOOLS.length + PATH_TOOLS.length + REGION_TOOLS.length + 3 + RESOURCE_TOOLS.length);
  });

  it('keeps ids and labels unique across ALL_TOOLS including the label tools', () => {
    expect(ALL_TOOLS.some((t) => t.id === ('add-label' as string))).toBe(true);
    expect(new Set(ALL_TOOLS.map((t) => t.id)).size).toBe(ALL_TOOLS.length);
    expect(new Set(ALL_TOOLS.map((t) => t.label)).size).toBe(ALL_TOOLS.length);
  });

  it('lists exactly the three label ids when ALL_TOOLS is filtered by the label group', () => {
    expect(ALL_TOOLS.filter((t) => groupOf(t) === 'label').map((t) => t.id)).toEqual([
      'add-label',
      'select-label',
      'erase-label',
    ]);
  });

  it('gives every label tool a null brush', () => {
    expect(LABEL_TOOLS.length).toBe(3);
    for (const tool of LABEL_TOOLS) {
      expect(tool.brush).toBeNull();
    }
  });

  // Guards: these hold at base and must keep holding.
  it('keeps the label group out of TOOLS, SYMBOL_TOOLS and PATH_TOOLS', () => {
    for (const tool of [...TOOLS, ...SYMBOL_TOOLS, ...PATH_TOOLS]) {
      expect(groupOf(tool)).not.toBe('label');
    }
  });

  it('keeps TOOLS, SYMBOL_TOOLS, PATH_TOOLS and the default tool unchanged', () => {
    expect(DEFAULT_TOOL_ID).toBe('land');
    expect(TOOLS.map((t) => t.id)).toEqual([
      'pan',
      'measure',
      'land',
      'water',
      'sea',
      'grass',
      'sand',
      'rocks',
      'forest',
      'snow',
      'swamp',
      'hills',
    ]);
    expect(SYMBOL_TOOLS.map((t) => t.id)).toEqual(['place-symbol', 'select-symbol', 'erase-symbol']);
    expect(PATH_TOOLS.map((t) => t.id)).toEqual(['draw-path', 'select-path', 'erase-path']);
  });
});
