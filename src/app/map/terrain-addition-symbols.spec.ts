import { MAX_SYMBOL_SCALE, isSymbolKind, symbolEntry, type PlacedSymbol } from './symbols';
import { symbolThumbnail, drawSymbol } from './symbol-render';
import { MAP_THEMES } from './themes';
import { createMapProject } from './map-project';
import { serializeProject, parseProjectFile } from './project-file';
import { buildDetailProject } from './detail-project';

it('Sea waves and Crater have distinct visible themed artwork and round trip their supported attributes', () => {
  const p = createMapProject({ width: 256, height: 256 });
  for (const [kind, label] of [['sea-waves', 'Sea waves'], ['crater', 'Crater']]) {
    expect(isSymbolKind(kind), kind).toBe(true);
    if (!isSymbolKind(kind)) throw new Error(`Missing ${kind}`);
    const entry = symbolEntry(kind)!; expect(entry.label).toBe(label);
    expect(symbolThumbnail(entry).some(path => path.fill !== 'none' || path.stroke !== 'none')).toBe(true);
    const symbol: PlacedSymbol = { kind, x: 100, y: 120, scale: 1.25, rotation: 37, mirror: true, shade: 0.3, name: label };
    p.symbols.push(symbol);
    for (const theme of MAP_THEMES) {
      const log: string[] = [], target: Record<string, unknown> = {};
      const ctx = new Proxy(target, {
        get(t, key: string) { return key in t ? t[key] : (...a: unknown[]) => { log.push(`${key}(${a})`); return { addColorStop() {} }; }; },
        set(t, key: string, value) { t[key] = value; return true; },
      }) as unknown as CanvasRenderingContext2D;
      drawSymbol(ctx, symbol, theme);
      expect(log.some(s => s === 'fill()' || s === 'stroke()'), `${theme} ${kind}`).toBe(true);
    }
  }
  expect(symbolEntry('sea-waves')!.art).not.toEqual(symbolEntry('crater')!.art);
  for (const version of [3, 4]) {
    const file = JSON.parse(serializeProject(p)); file.version = version;
    const result = parseProjectFile(JSON.stringify(file)); expect(result.ok).toBe(true);
    if (result.ok) expect(result.project.symbols).toEqual(p.symbols);
  }
  p.symbols.push({ ...p.symbols[0], x: 8, y: 8 });
  for (const scale of [2, 4] as const) {
    const detail = buildDetailProject(p, { name: 'Detail', area: { x: 64, y: 64, width: 128, height: 128 }, scale, addCoastlineDetail: false });
    expect(detail.symbols).toEqual(p.symbols.slice(0, 2).map(s => ({ ...s, x: (s.x - 64) * scale, y: (s.y - 64) * scale, scale: Math.min(MAX_SYMBOL_SCALE, s.scale * scale) })));
    detail.symbols[0].rotation = 0; expect(p.symbols[0].rotation).toBe(37);
  }
});
