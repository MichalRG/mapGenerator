import { createMapProject } from '../map/map-project';
import { handleGenerationRequest } from './generation-protocol';
import { checkGenerationResult } from './generation-result';

describe('3D World generation result', () => {
  it('accepts 3D settlements as the generated settlements', () => {
    const size = { width: 1024, height: 768 };
    const response = handleGenerationRequest({
      id: 1, ...size,
      options: { seed: 1234, style: 'continents', landAmount: 0.4, decorate: true, generator: 'world', treeStyle: '3d', settlementStyle: '3d' },
    });
    if (!response.ok) throw new Error(response.error);
    const { id: _id, ok: _ok, ...result } = response;
    const checked = checkGenerationResult(result, createMapProject(size));
    expect(checked).not.toBeNull();
    const settlements = checked!.symbols.slice(0, checked!.settlementCount);
    expect(settlements.length).toBeGreaterThan(0);
    for (const symbol of settlements) expect(symbol.kind).toMatch(/^iso-(hamlet|village|town|city|castle|port)$/);
    expect(checked!.symbols.some((symbol) => symbol.kind.startsWith('iso-') && symbol.kind.match(/conifer|deciduous/))).toBe(true);
  });
});

describe('Symbols 3D generation result', () => {
  it('accepts every 3D kind the Symbols 3D switch produces, settlements included', () => {
    const size = { width: 1024, height: 768 };
    for (const options of [
      { seed: 1234, style: 'continents', landAmount: 0.4, decorate: true, generator: 'world', seaCreatures: true, resources: 'some', crests: 'cities', symbols3d: true },
      { seed: 7, style: 'archipelago', landAmount: 0.4, decorate: true, symbols3d: true },
    ] as const) {
      const response = handleGenerationRequest({ id: 1, ...size, options });
      if (!response.ok) throw new Error(response.error);
      const { id: _id, ok: _ok, ...result } = response;
      const checked = checkGenerationResult(result, createMapProject(size));
      expect(checked).not.toBeNull();
      expect(checked!.symbols.some((symbol) => symbol.kind.startsWith('iso-'))).toBe(true);
    }
  });
});
