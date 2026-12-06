import { TerrainCode } from './catalog';
import { mapToCellIndex, type Point } from './coordinates';
import type { MapProject } from './map-project';
import {
  randomisePlacedSymbol,
  type SymbolRandomisation,
  type SymbolPlacementShade,
} from './symbol-placement';
import {
  isInsideMap,
  MAX_SYMBOLS,
  MAX_SYMBOL_SCALE,
  type PlacedSymbol,
} from './symbols';
import type { PersonSkin } from './person-skin';
import type { BeastSpecies } from './beast-species';

export interface SymbolScatterSettings extends SymbolRandomisation {
  kind: PlacedSymbol['kind'];
  asset?: string;
  scale: number;
  radius: number;
  density: number;
  onlyOnLand: boolean;
  placementShade?: Readonly<SymbolPlacementShade>;
  /** The skin tone of people placed (person-skin.ts); other kinds ignore it. */
  skin?: PersonSkin;
  /** The species of beasts placed (beast-species.ts); other kinds ignore it. */
  species?: BeastSpecies;
}

/** Retains unread speculative draws across run and stroke boundaries. */
export class ScatterRandomCursor {
  private readonly values: number[] = [];
  private position = 0;

  constructor(private readonly source: () => number) {}

  readonly next = (): number => {
    if (this.position === this.values.length) this.values.push(this.source());
    return this.values[this.position++];
  };

  checkpoint(): number {
    return this.position;
  }

  rewind(position: number): void {
    this.position = position;
  }

  commit(): void {
    this.values.splice(0, this.position);
    this.position = 0;
  }
}

export class SymbolScatterStroke {
  private readonly settings: SymbolScatterSettings;
  private readonly buckets = new Map<string, PlacedSymbol[]>();
  private count: number;
  private last: Point | null = null;
  private origin: Point | null = null;
  private direction: Point | null = null;
  private runLength = 0;
  private firstDistance = 0;
  private readonly random: ScatterRandomCursor;
  private readonly symbols: PlacedSymbol[] = [];
  private readonly dabs: {
    point: Point;
    randomStart: number;
    symbolStart: number;
  }[] = [];
  private replacement = 0;

  /** Offset into this stroke's records replaced by the latest returned batch. */
  get replaceFrom(): number {
    return this.replacement;
  }

  get committedLimit(): boolean {
    return this.atLimit && this.dabs.length === 0;
  }

  constructor(
    private readonly grid: MapProject,
    existingSymbols: readonly PlacedSymbol[],
    settings: SymbolScatterSettings,
    next: (() => number) | ScatterRandomCursor,
  ) {
    this.random =
      typeof next === 'function' ? new ScatterRandomCursor(next) : next;
    this.settings = { ...settings, ...(settings.placementShade ? { placementShade: { ...settings.placementShade } } : {}) };
    this.count = existingSymbols.length;
    for (const symbol of existingSymbols) this.index(symbol);
  }

  get atLimit(): boolean {
    return this.count >= MAX_SYMBOLS;
  }

  sampleTo(point: Point): PlacedSymbol[] {
    this.replacement = this.symbols.length;
    if (
      !point ||
      !Number.isFinite(point.x) ||
      !Number.isFinite(point.y) ||
      this.committedLimit
    )
      return [];
    if (!this.last) {
      this.last = { ...point };
      this.dab(point);
      this.random.commit();
      this.firstDistance = this.settings.radius;
      return this.symbols.slice(this.replacement);
    }
    const dx = point.x - this.last.x;
    const dy = point.y - this.last.y;
    const length = Math.hypot(dx, dy);
    if (length === 0) return [];
    const direction = { x: dx / length, y: dy / length };
    const straight =
      this.direction &&
      Math.abs(
        direction.x * this.direction.y - direction.y * this.direction.x,
      ) < 1e-10 &&
      direction.x * this.direction.x + direction.y * this.direction.y > 0;
    if (!straight) {
      if (this.direction) {
        const radius = this.settings.radius;
        const nextDistance =
          this.firstDistance +
          Math.max(
            0,
            Math.floor((this.runLength + 1e-9 - this.firstDistance) / radius) +
              1,
          ) *
            radius;
        this.firstDistance = nextDistance - this.runLength;
        this.commit();
        if (this.atLimit) return [];
      }
      this.origin = this.last;
      this.direction = direction;
      this.runLength = 0;
    }
    const origin = this.origin!;
    const runDx = point.x - origin.x;
    const runDy = point.y - origin.y;
    this.runLength = Math.hypot(runDx, runDy);
    // Reconstruct from the full run so a tiny first move cannot bias every later dab.
    const unit = { x: runDx / this.runLength, y: runDy / this.runLength };
    this.direction = unit;
    const radius = this.settings.radius;
    // Clip dab ordinals, not the path, so off-map travel preserves the sampling cadence.
    let low = 0;
    let high = this.runLength;
    for (const [value, delta, max] of [
      [origin.x, unit.x, this.grid.width],
      [origin.y, unit.y, this.grid.height],
    ]) {
      if (delta === 0) {
        if (value < -radius || value > max + radius) high = -1;
      } else {
        const a = (-radius - value) / delta;
        const b = (max + radius - value) / delta;
        low = Math.max(low, Math.min(a, b));
        high = Math.min(high, Math.max(a, b));
      }
    }
    let distance = this.firstDistance;
    if (low > distance)
      distance += Math.max(0, Math.ceil((low - distance) / radius)) * radius;
    let ordinal = 0;
    for (; distance <= high + 1e-9; distance += radius) {
      const centre = {
        x: stableCoordinate(origin.x + unit.x * distance),
        y: stableCoordinate(origin.y + unit.y * distance),
      };
      const previous = this.dabs[ordinal];
      if (
        previous &&
        previous.point.x === centre.x &&
        previous.point.y === centre.y
      ) {
        ordinal++;
        continue;
      }
      if (previous) this.rewindDab(ordinal);
      if (this.atLimit) break;
      this.dabs.push({
        point: centre,
        randomStart: this.random.checkpoint(),
        symbolStart: this.symbols.length,
      });
      this.dab(centre);
      ordinal++;
    }
    if (ordinal < this.dabs.length) this.rewindDab(ordinal);
    this.last = { ...point };
    return this.symbols.slice(this.replacement);
  }

  commit(): void {
    this.dabs.length = 0;
    this.random.commit();
  }

  private rewindDab(ordinal: number): void {
    const dab = this.dabs[ordinal];
    this.random.rewind(dab.randomStart);
    this.replacement = Math.min(this.replacement, dab.symbolStart);
    for (let i = this.symbols.length - 1; i >= dab.symbolStart; i--) {
      const symbol = this.symbols[i];
      const key = this.bucketKey(symbol);
      const bucket = this.buckets.get(key)!;
      bucket.splice(bucket.lastIndexOf(symbol), 1);
      if (!bucket.length) this.buckets.delete(key);
      this.count--;
    }
    this.symbols.length = dab.symbolStart;
    this.dabs.length = ordinal;
  }

  private dab(point: Point): void {
    const settings = this.settings;
    const target = Math.ceil(
      (settings.density * Math.PI * settings.radius ** 2) / 4096,
    );
    const attempts = Math.min(8 * target, 4096);
    let accepted = 0;
    for (
      let attempt = 0;
      attempt < attempts && accepted < target && !this.atLimit;
      attempt++
    ) {
      const radius = Math.sqrt(this.random.next()) * settings.radius;
      const angle = this.random.next() * 2 * Math.PI;
      const base: PlacedSymbol = {
        kind: settings.kind,
        ...(settings.asset ? { asset: settings.asset } : {}),
        x: point.x + Math.cos(angle) * radius,
        y: point.y + Math.sin(angle) * radius,
        scale: settings.scale,
      };
      if (!isInsideMap(this.grid, base)) continue;
      if (
        settings.onlyOnLand &&
        this.grid.terrain[mapToCellIndex(this.grid, base.x, base.y)] !==
          TerrainCode.Land
      )
        continue;
      const symbol = randomisePlacedSymbol(base, settings, this.random.next, settings.placementShade, settings.skin, settings.species);
      if (this.crowded(symbol)) continue;
      this.index(symbol);
      this.symbols.push(symbol);
      accepted++;
      this.count++;
    }
  }

  private index(symbol: PlacedSymbol): void {
    const key = this.bucketKey(symbol);
    const bucket = this.buckets.get(key);
    if (bucket) bucket.push(symbol);
    else this.buckets.set(key, [symbol]);
  }

  private bucketKey(symbol: PlacedSymbol): string {
    return `${Math.floor(symbol.x / BUCKET_SIZE)},${Math.floor(symbol.y / BUCKET_SIZE)}`;
  }

  private crowded(symbol: PlacedSymbol): boolean {
    const bx = Math.floor(symbol.x / BUCKET_SIZE);
    const by = Math.floor(symbol.y / BUCKET_SIZE);
    for (let y = by - 1; y <= by + 1; y++) {
      for (let x = bx - 1; x <= bx + 1; x++) {
        for (const other of this.buckets.get(`${x},${y}`) ?? []) {
          const dx = symbol.x - other.x;
          const dy = symbol.y - other.y;
          if (dx * dx + dy * dy < (8 * (symbol.scale + other.scale)) ** 2)
            return true;
        }
      }
    }
    return false;
  }
}

const BUCKET_SIZE = 16 * MAX_SYMBOL_SCALE;

// Normalize dab centres to a millionth of a map unit, after full-precision geometry.
function stableCoordinate(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}
