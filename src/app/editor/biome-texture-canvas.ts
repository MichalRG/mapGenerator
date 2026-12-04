import { copyBiomeLooks, hasExplicitBiomeLooks } from '../map/biome-looks';
import type { CoastlineGeometry } from '../map/coastline';
import type { drawVisibleCoastline } from '../map/coastline-render';
import { hasLandArea } from '../map/land-area-path';
import type { TerrainVisibility } from '../map/layers';
import type { CellRect, MapProject } from '../map/map-project';
import type { PaperLook } from '../map/paper-look';
import type { PaperLookContext } from '../map/paper-look-render';
import type { TextureFills, WaterTextureFills } from '../map/texture-render';
import type { MapTheme } from '../map/themes';
import { biomeLookDrawing, loadBiomeLooks, shouldDrawBiomeLooks } from './biome-texture-drawing';
import type { TextureSource } from './texture-images';
import type { BiomeDrawing } from './png-export';
import type { EditorStore } from './editor-store';
import { WATER_TEXTURES_FAILED } from './water-texture-tiles';

/** Canvas-only request ownership; exports prepare their private snapshots independently. */
export class BiomeTextureCanvas {
  private request = 0;
  private ready: {
    project: MapProject;
    theme: MapTheme;
    plain: BiomeDrawing;
    above: BiomeDrawing;
  } | null = null;

  constructor(
    private readonly store: EditorStore,
    private readonly alive: () => boolean,
    private readonly redraw: () => void,
    private readonly render: typeof drawVisibleCoastline,
    private readonly textures: TextureSource,
  ) {}

  sync(): void {
    const request = ++this.request;
    this.ready = null;
    const project = this.store.project,
      theme = this.store.theme();
    const enabled = this.store.biomeTextures(),
      looks = project.settings.biomeLooks;
    if (!this.alive() || (!enabled && !hasExplicitBiomeLooks(project))) return;
    const current = () =>
      this.alive() &&
      request === this.request &&
      project === this.store.project &&
      theme === this.store.theme() &&
      enabled === this.store.biomeTextures() &&
      looks === project.settings.biomeLooks;
    const snapshot = {
      ...project,
      settings: { ...project.settings, biomeLooks: copyBiomeLooks(looks) },
    };
    void loadBiomeLooks(snapshot, theme, this.textures).then(
      (prepared) => {
        if (!current()) return;
        this.ready = {
          project,
          theme,
          plain: biomeLookDrawing(project, prepared, false),
          above: biomeLookDrawing(project, prepared, true),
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
    this.ready?.plain.coverage.invalidate(rect);
    this.ready?.above.coverage.invalidate(rect);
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
    water: WaterTextureFills | null = null,
  ): boolean {
    const ready = this.ready;
    if (
      !ready ||
      !this.alive() ||
      (!this.store.biomeTextures() &&
        !hasExplicitBiomeLooks(this.store.project)) ||
      ready.project !== this.store.project ||
      ready.theme !== this.store.theme() ||
      visibility?.land === false
    )
      return false;
    try {
      const a2 = !!(look && fills?.land && hasLandArea(geometry));
      if (!shouldDrawBiomeLooks(this.store.project, a2)) return false;
      const prepared = a2 ? ready.above : ready.plain;
      const paint = prepared.coverage.paint(
        ctx,
        prepared.tiles,
        geometry,
        deferred,
        prepared.selective,
        prepared.above ? undefined : prepared.colors,
      );
      if (prepared.above) {
        const above = prepared.coverage.paint(
          ctx,
          prepared.above,
          geometry,
          deferred,
          true,
          prepared.colors,
        );
        Object.assign(paint, { afterPaper: above.draw });
      }
      const shown = visibility ?? { land: true, water: true };
      if (water) this.render(drawing, geometry, shown, ready.theme, look, grain, fills, paint, water);
      else this.render(drawing, geometry, shown, ready.theme, look, grain, fills, paint);
    } catch (error) {
      // A water texture failure is the caller's to report; it redraws without water textures.
      if (water && error instanceof Error && error.message === WATER_TEXTURES_FAILED) throw error;
      this.store.reportCanvasProblem('The biome textures could not be drawn.');
    }
    return true;
  }
}
