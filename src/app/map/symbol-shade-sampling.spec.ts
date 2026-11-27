import {
  randomisePlacedSymbol,
  type SymbolRandomisation,
} from './symbol-placement';
import type { PlacedSymbol } from './symbols';

type ShadedSymbol = PlacedSymbol & { shade?: number };
type Shade =
  | { mode: 'fixed'; value: number }
  | { mode: 'random'; darkest: number; lightest: number };
// The optional argument is an additive public contract; this also runs against the pre-R3 function.
const sample: (
  base: ShadedSymbol,
  options: Readonly<SymbolRandomisation>,
  next: () => number,
  shade?: Shade,
) => ShadedSymbol = randomisePlacedSymbol;
const off: SymbolRandomisation = {
  size: false,
  rotation: false,
  mirror: false,
  variant: false,
};

describe('R3 controlled shade sampling', () => {
  it('R3 samples shade uniformly after enabled R2 effects and consumes no shade draw in fixed mode', () => {
    for (const identity of [
      { kind: 'conifer' as const },
      { kind: 'custom' as const, asset: 'arrow' },
    ]) {
      const base: ShadedSymbol = {
        ...identity,
        x: 12.5,
        y: 28.75,
        scale: 1.35,
        shade: 0.9,
      };
      for (const draw of [0, 0.123456789, 0.5, 1 - Number.EPSILON]) {
        for (const [darkest, lightest] of [
          [-1, 1],
          [-0.4, 0.4],
          [0.2, 0.7],
          [-0.37, -0.37],
        ]) {
          const next = vi.fn(() => draw);
          const expected = darkest + draw * (lightest - darkest);
          const result = sample(base, off, next, {
            mode: 'random',
            darkest,
            lightest,
          });
          expect(result.shade ?? 0).toBe(expected);
          expect(next).toHaveBeenCalledTimes(1);
          const { shade: _oldShade, ...unshaded } = base;
          expect(result).toEqual({
            ...unshaded,
            ...(!expected ? {} : { shade: expected }),
          });
        }
      }
      for (const options of [
        off,
        { size: true, rotation: true, mirror: true, variant: true },
      ]) {
        for (const value of [-1, -0.123456789, 0, 1]) {
          const neutralDraw = vi.fn(() => 0.123456789);
          const fixedDraw = vi.fn(() => 0.123456789);
          const neutral = sample(base, options, neutralDraw, {
            mode: 'fixed',
            value: 0,
          });
          const fixed = sample(base, options, fixedDraw, {
            mode: 'fixed',
            value,
          });
          const { shade: _neutral, ...neutralRecord } = neutral;
          const { shade: _fixed, ...fixedRecord } = fixed;
          expect(fixedRecord).toEqual(neutralRecord);
          expect(fixed.shade ?? 0).toBe(value);
          expect(Object.hasOwn(fixed, 'shade')).toBe(value !== 0);
          expect(fixedDraw.mock.calls.length).toBe(
            neutralDraw.mock.calls.length,
          );
          const draws = [0.1, 0.2, 0.3, 0.4, 0.987654321];
          const count =
            Number(options.size) +
            Number(options.rotation) +
            Number(options.mirror) +
            Number(options.variant && identity.kind !== 'custom');
          let cursor = 0;
          const randomized = sample(base, options, () => draws[cursor++], {
            mode: 'random',
            darkest: -0.6,
            lightest: 0.8,
          });
          expect(randomized.shade).toBe(-0.6 + draws[count] * (0.8 - -0.6));
          expect(cursor).toBe(count + 1);
          let referenceCursor = 0;
          const reference = sample(
            base,
            options,
            () => draws[referenceCursor++],
            {
              mode: 'fixed',
              value: 0,
            },
          );
          const { shade: _sampledShade, ...randomizedRecord } = randomized;
          expect(randomizedRecord).toEqual(reference);
        }
      }
      expect(sample(base, off, () => 0)).toEqual(base);
      expect(base.shade).toBe(0.9);
    }
  });
});
