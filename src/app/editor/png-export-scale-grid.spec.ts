import { BiomeCode, TerrainCode } from '../map/catalog';
import { setProjectLayerHidden, MAP_LAYERS } from '../map/layers';
import { frameLayout, setProjectBorderFrame } from '../map/map-decorations';
import { drawFrameLines } from '../map/map-decorations-render';
import { drawGrid, setProjectGrid } from '../map/map-grid';
import { createMapProject, type MapProject } from '../map/map-project';
import { drawScaleBar, scaleBarLayout, setProjectMapScale, setProjectScaleBar } from '../map/map-scale';
import { SvgRecordingContext } from '../map/svg-recording-context';
import { SvgDocumentWriter } from '../map/svg-writer';
import { projectTheme, setProjectTheme } from '../map/themes';
import { buildMapLayers, drawMapLayers, type MapDrawing } from './png-export';

/**
 * The grid and the scale bar in the shared export drawing (PNG/JPEG, tiles and SVG all draw through
 * drawMapLayers): both after every item layer, before the frame lines, whatever layers are hidden.
 */

type LoggedOp = [string, ...unknown[]];

function recording(): { log: LoggedOp[]; context: CanvasRenderingContext2D } {
  const log: LoggedOp[] = [];
  const context = new Proxy({} as Record<string, unknown>, {
    get(_target, key): unknown {
      const name = String(key);
      return (...args: unknown[]): void => {
        log.push([name, ...args]);
      };
    },
    set(_target, key, value): boolean {
      log.push([`set:${String(key)}`, value]);
      return true;
    },
  });
  return { log, context: context as unknown as CanvasRenderingContext2D };
}

function build(): MapProject {
  const project = createMapProject({ width: 256, height: 192 });
  for (let row = 3; row <= 12; row++) {
    for (let col = 3; col <= 14; col++) {
      project.terrain[row * project.columns + col] = TerrainCode.Land;
      project.biome[row * project.columns + col] = BiomeCode.Sand;
    }
  }
  setProjectTheme(project, 'parchment');
  setProjectBorderFrame(project, true);
  setProjectMapScale(project, { distance: 100, unit: 'mi' });
  setProjectScaleBar(project, true);
  setProjectGrid(project, { shape: 'hex', size: 32 });
  return project;
}

function drawingOf(project: MapProject): MapDrawing {
  const theme = projectTheme(project);
  const { geometry, look } = buildMapLayers(project, theme);
  return { project, theme, visibility: null, lookup: null, loaded: null, geometry, look };
}

function slice(draw: (ctx: CanvasRenderingContext2D) => void): LoggedOp[] {
  const rec = recording();
  draw(rec.context);
  return rec.log;
}

function indexOfSlice(log: LoggedOp[], part: LoggedOp[]): number {
  const want = JSON.stringify(part);
  for (let i = 0; i + part.length <= log.length; i++) {
    if (JSON.stringify(log.slice(i, i + part.length)) === want) return i;
  }
  return -1;
}

describe('export drawing with the grid and the scale bar', () => {
  it('draws the grid, then the scale bar, then the frame lines, as at the end of the editor stack', () => {
    const project = build();
    const theme = projectTheme(project);
    const rec = recording();
    drawMapLayers(rec.context, drawingOf(project));
    const grid = slice((c) => drawGrid(c, { shape: 'hex', size: 32 }, 256, 192, theme, true));
    const bar = slice((c) => drawScaleBar(c, scaleBarLayout(project, { distance: 100, unit: 'mi' }, true), theme));
    const frame = slice((c) => drawFrameLines(c, frameLayout(project), theme));
    const gridAt = indexOfSlice(rec.log, grid);
    const barAt = indexOfSlice(rec.log, bar);
    const frameAt = indexOfSlice(rec.log, frame);
    expect(gridAt).toBeGreaterThan(0);
    expect(barAt).toBe(gridAt + grid.length);
    expect(frameAt).toBe(barAt + bar.length);
    expect(frameAt + frame.length).toBe(rec.log.length);
  });

  it('still draws both with every layer hidden', () => {
    const project = build();
    for (const layer of MAP_LAYERS) setProjectLayerHidden(project, layer, true);
    const theme = projectTheme(project);
    const rec = recording();
    drawMapLayers(rec.context, drawingOf(project));
    expect(indexOfSlice(rec.log, slice((c) => drawGrid(c, { shape: 'hex', size: 32 }, 256, 192, theme, true)))).toBeGreaterThan(0);
    expect(rec.log.some((op) => op[0] === 'fillText' && op[1] === '20 mi')).toBe(true);
  });

  it('draws neither while both are off', () => {
    const project = build();
    setProjectGrid(project, null);
    setProjectMapScale(project, null);
    const rec = recording();
    drawMapLayers(rec.context, drawingOf(project));
    const theme = projectTheme(project);
    expect(indexOfSlice(rec.log, slice((c) => drawGrid(c, { shape: 'hex', size: 32 }, 256, 192, theme, true)))).toBe(-1);
    expect(rec.log.some((op) => op[0] === 'fillText' && String(op[1]).endsWith(' mi'))).toBe(false);
  });

  it('writes the grid and the scale bar label into an SVG recording', () => {
    const project = build();
    const writer = new SvgDocumentWriter(project.width, project.height, 'Grid test');
    const svg = new SvgRecordingContext(writer, () => null, () => 40);
    drawMapLayers(svg as unknown as CanvasRenderingContext2D, drawingOf(project));
    const text = writer.finish().join('');
    expect(text).toContain('>20 mi</text>');
    expect(text).toMatch(/opacity="0\.35"/);
  });
});
