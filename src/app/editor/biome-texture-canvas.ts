import { BiomeTextureCoverage } from '../map/biome-texture-render';
import type { BiomeCode } from '../map/catalog';
import type { CoastlineGeometry } from '../map/coastline';
import type { drawVisibleCoastline } from '../map/coastline-render';
import { hasLandArea } from '../map/land-area-path';
import type { TerrainVisibility } from '../map/layers';
import type { CellRect, MapProject } from '../map/map-project';
import type { PaperLook } from '../map/paper-look';
import type { PaperLookContext } from '../map/paper-look-render';
import type { TextureFills } from '../map/texture-render';
import type { MapTheme } from '../map/themes';
import { loadBiomeTextureTiles } from './biome-texture-tiles';
import type { EditorStore } from './editor-store';

/** Canvas-only request ownership; exports prepare their private snapshots independently. */
export class BiomeTextureCanvas {
  private request = 0;
  private ready: {
    project: MapProject;
    theme: MapTheme;
    tiles: ReadonlyMap<BiomeCode, HTMLCanvasElement>;
    coverage: BiomeTextureCoverage;
  } | null = null;

  constructor(
    private readonly store: EditorStore,
    private readonly alive: () => boolean,
    private readonly redraw: () => void,
    private readonly render: typeof drawVisibleCoastline,
  ) {}

  sync(): void {
    const request = ++this.request;
    this.ready = null;
    const project = this.store.project,
      theme = this.store.theme();
    if (!this.alive() || !this.store.biomeTextures()) return;
    const current = () =>
      this.alive() &&
      request === this.request &&
      project === this.store.project &&
      theme === this.store.theme() &&
      this.store.biomeTextures();
    void loadBiomeTextureTiles(theme).then(
      (tiles) => {
        if (!current()) return;
        this.ready = {
          project,
          theme,
          tiles,
          coverage: new BiomeTextureCoverage(project),
        };
        this.redraw();
      },
      () => {
        if (current())
          this.store.reportCanvasProblem(
            'The biome textures could not be prepared.',
          );
      },
    );
  }

  invalidate(rect: CellRect): void {
    this.ready?.coverage.invalidate(rect);
  }

  draw(
    ctx: CanvasRenderingContext2D,
    drawing: PaperLookContext,
    geometry: CoastlineGeometry,
    visibility: TerrainVisibility | null,
    look: PaperLook | null,
    grain: (() => void) | undefined,
    fills: TextureFills | null,
    deferred: boolean,
  ): boolean {
    const ready = this.ready;
    if (
      !ready ||
      !this.alive() ||
      !this.store.biomeTextures() ||
      ready.project !== this.store.project ||
      ready.theme !== this.store.theme() ||
      visibility?.land === false ||
      (look && fills?.land && hasLandArea(geometry))
    )
      return false;
    try {
      const paint = ready.coverage.paint(ctx, ready.tiles, geometry, deferred);
      this.render(
        drawing,
        geometry,
        visibility ?? { land: true, water: true },
        ready.theme,
        look,
        grain,
        fills,
        paint,
      );
    } catch {
      this.store.reportCanvasProblem('The biome textures could not be drawn.');
    }
    return true;
  }
}
