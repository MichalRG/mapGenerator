import { DEFAULT_TOOL_ID, SYMBOL_TOOLS, TOOLS } from './tools';

describe('SYMBOL_TOOLS', () => {
  it('lists Place symbol, Select symbol and Erase symbol in this order', () => {
    expect(SYMBOL_TOOLS).toEqual([
      { id: 'place-symbol', label: 'Place symbol', group: 'symbol', brush: null },
      { id: 'select-symbol', label: 'Select symbol', group: 'symbol', brush: null },
      { id: 'erase-symbol', label: 'Erase symbol', group: 'symbol', brush: null },
    ]);
  });

  it('has ids that differ from every TOOLS id', () => {
    const toolIds = new Set<string>(TOOLS.map((t) => t.id));
    for (const tool of SYMBOL_TOOLS) {
      expect(toolIds.has(tool.id), tool.id).toBe(false);
    }
    expect(new Set(SYMBOL_TOOLS.map((t) => t.id)).size).toBe(SYMBOL_TOOLS.length);
  });

  it('has labels that differ from every TOOLS label', () => {
    const labels = new Set(TOOLS.map((t) => t.label));
    for (const tool of SYMBOL_TOOLS) {
      expect(labels.has(tool.label), tool.label).toBe(false);
    }
  });

  it('leaves TOOLS with its 12 entries in the original order', () => {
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
    expect(TOOLS.every((t) => t.group !== 'symbol')).toBe(true);
  });

  it('keeps land as the default tool', () => {
    expect(DEFAULT_TOOL_ID).toBe('land');
  });
});
