import { BiomeCode, TerrainCode } from './catalog';
import { withoutBiomeBorders, type BiomeBorders } from './biome-borders';
import { buildCoastline, type CoastlineGeometry } from './coastline';
import { drawCoastline, type CoastlineContext } from './coastline-render';
import { CELL_SIZE, createMapProject, type MapProject } from './map-project';

// P1 DEBT D5 (AC16): the canvas hides stale biome fills during a deferred stroke by drawing the
// geometry without them. The pure step must keep everything else, by reference.

type PathStep = { readonly moved: boolean };

function island(): MapProject {
  const p = createMapProject({ width: 64, height: 64 });
  for (let row = 3; row <= 12; row++) {
    for (let col = 3; col <= 12; col++) {
      p.terrain[row * p.columns + col] = TerrainCode.Land;
      p.biome[row * p.columns + col] = col < 8 ? BiomeCode.Forest : BiomeCode.Grass;
    }
  }
  expect(p.columns).toBe(64 / CELL_SIZE);
  return p;
}

const biomesOf = (g: CoastlineGeometry): BiomeBorders | undefined => (g as unknown as { biomes?: BiomeBorders }).biomes;

/** The number of fills whose path was built with moveTo (the biome fills; fringe fills use rect only). */
function ringFillCount(geometry: CoastlineGeometry): number {
  let step: PathStep = { moved: false };
  let count = 0;
  const target: Record<string, unknown> = {};
  const ctx = new Proxy(target, {
    get(_t, key): unknown {
      const name = String(key);
      return (): void => {
        if (name === 'beginPath') step = { moved: false };
        if (name === 'moveTo') step = { moved: true };
        if (name === 'fill' && step.moved) count++;
      };
    },
    set: () => true,
  });
  drawCoastline(ctx as unknown as CoastlineContext, geometry, 'coloured');
  return count;
}

describe('withoutBiomeBorders', () => {
  it('keeps the contours, rings and fringe by reference and drops the biome borders', () => {
    const geometry = buildCoastline(island());
    expect(biomesOf(geometry)).toBeDefined();
    const plain = withoutBiomeBorders(geometry);
    expect(plain.width).toBe(geometry.width);
    expect(plain.height).toBe(geometry.height);
    expect(plain.contours).toBe(geometry.contours);
    expect(plain.fillRings).toBe(geometry.fillRings);
    expect(plain.fringe).toBe(geometry.fringe);
    expect(biomesOf(plain)).toBeUndefined();
    // The input is untouched.
    expect(biomesOf(geometry)).toBeDefined();
  });

  it('draws no biome fill where the original geometry draws one', () => {
    const geometry = buildCoastline(island());
    expect(ringFillCount(geometry)).toBeGreaterThan(0);
    expect(ringFillCount(withoutBiomeBorders(geometry))).toBe(0);
  });
});
