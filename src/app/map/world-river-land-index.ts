import { TerrainCode } from './catalog';
import type { Point } from './coordinates';
import type { WorldRiverGrid } from './world-rivers';

/** Proves dry bounding rectangles; mixed rectangles still need the exact segment walk. */
export class WorldRiverLandIndex {
  private readonly columns: number;
  private readonly water: Uint32Array;

  constructor(private readonly grid: WorldRiverGrid) {
    this.columns = grid.columns + 1;
    this.water = new Uint32Array(this.columns * (grid.rows + 1));
    for (let r = 0; r < grid.rows; r++) {
      let count = 0;
      for (let c = 0; c < grid.columns; c++) {
        count += Number(
          grid.terrain[r * grid.columns + c] !== TerrainCode.Land,
        );
        this.water[(r + 1) * this.columns + c + 1] =
          this.water[r * this.columns + c + 1] + count;
      }
    }
  }

  contains(a: Point, b: Point): boolean {
    const { width, height, cellSize } = this.grid;
    if (
      !Number.isFinite(a.x) ||
      !Number.isFinite(a.y) ||
      !Number.isFinite(b.x) ||
      !Number.isFinite(b.y) ||
      Math.min(a.x, b.x) < 0 ||
      Math.min(a.y, b.y) < 0 ||
      Math.max(a.x, b.x) >= width ||
      Math.max(a.y, b.y) >= height
    )
      return false;
    const left = Math.floor(Math.min(a.x, b.x) / cellSize);
    const top = Math.floor(Math.min(a.y, b.y) / cellSize);
    const right = Math.floor(Math.max(a.x, b.x) / cellSize) + 1;
    const bottom = Math.floor(Math.max(a.y, b.y) / cellSize) + 1;
    return (
      this.water[bottom * this.columns + right] -
        this.water[top * this.columns + right] -
        this.water[bottom * this.columns + left] +
        this.water[top * this.columns + left] ===
      0
    );
  }
}
