import { createMapProject } from './map-project';
import { parseProjectFile, serializeProject } from './project-file';
import type { PlacedSymbol } from './symbols';

describe('S8 catalogue-only fade persistence boundary', () => {
  it('S8 old mountain placements round-trip unchanged and a persisted fade key is rejected on Open', () => {
    const project = createMapProject({ width: 256, height: 256 });
    const kinds = [
      'blended-peak',
      'blended-range',
      'foothills',
      'shaded-peak',
    ] as const;
    project.symbols = kinds.map((kind, i): PlacedSymbol => ({
      kind,
      x: 40 + i * 40,
      y: 180 - i * 20,
      scale: 1.35,
      rotation: 37,
      mirror: true,
      shade: i % 2 ? -0.37 : 0.61,
      name: kind,
      description: 'Existing S7 placement',
    }));
    const text = serializeProject(project);
    const file = JSON.parse(text);
    expect(file.symbols).toEqual(project.symbols);
    const parsed = parseProjectFile(text);
    expect(parsed.ok, parsed.ok ? '' : parsed.error).toBe(true);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.project.symbols).toEqual(project.symbols);
    expect(JSON.parse(serializeProject(parsed.project)).version).toBe(
      file.version,
    );
    for (const [index] of kinds.entries()) {
      const invalid = JSON.parse(text);
      invalid.symbols[index].fade = { from: 40, to: 60 };
      const result = parseProjectFile(JSON.stringify(invalid));
      expect(result.ok).toBe(false);
      if (result.ok) throw new Error('Persisted catalogue fade accepted');
      expect(result.error).toContain(`symbols[${index}]`);
      expect(result.error).toContain('fade');
    }
  });
});
