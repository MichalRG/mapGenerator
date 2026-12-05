import { TerrainCode } from './catalog';
import type { Point } from './coordinates';
import { CREST_HALF_HEIGHT, CREST_HALF_WIDTH, CREST_KINDS, type CrestKind } from './crests';
import type { PlacedLabel } from './labels';
import { CELL_SIZE } from './map-project';
import { MAX_REGIONS } from './regions';
import { createPrng, hash2 } from './prng';
import { SYMBOL_DESIGN_SIZE, type PlacedSymbol } from './symbols';
import type { WorldSettlementSite } from './world-settlements';

/**
 * Generated crests (options.crests). 'cities': one built-in crest next to each of the 3 to 6 largest
 * settlements of a World map, each a different crest, offset to the upper right of the settlement drawing
 * and clear of the settlement names where possible. 'regions': one crest at the visual centre of each kept
 * region (anchors measured by the editor) or, without regions, of each large landmass. Pure TypeScript:
 * no DOM, Angular, Konva or Worker globals. Uses its own PRNG streams, so it never changes any other
 * generated output.
 */

export const CREST_SALT = 96;
/** The scale of a generated crest: a 28 x 34 unit shield beside a town. */
export const GENERATED_CREST_SCALE = 0.7;
export const MIN_GENERATED_CRESTS = 3;
export const MAX_GENERATED_CRESTS = 6;
/** Units kept between a crest and the map edge. */
const EDGE = 4;
/** At most this many region anchors in one request (one per region). */
export const MAX_REGION_ANCHORS = MAX_REGIONS;
/** A landmass gets a crest when it holds at least this share of the map's Land cells. */
export const LANDMASS_CREST_MIN_SHARE = 0.02;
export const MAX_LANDMASS_CRESTS = 10;
const TIER_RANK: Readonly<Record<WorldSettlementSite['tier'], number>> = { capital: 0, large: 1, medium: 2, small: 3 };
/** Cities and castle towns come first among settlements of one tier. */
const CITY_KINDS: ReadonlySet<string> = new Set(['cathedral-city', 'castle-town', 'city', 'walled-town', 'iso-city']);

interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** The rough ink box of a straight label: its text run centred on its anchor. */
function labelBox(label: PlacedLabel): Box {
  const width = label.text.length * (label.size * 0.56 + label.letterSpacing);
  const height = label.size * 1.1;
  return { left: label.x - width / 2, top: label.y - height / 2, right: label.x + width / 2, bottom: label.y + height / 2 };
}

function overlaps(a: Box, b: Box): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * The crests for the settlements (sites[i] is drawn by settlements[i]); [] when there is none. Labels are
 * the settlement names the crests should keep clear of.
 */
export function placeCrests(
  seed: number,
  map: { readonly width: number; readonly height: number },
  sites: readonly WorldSettlementSite[],
  settlements: readonly PlacedSymbol[],
  labels: readonly PlacedLabel[],
): PlacedSymbol[] {
  const count = Math.min(sites.length, settlements.length);
  if (count === 0) return [];
  const prng = createPrng(hash2(seed, CREST_SALT, 0));
  const wanted = MIN_GENERATED_CRESTS + Math.floor(prng.next() * (MAX_GENERATED_CRESTS - MIN_GENERATED_CRESTS + 1));
  const kinds: CrestKind[] = [...CREST_KINDS];
  for (let i = kinds.length - 1; i > 0; i--) {
    const j = prng.nextUint32() % (i + 1);
    [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
  }
  const ranked = Array.from({ length: count }, (_, i) => i).sort((a, b) =>
    TIER_RANK[sites[a].tier] - TIER_RANK[sites[b].tier] ||
    Number(!CITY_KINDS.has(settlements[a].kind)) - Number(!CITY_KINDS.has(settlements[b].kind)) || a - b);
  const halfWidth = CREST_HALF_WIDTH * GENERATED_CREST_SCALE;
  const halfHeight = CREST_HALF_HEIGHT * GENERATED_CREST_SCALE;
  const blocked: Box[] = labels.map(labelBox);
  const crests: PlacedSymbol[] = [];
  for (const index of ranked.slice(0, wanted)) {
    const town = settlements[index];
    const reach = (SYMBOL_DESIGN_SIZE / 2) * town.scale * 0.6;
    const dx = reach + halfWidth, dy = reach + halfHeight * 0.6;
    const candidates: [number, number][] = [[dx, -dy], [-dx, -dy], [dx + 2, 0], [-dx - 2, 0]];
    let chosen: [number, number] | null = null;
    const boxAt = (x: number, y: number): Box => ({ left: x - halfWidth, top: y - halfHeight, right: x + halfWidth, bottom: y + halfHeight });
    for (const [ox, oy] of candidates) {
      const x = town.x + ox, y = town.y + oy;
      const box = boxAt(x, y);
      if (box.left < EDGE || box.top < EDGE || box.right > map.width - EDGE || box.bottom > map.height - EDGE) continue;
      if (blocked.some((other) => overlaps(box, other))) continue;
      chosen = [x, y];
      blocked.push(box);
      break;
    }
    if (!chosen) {
      // No clear spot on the map: the first candidate kept on the map that covers no earlier crest or
      // name, else the upper right kept on the map.
      const kept = candidates.map(([ox, oy]): [number, number] => [
        Math.min(map.width - EDGE - halfWidth, Math.max(EDGE + halfWidth, town.x + ox)),
        Math.min(map.height - EDGE - halfHeight, Math.max(EDGE + halfHeight, town.y + oy)),
      ]);
      chosen = kept.find(([x, y]) => !blocked.some((other) => overlaps(boxAt(x, y), other))) ?? kept[0];
      blocked.push(boxAt(chosen[0], chosen[1]));
    }
    const x = Math.min(map.width, Math.max(0, chosen[0])), y = Math.min(map.height, Math.max(0, chosen[1]));
    crests.push({ kind: kinds[crests.length], x: round2(x), y: round2(y), scale: GENERATED_CREST_SCALE });
  }
  return crests;
}

/** A region's crest anchor: its visual centre and the radius of the circle around it inside the region. */
export interface RegionAnchor extends Point {
  readonly r: number;
}

/**
 * True for a list of at most MAX_REGION_ANCHORS plain { x, y, r } anchors with finite coordinates and a
 * finite radius r >= 0 (the region anchors an editor sends with a generation request).
 */
export function validRegionAnchors(value: unknown): value is readonly RegionAnchor[] {
  if (!Array.isArray(value) || value.length > MAX_REGION_ANCHORS) return false;
  return value.every((point: unknown) => {
    if (typeof point !== 'object' || point === null || Array.isArray(point)) return false;
    const keys = Reflect.ownKeys(point);
    if (keys.length !== 3 || !keys.includes('x') || !keys.includes('y') || !keys.includes('r')) return false;
    const { x, y, r } = point as Record<string, unknown>;
    return typeof x === 'number' && Number.isFinite(x) && typeof y === 'number' && Number.isFinite(y) &&
      typeof r === 'number' && Number.isFinite(r) && r >= 0;
  });
}

export interface LandmassCrestGrid {
  readonly columns: number;
  readonly rows: number;
  readonly terrain: Uint8Array;
}

interface LandmassAnchor extends Point {
  /** The connected Land area (component label) the anchor lies in. */
  readonly area: number;
}

/**
 * The visual centres of the connected Land areas (4-neighbour) holding at least LANDMASS_CREST_MIN_SHARE
 * of the Land, largest first (earlier first cell on a tie), at most MAX_LANDMASS_CRESTS: the Land cell
 * farthest from any non-Land cell or the map frame, the one nearest the middle of those on a tie.
 */
function landmassAnchors(grid: LandmassCrestGrid): { anchors: LandmassAnchor[]; areas: Int32Array } {
  const { columns, rows, terrain } = grid;
  const cells = columns * rows;
  const areas = new Int32Array(cells).fill(-1);
  const distance = new Int32Array(cells).fill(-1);
  const queue = new Int32Array(cells);
  const sizes: number[] = [];
  const firsts: number[] = [];
  let land = 0;
  const neighbours = (i: number, visit: (j: number) => void): void => {
    const c = i % columns;
    if (c > 0) visit(i - 1);
    if (c < columns - 1) visit(i + 1);
    if (i >= columns) visit(i - columns);
    if (i + columns < cells) visit(i + columns);
  };
  for (let start = 0; start < cells; start++) {
    if (terrain[start] !== TerrainCode.Land || areas[start] >= 0) continue;
    const label = sizes.length;
    let head = 0, tail = 0;
    areas[start] = label;
    queue[tail++] = start;
    while (head < tail) {
      neighbours(queue[head++], (j) => {
        if (terrain[j] === TerrainCode.Land && areas[j] < 0) {
          areas[j] = label;
          queue[tail++] = j;
        }
      });
    }
    sizes.push(tail);
    firsts.push(start);
    land += tail;
  }
  // Distance (in 4-neighbour steps) from every Land cell to the nearest non-Land cell or the frame.
  let head = 0, tail = 0;
  for (let i = 0; i < cells; i++) {
    if (areas[i] < 0) continue;
    const c = i % columns, r = (i - c) / columns;
    let edge = c === 0 || r === 0 || c === columns - 1 || r === rows - 1;
    if (!edge) neighbours(i, (j) => { if (areas[j] < 0) edge = true; });
    if (edge) {
      distance[i] = 0;
      queue[tail++] = i;
    }
  }
  while (head < tail) {
    const i = queue[head++];
    neighbours(i, (j) => {
      if (areas[j] >= 0 && distance[j] < 0) {
        distance[j] = distance[i] + 1;
        queue[tail++] = j;
      }
    });
  }
  const chosen = sizes.map((size, label) => label)
    .filter((label) => sizes[label] >= land * LANDMASS_CREST_MIN_SHARE)
    .sort((a, b) => sizes[b] - sizes[a] || firsts[a] - firsts[b])
    .slice(0, MAX_LANDMASS_CRESTS);
  const best = new Int32Array(sizes.length).fill(-1);
  for (let i = 0; i < cells; i++) if (areas[i] >= 0) best[areas[i]] = Math.max(best[areas[i]], distance[i]);
  const sumX = new Float64Array(sizes.length), sumY = new Float64Array(sizes.length), count = new Int32Array(sizes.length);
  for (let i = 0; i < cells; i++) {
    const label = areas[i];
    if (label < 0 || distance[i] !== best[label]) continue;
    sumX[label] += i % columns;
    sumY[label] += Math.floor(i / columns);
    count[label]++;
  }
  const pick = new Int32Array(sizes.length).fill(-1);
  const pickDistance = new Float64Array(sizes.length).fill(Infinity);
  for (let i = 0; i < cells; i++) {
    const label = areas[i];
    if (label < 0 || distance[i] !== best[label]) continue;
    const dx = i % columns - sumX[label] / count[label], dy = Math.floor(i / columns) - sumY[label] / count[label];
    const d = dx * dx + dy * dy;
    if (d < pickDistance[label]) {
      pickDistance[label] = d;
      pick[label] = i;
    }
  }
  const anchors = chosen.map((label) => {
    const i = pick[label], c = i % columns;
    return { x: (c + 0.5) * CELL_SIZE, y: ((i - c) / columns + 0.5) * CELL_SIZE, area: label };
  });
  return { anchors, areas };
}

/**
 * The 'regions' crests: one per region anchor (the visual centres of the regions kept by the
 * generation), or, with no anchor, one per large landmass of the grid. Each crest is a different
 * built-in crest (the ten cycle in a seed-shuffled order past ten), at GENERATED_CREST_SCALE, moved
 * off the settlement names and drawings and the earlier crests where a nearby spot is clear (on the
 * same landmass for landmass crests; for region crests only so far that the crest stays within the
 * anchor's inscribed radius r, so it stays inside its region), and kept on the map.
 */
export function placeRegionCrests(
  seed: number,
  map: { readonly width: number; readonly height: number },
  grid: LandmassCrestGrid,
  regionAnchors: readonly RegionAnchor[] | undefined,
  settlements: readonly PlacedSymbol[],
  labels: readonly PlacedLabel[],
): PlacedSymbol[] {
  const landmass = regionAnchors?.length ? null : landmassAnchors(grid);
  const anchors: readonly (Point & { readonly area?: number; readonly r?: number })[] = landmass ? landmass.anchors : regionAnchors ?? [];
  if (anchors.length === 0) return [];
  const prng = createPrng(hash2(seed, CREST_SALT, 1));
  const kinds: CrestKind[] = [...CREST_KINDS];
  for (let i = kinds.length - 1; i > 0; i--) {
    const j = prng.nextUint32() % (i + 1);
    [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
  }
  const halfWidth = CREST_HALF_WIDTH * GENERATED_CREST_SCALE;
  const halfHeight = CREST_HALF_HEIGHT * GENERATED_CREST_SCALE;
  const boxAt = (x: number, y: number): Box => ({ left: x - halfWidth, top: y - halfHeight, right: x + halfWidth, bottom: y + halfHeight });
  const names: Box[] = labels.map(labelBox);
  const towns: Box[] = settlements.map((town) => {
    const reach = (SYMBOL_DESIGN_SIZE / 2) * town.scale * 0.6;
    return { left: town.x - reach, top: town.y - reach, right: town.x + reach, bottom: town.y + reach };
  });
  const placed: Box[] = [];
  const keep = (value: number, size: number, half: number): number =>
    size <= 2 * (EDGE + half) ? size / 2 : Math.min(size - EDGE - half, Math.max(EDGE + half, value));
  const stepX = 2 * halfWidth + 4, stepY = 2 * halfHeight + 4;
  const offsets: readonly [number, number][] = [
    [0, 0], [0, -stepY], [0, stepY], [stepX, 0], [-stepX, 0],
    [stepX, -stepY], [-stepX, -stepY], [stepX, stepY], [-stepX, stepY],
  ];
  const crests: PlacedSymbol[] = [];
  for (const anchor of anchors) {
    const ax = keep(anchor.x, map.width, halfWidth), ay = keep(anchor.y, map.height, halfHeight);
    const onArea = (x: number, y: number): boolean => {
      if (!landmass || anchor.area === undefined) return true;
      const c = Math.floor(x / CELL_SIZE), r = Math.floor(y / CELL_SIZE);
      if (c < 0 || r < 0 || c >= grid.columns || r >= grid.rows) return false;
      return landmass.areas[r * grid.columns + c] === anchor.area;
    };
    // A region crest moves only as far as its whole box stays within the region's inscribed circle.
    const fits = ([ox, oy]: readonly [number, number]): boolean => anchor.r === undefined ||
      (ox === 0 && oy === 0) || Math.hypot(ox, oy) + Math.max(halfWidth, halfHeight) <= anchor.r;
    const candidates = offsets.filter(fits).map(([ox, oy]): [number, number] => [ax + ox, ay + oy]).filter(([x, y]) => {
      const box = boxAt(x, y);
      return box.left >= EDGE && box.top >= EDGE && box.right <= map.width - EDGE && box.bottom <= map.height - EDGE && onArea(x, y);
    });
    const clear = (blocked: readonly Box[]) => ([x, y]: [number, number]): boolean =>
      !blocked.some((other) => overlaps(boxAt(x, y), other));
    const chosen = candidates.find(clear([...names, ...towns, ...placed]))
      ?? candidates.find(clear([...names, ...placed]))
      ?? candidates.find(clear(placed))
      ?? [ax, ay] as [number, number];
    placed.push(boxAt(chosen[0], chosen[1]));
    const x = Math.min(map.width, Math.max(0, chosen[0])), y = Math.min(map.height, Math.max(0, chosen[1]));
    crests.push({ kind: kinds[crests.length % kinds.length], x: round2(x), y: round2(y), scale: GENERATED_CREST_SCALE });
  }
  return crests;
}
