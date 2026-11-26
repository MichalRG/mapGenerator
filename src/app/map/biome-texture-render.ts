import { BiomeCode, TerrainCode } from './catalog';
import type { CoastlineGeometry } from './coastline';
import type { BiomeTexturePaint, CoastlineContext } from './coastline-render';
import { addLandRings, hasLandArea } from './land-area-path';
import type { CellRect, MapProject } from './map-project';

export const biomeTextureRepeatSizes = new WeakMap<HTMLCanvasElement, Readonly<{ width: number; height: number }>>();

/** Reuses unchanged raster row batches; geometry and pattern sources have independent lifetimes. */
export class BiomeTextureCoverage {
  private readonly batches = new Map<number, readonly Run[]>();
  private fringeGeometry: CoastlineGeometry | null = null;
  private fringe: readonly Run[] = [];

  constructor(private readonly project: MapProject) {}

  invalidate(rect: CellRect): void {
    for (let row = rect.minRow; row <= rect.maxRow; row++)
      this.batches.delete(row);
    this.fringeGeometry = null;
  }

  paint(
    context: Pick<CanvasRenderingContext2D, 'createPattern'>,
    tiles: ReadonlyMap<BiomeCode, HTMLCanvasElement>,
    geometry: CoastlineGeometry,
    deferred = false,
    selective = false,
    colors?: ReadonlyMap<BiomeCode, string>,
  ): BiomeTexturePaint {
    const styles = new Map<number, CanvasPattern | string>(
      patternsFor(context, tiles),
    );
    for (const [biome, color] of colors ?? []) styles.set(biome, color);
    return {
      ...(selective ? { preserveBase: true } : {}),
      draw: (ctx) => {
        const smooth = !!geometry.biomes?.regions.length;
        const rows: (readonly Run[])[] = [];
        if (!smooth) {
          for (let row = 0; row < this.project.rows; row++)
            rows.push(this.row(row));
        }
        if (!deferred) {
          if (this.fringeGeometry !== geometry) {
            this.fringe = this.insideFringe(geometry);
            this.fringeGeometry = geometry;
          }
          rows.push(this.fringe);
        }
        ctx.save();
        try {
          try {
            if (hasLandArea(geometry)) {
              ctx.beginPath();
              addLandRings(ctx, geometry.fillRings);
              ctx.clip('evenodd');
            }
            ctx.save();
            if (smooth && selective) {
              // The smoothed regions own their pixels; the fringe must not blend there again.
              ctx.beginPath();
              ctx.rect(0, 0, geometry.width, geometry.height);
              for (const region of geometry.biomes!.regions)
                addLandRings(ctx, region.rings);
              ctx.clip('evenodd');
            }
            for (const [biome, style] of styles) {
              const runs = rows.flatMap((row) =>
                row.filter((run) => run.biome === biome),
              );
              if (!runs.length) continue;
              ctx.fillStyle = style;
              if ('fillRasterMask' in ctx) {
                const maskContext = ctx as CoastlineContext & {
                  fillRasterMask(
                    href: string,
                    width: number,
                    height: number,
                  ): void;
                };
                maskContext.fillRasterMask(
                  this.mask(runs),
                  this.project.columns * this.project.cellSize,
                  this.project.rows * this.project.cellSize,
                );
              } else {
                ctx.beginPath();
                for (const run of runs) {
                  const { cellSize } = this.project;
                  ctx.rect(
                    run.start * cellSize,
                    run.row * cellSize,
                    run.length * cellSize,
                    cellSize,
                  );
                }
                ctx.fill();
              }
            }
          } finally {
            ctx.restore();
          }
          for (const region of geometry.biomes?.regions ?? []) {
            const style = styles.get(region.biome);
            if (!style) {
              if (selective) continue;
              throw new Error('the biome texture pattern is missing');
            }
            ctx.fillStyle = style;
            ctx.beginPath();
            addLandRings(ctx, region.rings);
            ctx.fill('evenodd');
          }
        } catch {
          throw new Error('the biome textures could not be drawn');
        } finally {
          ctx.restore();
        }
      },
    };
  }

  private row(row: number): readonly Run[] {
    let runs = this.batches.get(row);
    if (runs) return runs;
    const { columns, terrain, biome } = this.project;
    const result: Run[] = [];
    for (let col = 0; col < columns;) {
      const i = row * columns + col;
      if (terrain[i] !== TerrainCode.Land) {
        col++;
        continue;
      }
      const code = biome[i];
      const start = col++;
      while (
        col < columns &&
        terrain[row * columns + col] === TerrainCode.Land &&
        biome[row * columns + col] === code
      )
        col++;
      result.push({ biome: code, row, start, length: col - start });
    }
    this.batches.set(row, result);
    return result;
  }

  private insideFringe(geometry: CoastlineGeometry): readonly Run[] {
    const { columns, rows, terrain, biome } = this.project;
    const runs: Run[] = [];
    for (const cell of geometry.fringe) {
      if (cell.side !== 'inside') continue;
      for (const [dx, dy] of NEIGHBOURS) {
        const col = cell.col + dx,
          row = cell.row + dy;
        if (col < 0 || row < 0 || col >= columns || row >= rows) continue;
        const i = row * columns + col;
        if (terrain[i] !== TerrainCode.Land) continue;
        runs.push({
          biome: biome[i],
          row: cell.row,
          start: cell.col,
          length: 1,
        });
        break;
      }
    }
    return runs;
  }

  private mask(runs: readonly Run[]): string {
    const { columns, rows } = this.project;
    const canvas = document.createElement('canvas');
    canvas.width = columns;
    canvas.height = rows;
    try {
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('the biome texture mask could not be drawn');
      const image = ctx.createImageData(columns, rows);
      for (const run of runs) {
        for (let col = run.start; col < run.start + run.length; col++)
          image.data.set([255, 255, 255, 255], (run.row * columns + col) * 4);
      }
      ctx.putImageData(image, 0, 0);
      const href = canvas.toDataURL('image/png');
      if (!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(href))
        throw new Error('the biome texture mask could not be encoded');
      return href;
    } finally {
      canvas.width = canvas.height = 0;
    }
  }
}

interface Run {
  readonly biome: number;
  readonly row: number;
  readonly start: number;
  readonly length: number;
}

const NEIGHBOURS = [
  [0, -1],
  [-1, 0],
  [1, 0],
  [0, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
] as const;

const patterns = new WeakMap<
  object,
  WeakMap<object, ReadonlyMap<number, CanvasPattern>>
>();

function patternsFor(
  context: Pick<CanvasRenderingContext2D, 'createPattern'>,
  tiles: ReadonlyMap<BiomeCode, HTMLCanvasElement>,
): ReadonlyMap<number, CanvasPattern> {
  let themes = patterns.get(context);
  if (!themes) {
    themes = new WeakMap();
    patterns.set(context, themes);
  }
  const cached = themes.get(tiles);
  if (cached) return cached;
  const styles = new Map<number, CanvasPattern>();
  for (const [biome, tile] of tiles) {
    let style: CanvasPattern | null;
    try {
      const size = biomeTextureRepeatSizes.get(tile);
      if (size && 'createScaledPattern' in context) {
        const scaled = context as typeof context & {
          createScaledPattern(image: HTMLCanvasElement, width: number, height: number): CanvasPattern | null;
        };
        style = scaled.createScaledPattern(tile, size.width, size.height);
      } else {
        style = context.createPattern(tile, 'repeat');
        if (style && size && (size.width !== tile.width || size.height !== tile.height))
          style.setTransform({ a: size.width / tile.width, d: size.height / tile.height });
      }
    } catch {
      throw new Error('the biome texture pattern could not be created');
    }
    if (!style)
      throw new Error('the biome texture pattern could not be created');
    styles.set(biome, style);
  }
  themes.set(tiles, styles);
  return styles;
}
