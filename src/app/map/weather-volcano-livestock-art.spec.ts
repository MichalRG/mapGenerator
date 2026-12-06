import { parchmentSymbolArt } from './parchment-symbol-art';
import { INK, type PathCommand, type SymbolShape } from './symbol-art';
import { SYMBOL_CATEGORIES } from './symbol-categories';
import { symbolEntry, type SymbolKind } from './symbols';

/** Storm cloud, Tornado, Volcano, Sheep and Cow (spec-mapgen-new-symbols-weather-volcano). */

type Point = readonly [number, number];

function art(kind: SymbolKind): readonly SymbolShape[] {
  const entry = symbolEntry(kind);
  expect(entry, kind).toBeDefined();
  return entry!.art;
}

function points(path: readonly PathCommand[]): Point[] {
  return path.flatMap((command) => {
    const values = command.slice(1) as number[];
    const found: Point[] = [];
    for (let i = 0; i < values.length; i += 2) found.push([values[i], values[i + 1]]);
    return found;
  });
}

function box(shape: SymbolShape) {
  const all = points(shape.path);
  const xs = all.map(([x]) => x), ys = all.map(([, y]) => y);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

const rgb = (color: string): number[] => [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16));
const lightness = (color: string): number => {
  const [r, g, b] = rgb(color);
  return 0.299 * r + 0.587 * g + 0.114 * b;
};
const isYellow = (color: string | null) => color !== null && rgb(color)[0] > 200 && rgb(color)[1] > 160 && rgb(color)[2] < 110;
const isLava = (color: string | null) => color !== null && rgb(color)[0] > 200 && rgb(color)[1] < 130;
const outlined = (shapes: readonly SymbolShape[]) => shapes.filter((shape) => shape.fill !== null && shape.stroke === INK);

describe('Storm cloud, Tornado, Volcano, Sheep and Cow artwork', () => {
  it('lists the Weather, Landmarks and Creatures additions beside their related kinds', () => {
    const kinds = (id: string) => [...SYMBOL_CATEGORIES.find((category) => category.id === id)!.kinds];
    expect(kinds('weather').slice(0, 4)).toEqual(['fog', 'cloud', 'storm-cloud', 'tornado']);
    expect(kinds('landmarks').slice(3, 5)).toEqual(['mine', 'volcano']);
    expect(kinds('creatures').slice(5, 9)).toEqual(['horse', 'horse-herd', 'sheep', 'cow']);
  });

  it('draws the Storm cloud dark, with an outlined yellow bolt and rain falling below it', () => {
    const shapes = art('storm-cloud');
    const [body] = outlined(shapes).sort((a, b) => b.path.length - a.path.length);
    expect(lightness(body.fill!)).toBeLessThan(lightness(art('cloud')[0].fill!) - 60);
    const bolt = shapes.find((shape) => isYellow(shape.fill));
    expect(bolt?.stroke).toBe(INK);
    expect(box(bolt!).bottom).toBeGreaterThan(box(body).bottom + 10);
    const rain = shapes.filter((shape) => shape.fill === null && shape.stroke !== INK);
    expect(rain.length).toBeGreaterThan(0);
    for (const point of rain.flatMap((shape) => points(shape.path))) expect(point[1]).toBeGreaterThan(box(body).top + 20);
  });

  it('narrows the Tornado funnel to the ground into a dust swirl', () => {
    const shapes = art('tornado');
    const funnel = shapes[0];
    const all = points(funnel.path);
    const widthAt = (fromY: number, toY: number) => {
      const xs = all.filter(([, y]) => y >= fromY && y <= toY).map(([x]) => x);
      return Math.max(...xs) - Math.min(...xs);
    };
    const { top, bottom } = box(funnel);
    expect(widthAt(top, top + 6)).toBeGreaterThan(widthAt(bottom - 6, bottom) * 5);
    const dust = outlined(shapes).filter((shape) => shape !== funnel && box(shape).bottom > 54 && box(shape).top > 40);
    expect(dust.length).toBeGreaterThan(0);
    expect(dust.some((shape) => box(shape).left < all.find(([, y]) => y === bottom)![0] && box(shape).right > all.find(([, y]) => y === bottom)![0])).toBe(true);
  });

  it('gives the Volcano a crater at its top, lava down one side from the crater and smoke above', () => {
    const shapes = art('volcano');
    const cone = outlined(shapes).find((shape) => box(shape).bottom >= 56 && box(shape).right - box(shape).left > 50)!;
    expect(cone).toBeDefined();
    const coneBox = box(cone);
    const crater = outlined(shapes).find((shape) => lightness(shape.fill!) < 60 && Math.abs(box(shape).top - coneBox.top) < 4);
    expect(crater, 'crater at the cone top').toBeDefined();
    const craterBox = box(crater!);
    const lava = outlined(shapes).filter((shape) => isLava(shape.fill));
    expect(lava.length).toBeGreaterThan(0);
    const middle = (craterBox.left + craterBox.right) / 2;
    expect(lava.some((shape) => box(shape).top <= craterBox.bottom && box(shape).bottom > 50), 'a stream reaches the foot').toBe(true);
    for (const stream of lava) expect(box(stream).left, 'one side').toBeGreaterThan(middle);
    const smoke = outlined(shapes).find((shape) => box(shape).bottom <= craterBox.bottom + 1 && box(shape).top < 5);
    expect(smoke, 'smoke plume above the crater').toBeDefined();
  });

  it('draws the Sheep with a light fleece and a dark face and legs, apart on Parchment too', () => {
    const shapes = art('sheep');
    const fleece = outlined(shapes).reduce((best, shape) => (box(shape).right - box(shape).left > box(best).right - box(best).left ? shape : best));
    expect(lightness(fleece.fill!)).toBeGreaterThan(200);
    const dark = outlined(shapes).filter((shape) => lightness(shape.fill!) < 70);
    expect(dark.some((shape) => box(shape).bottom >= 56), 'dark legs').toBe(true);
    expect(dark.some((shape) => box(shape).left > box(fleece).right - 8 && box(shape).bottom < 45), 'dark face').toBe(true);
    const parchment = parchmentSymbolArt('sheep', shapes);
    const index = shapes.indexOf(fleece);
    expect(lightness(parchment[index].fill!) - lightness(parchment[shapes.indexOf(dark[0])].fill!)).toBeGreaterThan(80);
  });

  it('draws the Cow white with black patches and horns on its head', () => {
    const shapes = art('cow');
    const body = outlined(shapes).reduce((best, shape) => (box(shape).right - box(shape).left > box(best).right - box(best).left ? shape : best));
    expect(lightness(body.fill!)).toBeGreaterThan(200);
    const patches = shapes.filter((shape) => shape.fill !== null && shape.stroke === null && lightness(shape.fill) < 70);
    expect(patches.length).toBeGreaterThan(0);
    const muzzle = outlined(shapes).find((shape) => box(shape).left > box(body).right && rgb(shape.fill!)[0] - rgb(shape.fill!)[2] > 40);
    expect(muzzle, 'muzzle at the front').toBeDefined();
    const horns = outlined(shapes).filter((shape) => lightness(shape.fill!) > 200 && box(shape).left > box(body).right - 6 && box(shape).bottom < box(muzzle!).top);
    expect(horns.some((shape) => box(shape).top < box(body).top - 3), 'horns rise above the back').toBe(true);
  });
});
