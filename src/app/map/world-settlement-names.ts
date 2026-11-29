import type { PlacedLabel } from './labels';
import { createPrng, hash2 } from './prng';
import type { WorldSettlementSite } from './world-settlements';

export function buildSettlementLabels(
  seed: number,
  sites: readonly WorldSettlementSite[],
  size: { width: number; height: number },
): PlacedLabel[] {
  const random = createPrng(hash2(seed, 44, 0));
  return sites.map((site) => {
    const text =
      START[Math.floor(random.next() * START.length)] +
      MIDDLE[Math.floor(random.next() * MIDDLE.length)] +
      END[Math.floor(random.next() * END.length)];
    return {
      text,
      x: site.x,
      y: Math.min(size.height - 0.5, site.y + 26),
      size: site.tier === 'capital' ? 24 : site.tier === 'small' ? 14 : 18,
      font: 'serif',
      bold: site.tier === 'capital',
      italic: false,
      color: 'ink',
      halo: true,
      letterSpacing: 0,
    };
  });
}

const START = [
  'Ael',
  'Dun',
  'Thal',
  'Val',
  'Eld',
  'Mor',
  'Caer',
  'Nor',
  'Bel',
  'Syl',
  'Ar',
  'Fen',
];
const MIDDLE = ['o', 'a', 'en', 'ir', 'al', 'wyn', 'e', 'or'];
const END = [
  'ria',
  'mere',
  'haven',
  'hold',
  'ford',
  'wick',
  'dor',
  'dale',
  'mar',
  'ath',
];
