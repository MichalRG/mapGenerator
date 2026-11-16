import { ALL_TOOLS, DEFAULT_TOOL_ID, PATH_TOOLS, SYMBOL_TOOLS, TOOLS } from './tools';

describe('PATH_TOOLS', () => {
  it('lists Draw path, Select path and Erase path exactly, in that order', () => {
    expect(PATH_TOOLS).toEqual([
      { id: 'draw-path', label: 'Draw path', group: 'path', brush: null },
      { id: 'select-path', label: 'Select path', group: 'path', brush: null },
      { id: 'erase-path', label: 'Erase path', group: 'path', brush: null },
    ]);
  });

  it('is part of ALL_TOOLS after TOOLS and SYMBOL_TOOLS, in order', () => {
    expect(ALL_TOOLS).toEqual([...TOOLS, ...SYMBOL_TOOLS, ...PATH_TOOLS]);
    expect(ALL_TOOLS.length).toBe(TOOLS.length + SYMBOL_TOOLS.length + PATH_TOOLS.length);
    expect(ALL_TOOLS.slice(-3).map((t) => t.id)).toEqual(['draw-path', 'select-path', 'erase-path']);
  });

  it('leaves TOOLS, SYMBOL_TOOLS and the default tool unchanged when path tools exist', () => {
    expect(PATH_TOOLS.length).toBe(3);
    expect(TOOLS.map((t) => t.id)).toEqual([
      'pan',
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
    expect(TOOLS.map((t) => t.group)).toEqual([
      'view',
      'terrain',
      'terrain',
      'terrain',
      'biome',
      'biome',
      'biome',
      'biome',
      'biome',
      'biome',
      'biome',
    ]);
    expect(SYMBOL_TOOLS).toEqual([
      { id: 'place-symbol', label: 'Place symbol', group: 'symbol', brush: null },
      { id: 'select-symbol', label: 'Select symbol', group: 'symbol', brush: null },
      { id: 'erase-symbol', label: 'Erase symbol', group: 'symbol', brush: null },
    ]);
    expect(DEFAULT_TOOL_ID).toBe('land');
  });

  it('uses ids and labels that differ from every other tool', () => {
    const others = [...TOOLS, ...SYMBOL_TOOLS];
    expect(PATH_TOOLS.length).toBeGreaterThan(0);
    for (const tool of PATH_TOOLS) {
      expect(others.some((o) => o.id === tool.id), tool.id).toBe(false);
      expect(others.some((o) => o.label === tool.label), tool.label).toBe(false);
    }
    expect(new Set(ALL_TOOLS.map((t) => t.id)).size).toBe(ALL_TOOLS.length);
    expect(new Set(ALL_TOOLS.map((t) => t.label)).size).toBe(ALL_TOOLS.length);
  });

  it('gives every path tool the path group and no brush', () => {
    expect(PATH_TOOLS.length).toBe(3);
    for (const tool of PATH_TOOLS) {
      expect(tool.group).toBe('path');
      expect(tool.brush).toBeNull();
    }
    expect(ALL_TOOLS.filter((t) => t.group === 'path').map((t) => t.id)).toEqual(
      PATH_TOOLS.map((t) => t.id),
    );
  });
});
