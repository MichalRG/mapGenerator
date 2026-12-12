import { BiomeCode, TerrainCode } from './catalog';
import {
  buildWorldClimateFields,
  type WorldClimateFields,
} from './world-climate-fields';
import {
  worldClimateCellTargets,
  type ClimateAreaCount,
  type WorldClimateOptions,
} from './world-climate-options';
import { WORLD_MOUNTAIN_MIN } from './world-relief';

export interface WorldClimateGrid {
  readonly columns: number;
  readonly rows: number;
  readonly terrain: Uint8Array;
  readonly elevation: Uint16Array;
  readonly biome: Uint8Array;
}

export function assignWorldClimateBiomes(
  seed: number,
  grid: WorldClimateGrid,
  options: WorldClimateOptions,
  climateFields?: WorldClimateFields,
): void {
  const { terrain, biome } = grid;
  const eligible = new Uint8Array(terrain.length);
  let cells = 0;
  for (let i = 0; i < terrain.length; i++) {
    if (terrain[i] !== TerrainCode.Land) biome[i] = BiomeCode.None;
    else if (biome[i] === BiomeCode.None) {
      eligible[i] = 1;
      cells++;
    }
  }
  if (!cells) return;
  const targets = worldClimateCellTargets(options, cells);
  const coldNorth = options.coldNorth ?? options.climatePreset === 'cold';
  const fields =
    climateFields ?? buildWorldClimateFields(seed, grid, coldNorth);
  const ridgeSnow =
    (options.climatePreset ?? 'temperate') === 'temperate' && !coldNorth;
  const zoned = options.climatePreset === 'zoned';
  const grow = new ClimatePatchGrowth(grid, eligible, fields, zoned);
  grow.assign(BiomeCode.Snow, targets.snow, zoned ? 2 : 3, ridgeSnow);
  grow.assign(
    BiomeCode.Swamp,
    targets.swamp,
    areaCount(options.swampAreas),
    false,
  );
  grow.assign(
    BiomeCode.Sand,
    targets.desert,
    areaCount(options.desertAreas),
    false,
  );
  grow.assign(BiomeCode.Forest, targets.forest, 6, false);
  for (let i = 0; i < terrain.length; i++) {
    if (eligible[i] && biome[i] === BiomeCode.None) biome[i] = BiomeCode.Grass;
  }
  grow.absorbIsolatedPlains(ridgeSnow);
}

function areaCount(value: ClimateAreaCount = 'some'): number {
  return value === 'none' ? 0 : value === 'few' ? 1 : value === 'many' ? 6 : 3;
}

const PRIORITIES = 16384;

class ClimatePatchGrowth {
  private readonly region: Uint8Array;
  private readonly queued: Uint8Array;
  private readonly next: Int32Array;
  private readonly heads = new Int32Array(PRIORITIES);
  private readonly scores: Int16Array;
  private readonly shorter: number;
  private readonly neighbours = new Int32Array(4);

  constructor(
    private readonly grid: WorldClimateGrid,
    private readonly eligible: Uint8Array,
    private readonly fields: WorldClimateFields,
    private readonly zoned: boolean,
  ) {
    this.region = new Uint8Array(eligible.length);
    this.queued = new Uint8Array(eligible.length);
    this.next = new Int32Array(eligible.length);
    this.scores = new Int16Array(eligible.length);
    this.shorter = Math.min(grid.columns, grid.rows);
  }

  assign(
    code: number,
    target: number,
    count: number,
    ridgeOnly: boolean,
  ): void {
    if (target < 4 || count === 0) return;
    const { biome, columns } = this.grid;
    this.region.fill(0);
    this.queued.fill(0);
    this.heads.fill(-1);
    for (let i = 0; i < this.eligible.length; i++) {
      this.scores[i] = this.suitability(i, code);
    }
    const seeds: number[] = [];
    const quotas: number[] = [];
    const placed: number[] = [];
    const separation = Math.max(3, Math.sqrt(target / count) * 0.8);
    for (let k = 0; k < Math.min(count, Math.floor(target / 4)); k++) {
      let best = -1;
      let bestScore = -Infinity;
      for (let i = 0; i < this.eligible.length; i++) {
        if (!this.available(i, ridgeOnly)) continue;
        const x = i % columns;
        const y = Math.floor(i / columns);
        let distance = Infinity;
        for (const previous of seeds) {
          const dx = x - (previous % columns);
          const dy = y - Math.floor(previous / columns);
          distance = Math.min(distance, dx * dx + dy * dy);
        }
        if (distance < separation * separation || !this.seedBlock(i, ridgeOnly))
          continue;
        const score = this.scores[i];
        if (score > bestScore) {
          best = i;
          bestScore = score;
        }
      }
      if (best < 0) break;
      seeds.push(best);
    }
    if (seeds.length === 0) return;
    for (let k = 0; k < seeds.length; k++) {
      quotas[k] =
        Math.floor(target / seeds.length) + Number(k < target % seeds.length);
      placed[k] = 0;
      const i = seeds[k];
      for (const j of [i, i + 1, i + columns, i + columns + 1]) {
        biome[j] = code;
        this.region[j] = k + 1;
        placed[k]++;
      }
    }
    let highest = -1;
    const enqueue = (i: number, owner: number): void => {
      if (!this.available(i, ridgeOnly) || this.queued[i]) return;
      const origin = seeds[owner - 1];
      const warp =
        (this.fields.variation[i] - this.fields.variation[origin]) / 1023;
      const dx =
        (i % columns) - (origin % columns) + warp * this.shorter * 0.12;
      const dy =
        Math.floor(i / columns) -
        Math.floor(origin / columns) +
        warp * this.shorter * 0.07;
      const compactness = Math.sqrt(dx * dx + dy * dy) / this.shorter;
      const priority = Math.max(
        0,
        Math.min(
          PRIORITIES - 1,
          Math.floor(4096 + this.scores[i] * 0.5 - compactness * 3500),
        ),
      );
      this.queued[i] = owner;
      this.next[i] = this.heads[priority];
      this.heads[priority] = i;
      highest = Math.max(highest, priority);
    };
    for (let k = 0; k < seeds.length; k++) {
      const i = seeds[k];
      for (const j of [i, i + 1, i + columns, i + columns + 1]) {
        const n = this.getNeighbours(j);
        for (let a = 0; a < n; a++) enqueue(this.neighbours[a], k + 1);
      }
    }
    let total = seeds.length * 4;
    // First distribute the quotas evenly. Then reuse stalled regions' share in regions with capacity.
    for (let pass = 0; pass < 2; pass++) {
      while (highest >= 0 && total < target) {
        const i = this.heads[highest];
        if (i < 0) {
          highest--;
          continue;
        }
        this.heads[highest] = this.next[i];
        const owner = this.queued[i];
        if (pass === 0 && placed[owner - 1] >= quotas[owner - 1]) continue;
        if (!this.available(i, ridgeOnly)) continue;
        const n = this.getNeighbours(i);
        let separated = true;
        for (let a = 0; a < n; a++) {
          const j = this.neighbours[a];
          if (
            code !== BiomeCode.Forest &&
            biome[j] === code &&
            this.region[j] !== owner
          )
            separated = false;
        }
        if (!separated) continue;
        biome[i] = code;
        this.region[i] = owner;
        placed[owner - 1]++;
        total++;
        for (let a = 0; a < n; a++) enqueue(this.neighbours[a], owner);
      }
      if (pass === 0 && total < target) {
        this.queued.fill(0);
        for (let i = 0; i < biome.length; i++) {
          if (biome[i] !== code || !this.region[i]) continue;
          const n = this.getNeighbours(i);
          for (let a = 0; a < n; a++)
            enqueue(this.neighbours[a], this.region[i]);
        }
      }
    }
  }

  absorbIsolatedPlains(ridgeOnly: boolean): void {
    const { biome } = this.grid;
    for (let i = 0; i < biome.length; i++) {
      if (!this.eligible[i] || biome[i] !== BiomeCode.Grass) continue;
      const n = this.getNeighbours(i);
      let plains = false;
      let replacement = BiomeCode.None as number;
      for (let a = 0; a < n; a++) {
        const j = this.neighbours[a];
        if (biome[j] === BiomeCode.Grass) plains = true;
        if (
          this.eligible[j] &&
          (biome[j] === BiomeCode.Forest ||
            (biome[j] === BiomeCode.Snow &&
              (!ridgeOnly || this.grid.elevation[i] >= WORLD_MOUNTAIN_MIN)))
        )
          replacement = biome[j];
      }
      if (!plains && replacement !== BiomeCode.None) biome[i] = replacement;
    }
  }

  private available(i: number, ridgeOnly: boolean): boolean {
    return (
      this.eligible[i] === 1 &&
      this.grid.biome[i] === BiomeCode.None &&
      (!ridgeOnly || this.grid.elevation[i] >= WORLD_MOUNTAIN_MIN)
    );
  }

  private seedBlock(i: number, ridgeOnly: boolean): boolean {
    const { columns } = this.grid;
    return (
      (i % columns) + 1 < columns &&
      i + columns + 1 < this.eligible.length &&
      this.available(i + 1, ridgeOnly) &&
      this.available(i + columns, ridgeOnly) &&
      this.available(i + columns + 1, ridgeOnly)
    );
  }

  private getNeighbours(i: number): number {
    const { columns } = this.grid;
    let n = 0;
    if (i % columns > 0) this.neighbours[n++] = i - 1;
    if ((i % columns) + 1 < columns) this.neighbours[n++] = i + 1;
    if (i >= columns) this.neighbours[n++] = i - columns;
    if (i + columns < this.eligible.length) this.neighbours[n++] = i + columns;
    return n;
  }

  private suitability(i: number, code: number): number {
    const {
      wetness,
      temperature,
      seaDistance,
      waterDistance,
      variation,
      rainShadow,
    } = this.fields;
    const height = this.grid.elevation[i] / 65535;
    const inland = Math.max(
      0,
      1 - waterDistance[i] / Math.max(4, this.shorter / 8),
    );
    const interior = Math.min(
      1,
      seaDistance[i] / Math.max(4, this.shorter / 8),
    );
    const rough = variation[i] * 4;
    const latitude = this.zoned ? Math.floor(i / this.grid.columns) / Math.max(1, this.grid.rows - 1) : 0;
    const north = this.zoned ? (1 - latitude) * 12500 : 0;
    const south = latitude * 12500;
    const middle = this.zoned ? Math.max(0, 1 - Math.abs(latitude - 0.44) * 2.5) * 9700 : 0;
    if (code === BiomeCode.Snow)
      return Math.floor(height * 1800 + (1023 - temperature[i]) * 3 + rough + north);
    if (code === BiomeCode.Sand)
      return Math.floor(
        (1023 - wetness[i]) * 2 +
          temperature[i] +
          interior * 1100 +
          rough -
          height * 1000 +
          rainShadow[i] * 3 + south,
      );
    if (code === BiomeCode.Swamp)
      return Math.floor(wetness[i] * 2 + inland * 1600 - height * 1600 + rough);
    const forestWater = Math.max(
      0,
      1 - waterDistance[i] / Math.max(4, this.shorter / 2),
    );
    return Math.floor(wetness[i] * 2 + forestWater * 6000 + rough + middle);
  }
}
