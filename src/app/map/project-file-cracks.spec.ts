import { isSymbolKind } from './symbols';
import { TerrainCode, BiomeCode } from './catalog';
import { createMapProject } from './map-project';
import { parseProjectFile, serializeProject } from './project-file';

function fixture() {
  const p = Object.assign(createMapProject({ width: 32, height: 32 }), { cracks: new Uint8Array(0) });
  p.terrain.fill(TerrainCode.Land); p.biome.fill(BiomeCode.Grass);
  p.terrain[p.terrain.length - 1] = TerrainCode.Sea; p.biome[p.biome.length - 1] = BiomeCode.None;
  p.cracks = new Uint8Array(p.terrain.length); p.cracks[0] = 1;
  p.wilds = new Uint8Array(p.terrain.length); p.wilds[0] = 3;
  return p;
}
const encode = (a: Uint8Array) => btoa(String.fromCharCode(...a));

it('versions 3 and 4 round trip cracks with Wilds and omit an empty crack raster', () => {
  for (const version of [3, 4]) {
    const p = fixture();
    for (const kind of ['sea-waves', 'crater']) {
      expect(isSymbolKind(kind), kind).toBe(true); if (!isSymbolKind(kind)) throw new Error(`Missing ${kind}`);
      p.symbols.push({ kind, x: 16, y: 16, scale: 1.5, rotation: 37, mirror: true });
    }
    const file = JSON.parse(serializeProject(p)); file.version = version;
    expect(file.cracks).toBe(encode(p.cracks));
    const parsed = parseProjectFile(JSON.stringify(file)); expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error(parsed.error);
    expect((parsed.project as typeof p).cracks).toEqual(p.cracks); expect(parsed.project.wilds).toEqual(p.wilds); expect(parsed.project.symbols).toEqual(p.symbols);
    p.cracks.fill(0); expect(JSON.parse(serializeProject(p))).not.toHaveProperty('cracks');
  }
});

it('rejects invalid crack encoding dimensions values terrain and old file versions', () => {
  const p = fixture(), valid = JSON.parse(serializeProject(p));
  // Supply the field explicitly so rejection tests exercise the reader independently of the writer.
  valid.cracks = encode(p.cracks);
  const code = p.cracks.slice(); code[0] = 2;
  const sea = p.cracks.slice(); sea[sea.length - 1] = 1;
  const invalid = [null, 1, [], '!', valid.cracks + '\n', valid.cracks.slice(0, -3) + 'B==', encode(p.cracks.slice(1)), encode(code), encode(sea)];
  for (const cracks of invalid) {
    const result = parseProjectFile(JSON.stringify({ ...valid, cracks }));
    expect(result.ok, String(cracks)).toBe(false);
    if (!result.ok) expect(result.error.toLowerCase()).toContain('cracks');
  }
  for (const version of [1, 2]) {
    const file = { ...valid, version }; delete file.regions;
    expect(parseProjectFile(JSON.stringify(file)).ok).toBe(false);
  }
  delete valid.cracks;
  const legacy = parseProjectFile(JSON.stringify(valid)); expect(legacy.ok).toBe(true);
  if (legacy.ok) expect((legacy.project as typeof p).cracks).toBeUndefined();
});
