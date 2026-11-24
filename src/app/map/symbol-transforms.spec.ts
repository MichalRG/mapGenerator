import { buildDetailProject } from './detail-project';
import { createMapProject } from './map-project';
import {
  copyPlacedSymbol,
  hitTestSymbol,
  MAX_SYMBOL_SCALE,
  SYMBOL_DESIGN_SIZE,
  type PlacedSymbol,
} from './symbols';

type OrientedSymbol = PlacedSymbol & { rotation?: number; mirror?: boolean };

describe('R1 stored symbol geometry', () => {
  it('R1 copies absent explicit identity and nonidentity transforms without aliasing', () => {
    for (const identity of [
      { kind: 'tower' as const },
      { kind: 'custom' as const, asset: 'icon-1' },
    ]) {
      for (const transform of [
        {},
        { rotation: 0, mirror: false },
        { rotation: -180, mirror: true },
      ]) {
        const symbol: OrientedSymbol = {
          ...identity,
          x: 80,
          y: 90,
          scale: 1.37,
          name: 'Watch',
          ...transform,
        };
        const copy = copyPlacedSymbol(symbol);
        expect(copy).toEqual(symbol);
        expect(copy).not.toBe(symbol);
      }
    }
  });

  it('R1 detail copies retain orientation while converting centres and capping scale', () => {
    const source = createMapProject({ width: 256, height: 256 });
    const symbols: OrientedSymbol[] = [
      { kind: 'tower', x: 64, y: 64, scale: 1.37, rotation: 75, mirror: true },
      {
        kind: 'custom',
        asset: 'icon-1',
        x: 192,
        y: 192,
        scale: MAX_SYMBOL_SCALE,
        rotation: 0,
        mirror: false,
      },
    ];
    source.assets = [
      {
        id: 'icon-1',
        name: 'Arrow',
        data:
          'data:image/svg+xml;base64,' +
          btoa(
            '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="4"><path d="M0 0L8 4L0 4Z"/></svg>',
          ),
      },
    ];
    source.symbols.push(...symbols);
    const options = {
      area: { x: 64, y: 64, width: 128, height: 128 },
      scale: 2 as const,
      name: 'Detail',
      addCoastlineDetail: false,
    };
    const detail = buildDetailProject(source, options);
    expect(detail.symbols).toEqual(
      symbols.map((symbol) => ({
        ...symbol,
        x: (symbol.x - options.area.x) * options.scale,
        y: (symbol.y - options.area.y) * options.scale,
        scale: Math.min(MAX_SYMBOL_SCALE, symbol.scale * options.scale),
      })),
    );
    detail.symbols.forEach((symbol, index) => expect(symbol).not.toBe(symbols[index]));
    expect(source.symbols).toEqual(symbols);
  });

  it('R1 rotated square hits include its edges and exclude only-envelope points', () => {
    for (const rotation of [-180, -45, 0, 30, 45, 90, 180]) {
      for (const mirror of [false, true]) {
        const symbol: OrientedSymbol = {
          kind: 'conifer',
          x: 128,
          y: 128,
          scale: 1.37,
          rotation,
          mirror,
        };
        const half = (SYMBOL_DESIGN_SIZE * symbol.scale) / 2;
        const angle = (rotation * Math.PI) / 180;
        const point = (x: number, y: number) => ({
          x: symbol.x + x * Math.cos(angle) - y * Math.sin(angle),
          y: symbol.y + x * Math.sin(angle) + y * Math.cos(angle),
        });
        for (const [x, y] of [
          [0, 0],
          [half, half],
          [-half, half],
          [half, 0],
          [half * 0.99, half * 0.99],
        ]) {
          expect(hitTestSymbol([symbol], point(x, y)), `${rotation}, ${mirror}, ${x}, ${y}`).toBe(
            0,
          );
        }
        expect(hitTestSymbol([symbol], point(half + 0.01, 0))).toBe(-1);
      }
    }
    const diamond: OrientedSymbol = { kind: 'tower', x: 128, y: 128, scale: 1, rotation: 45 };
    const half = SYMBOL_DESIGN_SIZE / 2;
    expect(hitTestSymbol([diamond], { x: 128 + half * 1.2, y: 128 })).toBe(0);
    expect(hitTestSymbol([diamond], { x: 128 + half * 0.95, y: 128 + half * 0.95 })).toBe(-1);
  });
});
