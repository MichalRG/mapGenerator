/// <reference types="node" />

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';

interface LegendInput {
  visible: boolean;
  style: string;
  title: string;
  titleFont: string;
  x: number;
  y: number;
  width: number;
  height: number;
  entries: { kind: 'city'; label: string }[];
}
interface MeasuredInk {
  width: number;
  left: number;
  right: number;
  ascent: number;
  descent: number;
}
interface FittedLayout {
  width?: number;
  height?: number;
  bounds?: { width: number; height: number };
}
interface LayoutModule {
  layoutLegend: (
    legend: LegendInput,
    measure: (text: string, ...style: unknown[]) => MeasuredInk,
  ) => FittedLayout;
}
async function layoutFunction(): Promise<LayoutModule['layoutLegend']> {
  const path = resolve(process.cwd(), 'src/app/map/legend-layout.ts');
  expect(
    existsSync(path),
    'legend content has a public measured-fit contract',
  ).toBe(true);
  const output = execFileSync(
    process.execPath,
    [
      '-e',
      'process.stdout.write(require("esbuild").buildSync({entryPoints:[process.argv[1]],bundle:true,platform:"node",format:"cjs",write:false}).outputFiles[0].text)',
      path,
    ],
    { cwd: process.cwd(), encoding: 'utf8' },
  );
  const module: { exports: Partial<LayoutModule> } = { exports: {} };
  runInNewContext(
    output,
    { module, exports: module.exports },
    { timeout: 1000 },
  );
  expect(module.exports.layoutLegend).toBeTypeOf('function');
  return module.exports.layoutLegend!;
}
function legend(): LegendInput {
  return {
    visible: true,
    style: 'aged',
    title: 'Legend',
    titleFont: 'serif',
    x: 20,
    y: 30,
    width: 1,
    height: 1,
    entries: [{ kind: 'city', label: 'Cities' }],
  };
}
function size(layout: FittedLayout): { width: number; height: number } {
  const width = layout.bounds?.width ?? layout.width;
  const height = layout.bounds?.height ?? layout.height;
  expect(width).toBeTypeOf('number');
  expect(height).toBeTypeOf('number');
  return { width: width!, height: height! };
}
const measure = (text: string): MeasuredInk => ({
  width: text.length * 10,
  left: 3,
  right: text.length * 10 + 5,
  ascent: 16,
  descent: 7,
});

describe('LG1 public measured legend fitting', () => {
  it('LG1 measured title and row ink grows the panel and shortening shrinks only to the requested floor', async () => {
    const layout = await layoutFunction();
    const value = legend();
    const before = structuredClone(value);
    const short = size(layout(value, measure));
    expect(short.width).toBeGreaterThan(
      measure('Cities').left + measure('Cities').right,
    );
    expect(short.height).toBeGreaterThan(
      2 * (measure('Cities').ascent + measure('Cities').descent),
    );
    const longLabel =
      'Cities and ancient trading ports across the northern continent';
    const long = size(
      layout(
        { ...value, entries: [{ kind: 'city', label: longLabel }] },
        measure,
      ),
    );
    expect(long.width).toBeGreaterThan(short.width);
    expect(long.width).toBeGreaterThan(
      measure(longLabel).left + measure(longLabel).right,
    );
    const overhang = size(
      layout(value, (text) => ({ ...measure(text), left: 200, right: 220 })),
    );
    expect(overhang.width).toBeGreaterThan(420);
    const descenders = size(
      layout(value, (text) => ({ ...measure(text), ascent: 120, descent: 90 })),
    );
    expect(descenders.height).toBeGreaterThan(2 * 210);
    const longTitle = size(layout({ ...value, title: longLabel }, measure));
    expect(longTitle.width).toBeGreaterThan(
      measure(longLabel).left + measure(longLabel).right,
    );
    const requested = {
      ...value,
      width: long.width + 20,
      height: descenders.height + 20,
    };
    const empty = size(layout({ ...requested, entries: [] }, measure));
    expect(empty).toEqual({ width: requested.width, height: requested.height });
    expect(size(layout(value, measure))).toEqual(short);
    expect(value).toEqual(before);
  });
});
