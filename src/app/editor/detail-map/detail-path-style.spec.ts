import { createMapProject } from '../../map/map-project';
import type { PlacedPath } from '../../map/paths';
import { parseProjectFile } from '../../map/project-file';
import { mapThemePalette } from '../../map/themes';
import type { DetailBuildRequest, DetailBuildResult } from './detail-build-protocol';

declare global {
  function postMessage(message: { ok: boolean; result?: DetailBuildResult; error?: string }, transfer: Transferable[]): void;
}

interface StyledPath extends PlacedPath { color?: string; lineStyle?: 'double' | 'slashes' }
function blobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read detail download'));
    reader.readAsText(blob);
  });
}

describe('W3 detail worker output contract', () => {
  let listener: EventListener;
  beforeAll(async () => {
    const registration = vi.spyOn(globalThis, 'addEventListener');
    await import('./detail-build.worker');
    const found = registration.mock.calls.find(([name]) => name === 'message');
    expect(found).toBeDefined();
    expect(typeof found![1]).toBe('function');
    listener = found![1] as EventListener;
    registration.mockRestore();
  });
  afterAll(() => globalThis.removeEventListener('message', listener));
  afterEach(() => vi.unstubAllGlobals());

  it('W3 detail Open-now retains live overrides while its clipped scaled download stays sparse', async () => {
    const source = createMapProject({ width: 256, height: 256 });
    source.settings.theme = 'parchment';
    const matching = mapThemePalette('parchment').road;
    const paths: StyledPath[] = [
      { kind: 'road', width: 2.5, color: '#123456', lineStyle: 'double', geometry: 'linear',
        points: [{ x: 32, y: 100 }, { x: 220, y: 100 }] },
      { kind: 'road', width: 4, color: matching, lineStyle: 'slashes', geometry: 'linear',
        points: [{ x: 32, y: 150 }, { x: 220, y: 150 }] },
    ];
    source.paths.push(...paths);
    const unchanged = structuredClone(source.paths);
    const posted = vi.fn<(message: { ok: boolean; result?: DetailBuildResult; error?: string }) => void>();
    vi.stubGlobal('postMessage', posted);
    const request: DetailBuildRequest = {
      source, options: { area: { x: 64, y: 64, width: 128, height: 128 }, scale: 2,
        name: 'Styled detail', addCoastlineDetail: false }, openNow: true,
    };
    listener(new MessageEvent('message', { data: request }));
    expect(posted).toHaveBeenCalledOnce();
    const reply = posted.mock.calls[0][0];
    expect(reply.ok, reply.error).toBe(true);
    expect(reply.result?.project).toBeDefined();
    const live = reply.result!.project!;
    const area = request.options.area, scale = request.options.scale;
    expect(live.paths).toEqual([
      { ...paths[0], width: paths[0].width * scale,
        points: [{ x: 0, y: (100 - area.y) * scale }, { x: area.width * scale, y: (100 - area.y) * scale }] },
      { ...paths[1], width: paths[1].width * scale,
        points: [{ x: 0, y: (150 - area.y) * scale }, { x: area.width * scale, y: (150 - area.y) * scale }] },
    ]);
    const parsed = parseProjectFile(await blobText(reply.result!.blob));
    expect(parsed.ok, parsed.ok ? '' : parsed.error).toBe(true);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.project.paths[0]).toEqual(live.paths[0]);
    const { color: _inherited, ...second } = live.paths[1] as StyledPath;
    expect(parsed.project.paths[1]).toEqual(second);
    expect((live.paths[1] as StyledPath).color).toBe(matching);
    expect(source.paths).toEqual(unchanged);
  });
});
