import { BiomeCode, TerrainCode } from '../map/catalog';
import { createMapProject } from '../map/map-project';
import { checkGenerationResult } from './generation-result';

/** A1 AC15: generator output stays built-in only; it can never carry an icon reference. */

const project = createMapProject({ width: 64, height: 48 });

function resultWith(symbols: unknown[]): Record<string, unknown> {
  return {
    columns: project.columns,
    rows: project.rows,
    terrain: new Uint8Array(project.columns * project.rows).fill(TerrainCode.Sea),
    biome: new Uint8Array(project.columns * project.rows).fill(BiomeCode.None),
    symbols,
  };
}

describe('checkGenerationResult and custom symbols', () => {
  it('accepts built-in decorations and rebuilds them with exactly kind, x, y and scale', () => {
    const checked = checkGenerationResult(resultWith([{ kind: 'conifer', x: 10, y: 20, scale: 1, asset: 'icon-1' }]), project);
    expect(checked).not.toBeNull();
    expect(checked?.symbols.length).toBe(1);
    expect(Object.keys(checked?.symbols[0] ?? {}).sort()).toEqual(['kind', 'scale', 'x', 'y']);
  });

  it('rejects a result that holds a custom symbol', () => {
    expect(checkGenerationResult(resultWith([{ kind: 'custom', asset: 'icon-1', x: 10, y: 20, scale: 1 }]), project)).toBeNull();
    expect(checkGenerationResult(resultWith([{ asset: 'icon-1', x: 10, y: 20, scale: 1 }]), project)).toBeNull();
  });
});
