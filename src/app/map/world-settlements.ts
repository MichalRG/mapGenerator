import { BiomeCode, TerrainCode } from './catalog';
import type { Point } from './coordinates';
import type { SettlementDensity, SettlementStyle } from './generation-options';
import { buildRiverBand, buildRiverEstuaryBand } from './path-geometry';
import type { GeneratedRiver } from './paths';
import { createPrng, hash2 } from './prng';
import type { PlacedSymbol, SymbolKind } from './symbols';
import type { PlacedLabel } from './labels';
import { buildSettlementLabels } from './world-settlement-names';
import {
  referenceSettlementNameBounds,
  type SettlementNameBounds,
} from './world-settlement-name-runs';

export interface WorldSettlementGrid {
  width: number;
  height: number;
  columns: number;
  rows: number;
  cellSize: number;
  terrain: Uint8Array;
  biome: Uint8Array;
  elevation: Uint16Array;
  wetness: Uint16Array;
  temperature: Uint16Array;
  beachLevel: number;
  rivers: readonly GeneratedRiver[];
  riverCells?: Uint8Array;
  settlementMargin?: number;
  excludedSettlementCells?: Uint8Array;
}

export interface WorldSettlementSite extends Point {
  tier: 'capital' | 'large' | 'medium' | 'small';
  coastal: boolean;
}

export const SETTLEMENT_CLEARANCE = 24;

export function planWorldSettlements(
  seed: number,
  grid: WorldSettlementGrid,
  density: SettlementDensity,
  nameBounds: readonly SettlementNameBounds[] = referenceSettlementNameBounds(
    seed,
  ),
): { sites: WorldSettlementSite[]; labels: PlacedLabel[] } {
  if (density === 'none') return { sites: [], labels: [] };
  const excluded = new Set<number>();
  const available = (p: Point): boolean => {
    if (
      excluded.has(
        Math.floor(p.y / grid.cellSize) * grid.columns +
          Math.floor(p.x / grid.cellSize),
      )
    )
      return false;
    return nameBounds.some((ink) => {
      const x = Math.max(-ink.left, Math.min(grid.width - ink.right, p.x));
      const y = Math.max(-ink.top, Math.min(grid.height - ink.bottom, p.y));
      return (
        ink.right - ink.left <= grid.width &&
        ink.bottom - ink.top <= grid.height &&
        Math.hypot(x - p.x, y - p.y) < 128
      );
    });
  };
  const select = settlementSelector(seed, grid);
  for (let target = settlementTarget(seed, density); target > 0; target--) {
    excluded.clear();
    for (let repair = 0; repair < 24; repair++) {
      const sites = select(target, available);
      if (!sites.length) break;
      const labels = buildSettlementLabels(seed, sites, grid, nameBounds);
      if (labels.length === sites.length) return { sites, labels };
      const blocked = sites[labels.length];
      excluded.add(
        Math.floor(blocked.y / grid.cellSize) * grid.columns +
          Math.floor(blocked.x / grid.cellSize),
      );
    }
  }
  return { sites: [], labels: [] };
}

export function buildWorldSettlements(
  seed: number,
  grid: WorldSettlementGrid,
  density: SettlementDensity,
): WorldSettlementSite[] {
  if (density === 'none') return [];
  return settlementSelector(seed, grid)(settlementTarget(seed, density));
}

function settlementTarget(seed: number, density: SettlementDensity): number {
  if (density === 'none') return 0;
  const random = createPrng(hash2(seed, 41, 0));
  const ranges = { few: [3, 6], some: [6, 12], many: [12, 20] } as const;
  const [low, high] = ranges[density];
  return low + Math.floor(random.next() * (high - low + 1));
}

function settlementSelector(
  seed: number,
  grid: WorldSettlementGrid,
): (
  target: number,
  available?: (p: Point) => boolean,
) => WorldSettlementSite[] {
  const spacing = Math.max(32, Math.min(grid.width, grid.height) * 0.055);
  const bucketSize = spacing / 2;
  const bucketColumns = Math.ceil(grid.width / bucketSize);
  const scores = new Float32Array(grid.terrain.length).fill(-1);
  const coastal = new Uint8Array(grid.terrain.length);
  const waterOffsets = offsets(grid.cellSize, 12);
  const shores = new Uint16Array(grid.terrain.length);
  const waterFlags = new Uint8Array(grid.terrain.length);
  for (let offset = 0; offset < waterOffsets.length; offset++) {
    const [dc, dr, distance] = waterOffsets[offset];
    const firstColumn = Math.max(0, -dc),
      lastColumn = Math.min(grid.columns, grid.columns - dc);
    const shift = dr * grid.columns + dc;
    for (
      let row = Math.max(0, -dr);
      row < Math.min(grid.rows, grid.rows - dr);
      row++
    )
      for (
        let i = row * grid.columns + firstColumn;
        i < row * grid.columns + lastColumn;
        i++
      ) {
        if (grid.terrain[i] !== TerrainCode.Land) continue;
        const n = i + shift;
        if (grid.terrain[n] === TerrainCode.Sea) shores[i] = offset + 1;
        if (grid.terrain[n] === TerrainCode.Water || grid.riverCells?.[n])
          waterFlags[i] |= distance <= 8 ? 3 : 1;
      }
  }
  const riverAccess = riverFeatures(grid);
  let centreX = 0,
    centreY = 0,
    land = 0;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (let i = 0; i < grid.terrain.length; i++) {
    if (grid.terrain[i] !== TerrainCode.Land) continue;
    const p = anchor(grid, i);
    centreX += p.x;
    centreY += p.y;
    land++;
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  if (!land) return () => [];
  centreX /= land;
  centreY /= land;
  const capitalRanks = new Float32Array(grid.terrain.length).fill(-Infinity);
  const shorter = Math.min(grid.width, grid.height);
  const marginFits = (p: Point, margin: number): boolean =>
    Math.min(p.x, p.y, grid.width - p.x, grid.height - p.y) >= shorter * margin;
  const region = (p: Point): number =>
    Number(p.x >= (minX + maxX) / 2) + 2 * Number(p.y >= (minY + maxY) / 2);
  for (let i = 0; i < grid.terrain.length; i++) {
    const point = anchor(grid, i);
    if (
      grid.terrain[i] !== TerrainCode.Land ||
      grid.excludedSettlementCells?.[i] ||
      grid.riverCells?.[i] ||
      riverAccess.water[i] ||
      !marginFits(point, grid.settlementMargin ?? 0.04)
    )
      continue;
    const biome = grid.biome[i];
    if (
      biome === BiomeCode.Rocks ||
      biome === BiomeCode.Snow ||
      biome === BiomeCode.Swamp
    )
      continue;
    const column = i % grid.columns,
      row = Math.floor(i / grid.columns);
    let slope = 0;
    for (const n of [
      column ? i - 1 : -1,
      column + 1 < grid.columns ? i + 1 : -1,
      row ? i - grid.columns : -1,
      row + 1 < grid.rows ? i + grid.columns : -1,
    ]) {
      if (n >= 0 && grid.terrain[n] === TerrainCode.Land)
        slope = Math.max(
          slope,
          Math.abs(grid.elevation[n] - grid.elevation[i]),
        );
    }
    if (biome === BiomeCode.Hills && slope > 6000) continue;
    const sea = shores[i] !== 0,
      oasis = (waterFlags[i] & 2) !== 0,
      water = (waterFlags[i] & 1) !== 0;
    if (biome === BiomeCode.Sand && !sea && !(oasis && grid.wetness[i] >= 700))
      continue;
    coastal[i] = Number(sea);
    const p = anchor(grid, i);
    let shelter = false;
    if (sea) {
      const [dx, dy] = waterOffsets[shores[i] - 1];
      const length = Math.hypot(dx, dy);
      if (length) {
        const flank = 24 / Math.SQRT2 / length;
        shelter =
          landAt(grid, p.x + (dx - dy) * flank, p.y + (dy + dx) * flank) &&
          landAt(grid, p.x + (dx + dy) * flank, p.y + (dy - dx) * flank);
      }
    }
    const score =
      (sea ? 5 : 0) +
      (shelter ? 2 : 0) +
      (water ? 5 : 0) +
      riverAccess.access[i] +
      (biome === BiomeCode.Hills ? 1 : 2) +
      hash2(seed, i, 42) / 4294967296;
    scores[i] = score;
    const centrality = Math.max(
      0,
      1 - Math.hypot(p.x - centreX, p.y - centreY) / shorter,
    );
    const rank = score + centrality * 8 + riverAccess.major[i] * 3;
    if (marginFits(p, 0.06)) capitalRanks[i] = rank;
  }
  return (target, available = () => true) => {
    const buckets = new Map<number, Candidate>();
    const eligible = new Uint8Array(scores.length);
    let capital: Candidate | undefined;
    let capitalScore = -Infinity;
    for (let i = 0; i < scores.length; i++) {
      if (scores[i] < 0) continue;
      const p = anchor(grid, i);
      if (!available(p)) continue;
      eligible[i] = 1;
      const candidate = { ...p, index: i, score: scores[i] };
      const bucket =
        Math.floor(p.y / bucketSize) * bucketColumns +
        Math.floor(p.x / bucketSize);
      const previous = buckets.get(bucket);
      if (!previous || candidate.score > previous.score)
        buckets.set(bucket, candidate);
      if (capitalRanks[i] > capitalScore) {
        capital = candidate;
        capitalScore = capitalRanks[i];
      }
    }
    if (!capital) return [];
    const selected: Candidate[] = [capital];
    const occupancy = [0, 0, 0, 0];
    occupancy[region(capital)]++;
    const cap = Math.ceil(target / 2);
    const fits = (p: Point): boolean =>
      selected.every(
        (other) => (p.x - other.x) ** 2 + (p.y - other.y) ** 2 >= spacing ** 2,
      );
    const candidates = [...buckets.values()].sort(
      (a, b) => b.score - a.score || a.index - b.index,
    );
    for (const p of candidates) {
      if (selected.length === target) break;
      if (fits(p) && occupancy[region(p)] < cap) {
        selected.push(p);
        occupancy[region(p)]++;
      }
    }
    // A bucket winner can be too close while another cell in the same bucket still fits.
    while (selected.length < target) {
      let best: Candidate | undefined;
      let excess: Candidate | undefined;
      for (let i = 0; i < scores.length; i++) {
        if (!eligible[i]) continue;
        const p = anchor(grid, i);
        if (!fits(p)) continue;
        const candidate = { x: p.x, y: p.y, index: i, score: scores[i] };
        if (occupancy[region(p)] < cap) {
          if (!best || candidate.score > best.score) best = candidate;
        } else if (
          !excess ||
          occupancy[region(p)] < occupancy[region(excess)] ||
          (occupancy[region(p)] === occupancy[region(excess)] &&
            candidate.score > excess.score)
        )
          excess = candidate;
      }
      best ??= excess;
      if (!best) break;
      selected.push(best);
      occupancy[region(best)]++;
    }
    const attainableCap = Math.ceil(selected.length / 2);
    for (let repair = 0; repair < selected.length; repair++) {
      const crowded = occupancy.findIndex((count) => count > attainableCap);
      if (crowded < 0) break;
      let remove = selected.length - 1;
      while (remove > 0 && region(selected[remove]) !== crowded) remove--;
      if (!remove) break;
      let alternative: Candidate | undefined;
      for (let i = 0; i < scores.length; i++) {
        if (!eligible[i] || (alternative && scores[i] <= alternative.score))
          continue;
        const p = anchor(grid, i);
        if (
          occupancy[region(p)] >= attainableCap ||
          selected.some(
            (other, j) =>
              j !== remove &&
              (p.x - other.x) ** 2 + (p.y - other.y) ** 2 < spacing ** 2,
          )
        )
          continue;
        alternative = { x: p.x, y: p.y, index: i, score: scores[i] };
      }
      if (!alternative) break;
      occupancy[crowded]--;
      occupancy[region(alternative)]++;
      selected[remove] = alternative;
    }
    const remaining = selected.length - 1;
    const large = Math.floor(remaining / 5),
      substantial = Math.ceil(remaining / 2);
    return selected.map((p, i) => ({
      x: p.x,
      y: p.y,
      coastal: coastal[p.index] === 1,
      tier:
        i === 0
          ? 'capital'
          : i <= large
            ? 'large'
            : i <= substantial
              ? 'medium'
              : 'small',
    }));
  };
}

export function materializeWorldSettlements(
  seed: number,
  sites: readonly WorldSettlementSite[],
  style: SettlementStyle,
): PlacedSymbol[] {
  const random = createPrng(hash2(seed, 43, 0));
  const scales = { capital: 1.6, large: 1.3, medium: 1, small: 0.75 };
  const markers = {
    capital: 'star-circle',
    large: 'ringed-dot',
    medium: 'big-dot',
    small: 'dot',
  } as const;
  const pictures: Record<WorldSettlementSite['tier'], readonly SymbolKind[]> = {
    capital: ['cathedral-city', 'castle-town'],
    large: ['cathedral-city', 'castle-town'],
    medium: ['market-town', 'walled-town', 'town'],
    small: ['village', 'hamlet', 'manor'],
  };
  return sites.map((site) => {
    const kinds: readonly SymbolKind[] =
      site.coastal && site.tier !== 'capital'
        ? ['harbour-town', 'port']
        : pictures[site.tier];
    const variant = Math.floor(random.next() * kinds.length);
    return {
      kind: style === 'markers' ? markers[site.tier] : style === '3d' ? isoSettlementKind(kinds[variant]) : kinds[variant],
      x: site.x,
      y: site.y,
      scale: scales[site.tier],
    };
  });
}

/** The 3D settlement kind standing for an illustrated settlement or fortification kind, by its size class. */
export const ISO_SETTLEMENT_OF: Readonly<Partial<Record<SymbolKind, SymbolKind>>> = {
  hamlet: 'iso-hamlet',
  camp: 'iso-hamlet',
  village: 'iso-village',
  town: 'iso-town',
  'market-town': 'iso-town',
  'walled-town': 'iso-town',
  manor: 'iso-town',
  city: 'iso-city',
  'cathedral-city': 'iso-city',
  'castle-town': 'iso-city',
  castle: 'iso-castle',
  bastion: 'iso-castle',
  port: 'iso-port',
  'harbour-town': 'iso-port',
};

function isoSettlementKind(kind: SymbolKind): SymbolKind {
  return ISO_SETTLEMENT_OF[kind] ?? kind;
}

export function clearSettlementDecorations(
  symbols: readonly PlacedSymbol[],
  sites: readonly Point[],
): PlacedSymbol[] {
  return symbols.filter(
    (symbol) =>
      !CLEARABLE.has(symbol.kind) ||
      sites.every(
        (site) =>
          (symbol.x - site.x) ** 2 + (symbol.y - site.y) ** 2 >=
          SETTLEMENT_CLEARANCE ** 2,
      ),
  );
}

interface Candidate extends Point {
  index: number;
  score: number;
}

const CLEARABLE = new Set<string>([
  'conifer',
  'deciduous',
  'conifer-group',
  'deciduous-group',
  'flat-conifer',
  'flat-conifer-group',
  'flat-deciduous',
  'flat-deciduous-group',
  'iso-conifer',
  'iso-conifer-group',
  'iso-deciduous',
  'iso-deciduous-group',
  'dead-tree',
  'jungle-tree',
  'palm-tree',
  'mountain',
  'mountain-trio',
  'mountain-range',
  'snowy-peak',
  'hill',
  'blended-peak',
  'blended-range',
  'foothills',
  'shaded-peak',
  'shaded-range',
  'sketched-peak',
  'sketched-range',
  'sketched-ridge',
  'iso-peak',
  'iso-snowy-peak',
  'iso-range',
  'iso-hill',
  'iso-foothills',
  'iso-peak-outlined',
  'iso-snowy-peak-outlined',
  'iso-range-outlined',
  'iso-hill-outlined',
  'iso-foothills-outlined',
]);

function anchor(grid: WorldSettlementGrid, index: number): Point {
  const x = (index % grid.columns) * grid.cellSize,
    y = Math.floor(index / grid.columns) * grid.cellSize;
  return {
    x: (x + Math.min(x + grid.cellSize, grid.width)) / 2,
    y: (y + Math.min(y + grid.cellSize, grid.height)) / 2,
  };
}

function landAt(grid: WorldSettlementGrid, x: number, y: number): boolean {
  return (
    x >= 0 &&
    y >= 0 &&
    x < grid.width &&
    y < grid.height &&
    grid.terrain[
      Math.floor(y / grid.cellSize) * grid.columns +
        Math.floor(x / grid.cellSize)
    ] === TerrainCode.Land
  );
}

function offsets(cellSize: number, radius: number): [number, number, number][] {
  const result: [number, number, number][] = [];
  for (
    let dr = -Math.ceil(radius / cellSize);
    dr <= Math.ceil(radius / cellSize);
    dr++
  )
    for (
      let dc = -Math.ceil(radius / cellSize);
      dc <= Math.ceil(radius / cellSize);
      dc++
    ) {
      const distance = Math.hypot(dc, dr) * cellSize;
      if (distance <= radius) result.push([dc, dr, distance]);
    }
  return result;
}

function riverFeatures(grid: WorldSettlementGrid): {
  access: Uint8Array;
  major: Uint8Array;
  water: Uint8Array;
} {
  const access = new Uint8Array(grid.terrain.length),
    major = new Uint8Array(grid.terrain.length),
    water = new Uint8Array(grid.terrain.length);
  const ends = new Map<string, number>();
  for (const river of grid.rivers) {
    const p = river.points[river.points.length - 1],
      key = `${p.x},${p.y}`;
    ends.set(key, (ends.get(key) ?? 0) + 1);
  }
  function mark(p: Point, bonus: number, isMajor: boolean): void {
    const c = Math.floor(p.x / grid.cellSize),
      r = Math.floor(p.y / grid.cellSize);
    for (const [dc, dr] of offsets(grid.cellSize, 12)) {
      const x = c + dc,
        y = r + dr;
      if (x < 0 || y < 0 || x >= grid.columns || y >= grid.rows) continue;
      const i = y * grid.columns + x;
      access[i] = Math.max(access[i], bonus);
      if (isMajor) major[i] = 1;
    }
  }
  for (const river of grid.rivers) {
    const band = buildRiverBand(river);
    const estuary = buildRiverEstuaryBand(river, grid);
    const rings = [
      ...(band?.water ?? []),
      ...(estuary?.water ?? []),
      ...(estuary?.cover.flatMap((cover) => cover.rings) ?? []),
    ];
    // Only test cell anchors inside each component's bounds, not every cell against every river.
    for (const ring of rings) {
      let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity;
      for (const p of ring) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      }
      const firstColumn = Math.max(0, Math.floor(minX / grid.cellSize)),
        lastColumn = Math.min(
          grid.columns - 1,
          Math.floor(maxX / grid.cellSize),
        ),
        firstRow = Math.max(0, Math.floor(minY / grid.cellSize)),
        lastRow = Math.min(grid.rows - 1, Math.floor(maxY / grid.cellSize));
      for (let r = firstRow; r <= lastRow; r++)
        for (let c = firstColumn; c <= lastColumn; c++) {
          const index = r * grid.columns + c;
          if (water[index] || grid.terrain[index] !== TerrainCode.Land)
            continue;
          const p = anchor(grid, index);
          let winding = 0;
          for (let j = 0; j < ring.length; j++) {
            const a = ring[j],
              b = ring[(j + 1) % ring.length];
            const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
            if (
              cross === 0 &&
              p.x >= Math.min(a.x, b.x) &&
              p.x <= Math.max(a.x, b.x) &&
              p.y >= Math.min(a.y, b.y) &&
              p.y <= Math.max(a.y, b.y)
            ) {
              water[index] = 1;
              break;
            }
            if (a.y <= p.y && b.y > p.y && cross > 0) winding++;
            if (a.y > p.y && b.y <= p.y && cross < 0) winding--;
          }
          if (winding !== 0) water[index] = 1;
        }
    }
    const end = river.points[river.points.length - 1];
    const endCell =
      Math.floor(end.y / grid.cellSize) * grid.columns +
      Math.floor(end.x / grid.cellSize);
    const mouth = grid.terrain[endCell] !== TerrainCode.Land;
    const isMajor = mouth && river.width >= 4;
    for (let i = 1; i < river.points.length; i++) {
      const a = river.points[i - 1],
        b = river.points[i];
      const steps = Math.max(
        1,
        Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / grid.cellSize),
      );
      for (let k = 0; k <= steps; k++)
        mark(
          {
            x: a.x + ((b.x - a.x) * k) / steps,
            y: a.y + ((b.y - a.y) * k) / steps,
          },
          2,
          isMajor,
        );
    }
    if (mouth) mark(end, 4, isMajor);
    for (const p of river.points)
      if (ends.has(`${p.x},${p.y}`) && p !== end) mark(p, 5, isMajor);
  }
  return { access, major, water };
}
