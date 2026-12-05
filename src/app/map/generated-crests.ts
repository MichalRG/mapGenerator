import { CREST_HALF_HEIGHT, CREST_HALF_WIDTH, CREST_KINDS, type CrestKind } from './crests';
import type { PlacedLabel } from './labels';
import { createPrng, hash2 } from './prng';
import { SYMBOL_DESIGN_SIZE, type PlacedSymbol } from './symbols';
import type { WorldSettlementSite } from './world-settlements';

/**
 * Generated crests (options.crests): one built-in crest next to each of the 3 to 6 largest settlements
 * of a World map, each a different crest, offset to the upper right of the settlement drawing and clear
 * of the settlement names where possible. Pure TypeScript: no DOM, Angular, Konva or Worker globals.
 * Uses its own PRNG stream, so it never changes any other generated output.
 */

export const CREST_SALT = 96;
/** The scale of a generated crest: a 28 x 34 unit shield beside a town. */
export const GENERATED_CREST_SCALE = 0.7;
export const MIN_GENERATED_CRESTS = 3;
export const MAX_GENERATED_CRESTS = 6;
/** Units kept between a crest and the map edge. */
const EDGE = 4;
const TIER_RANK: Readonly<Record<WorldSettlementSite['tier'], number>> = { capital: 0, large: 1, medium: 2, small: 3 };
/** Cities and castle towns come first among settlements of one tier. */
const CITY_KINDS: ReadonlySet<string> = new Set(['cathedral-city', 'castle-town', 'city', 'walled-town']);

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
