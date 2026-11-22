import { PNG_DATA_URL_PREFIX } from './assets';
import { encodeBase64 } from './base64';
import { createMapProject, type MapProject } from './map-project';
import { MAX_PATH_POINTS, type PlacedPath } from './paths';
import { MAX_NOTE_DESCRIPTION_LENGTH } from './place-notes';
import {
  MAX_PROJECT_FILE_BYTES, oversizedProjectSaveReason, serializeProject,
} from './project-file';
import { MAX_TEXTURE_FILE_BYTES } from './textures';
import { crc32 } from './zip-store';

const diagnosticPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=';
type DiagnosticCategory = 'imported textures' | 'imported icons' | 'notes';

function diagnosticBytes(project: MapProject): number {
  return new TextEncoder().encode(serializeProject(project)).length;
}

function diagnosticContribution(project: MapProject, category: DiagnosticCategory): number {
  const payload = JSON.parse(serializeProject(project)) as {
    assets?: unknown; textures?: unknown; settings: { description?: string };
    symbols: { name?: string; description?: string }[];
    labels: { name?: string; description?: string }[];
    regions: { name?: string; description?: string }[];
  };
  const full = new TextEncoder().encode(JSON.stringify(payload)).length;
  if (category === 'imported textures') delete payload.textures;
  else if (category === 'imported icons') delete payload.assets;
  else {
    delete payload.settings.description;
    for (const item of [...payload.symbols, ...payload.labels, ...payload.regions]) {
      delete item.name;
      delete item.description;
    }
  }
  return full - new TextEncoder().encode(JSON.stringify(payload)).length;
}

function diagnosticLargePng(): string {
  const original = Uint8Array.from(atob(diagnosticPng.slice(PNG_DATA_URL_PREFIX.length)), (character) => character.charCodeAt(0));
  const bytes = new Uint8Array(MAX_TEXTURE_FILE_BYTES);
  const insert = original.length - 12;
  bytes.set(original.subarray(0, insert));
  const length = bytes.length - original.length - 12;
  const view = new DataView(bytes.buffer);
  view.setUint32(insert, length);
  bytes.set(new TextEncoder().encode('tEXtComment\0'), insert + 4);
  bytes.fill(97, insert + 16, insert + 8 + length);
  view.setUint32(insert + 8 + length, crc32(bytes.subarray(insert + 4, insert + 8 + length)));
  bytes.set(original.subarray(insert), insert + 12 + length);
  return PNG_DATA_URL_PREFIX + encodeBase64(bytes);
}

function diagnosticFillerPath(): PlacedPath {
  return {
    kind: 'road', width: 4,
    points: Array.from({ length: MAX_PATH_POINTS }, (_unused, index) => ({
      x: index % 2 ? 100.12345678901234 : 20.12345678901234,
      y: index % 2 ? 110.12345678901234 : 30.12345678901234,
    })),
  };
}

function equalDiagnosticCategories(): MapProject {
  const project = createMapProject({ width: 128, height: 128 });
  project.settings.name = 'T';
  const data = diagnosticLargePng();
  project.assets = [{ id: 'icon-1', name: 'Icon', data }];
  project.textures = { land: { name: 'Paper', data } };
  const iconBytes = diagnosticContribution(project, 'imported icons');
  const textureBytes = diagnosticContribution(project, 'imported textures');
  project.textures.land!.name += 'p'.repeat(iconBytes - textureBytes);
  project.symbols.push({ kind: 'castle', x: 20, y: 20, scale: 1, name: 'Keep' });
  project.labels.push({
    text: 'Visible text is not a note', x: 8, y: 8, size: 8, font: 'serif',
    bold: false, italic: false, color: 'ink', halo: false, letterSpacing: 0, name: 'Label note',
  });
  project.regions.push({
    kind: 'kingdom', color: 'gold', borderStyle: 'solid', name: 'Region note',
    points: [{ x: 2, y: 2 }, { x: 14, y: 2 }, { x: 14, y: 14 }],
  });
  project.settings.description = 'n';
  while (iconBytes - diagnosticContribution(project, 'notes') > MAX_NOTE_DESCRIPTION_LENGTH - 1) {
    project.symbols.push({
      kind: 'tower', x: 20, y: 20, scale: 1,
      description: 'n'.repeat(Math.floor(MAX_NOTE_DESCRIPTION_LENGTH / 2)),
    });
  }
  project.settings.description += 'n'.repeat(iconBytes - diagnosticContribution(project, 'notes'));
  const categories: DiagnosticCategory[] = ['imported textures', 'imported icons', 'notes'];
  for (const category of categories) expect(diagnosticContribution(project, category)).toBe(iconBytes);
  const target = iconBytes * 50;
  const filler = {
    text: 'X', x: 8, y: 8, size: 8, font: 'serif' as const, bold: false, italic: false,
    color: 'ink' as const, halo: false, letterSpacing: 0,
  };
  const baseBytes = diagnosticBytes(project);
  project.labels.push({ ...filler });
  const increment = diagnosticBytes(project) - baseBytes;
  project.labels.pop();
  const path = diagnosticFillerPath();
  project.paths.push(path);
  const firstPathBytes = diagnosticBytes(project);
  project.paths.push(path);
  const pathIncrement = diagnosticBytes(project) - firstPathBytes;
  const pathCount = 1 + Math.floor((target - firstPathBytes) / pathIncrement);
  project.paths = Array.from({ length: pathCount }, () => path);
  let remaining = target - diagnosticBytes(project);
  expect(increment).toBeLessThan(200);
  while (remaining > 199) {
    project.labels.push({ ...filler });
    remaining -= increment;
  }
  expect(remaining).toBeGreaterThanOrEqual(0);
  expect(remaining).toBeLessThan(200);
  project.settings.name += 't'.repeat(remaining);
  expect(diagnosticBytes(project)).toBe(target);
  expect(target).toBeGreaterThan(MAX_PROJECT_FILE_BYTES);
  return project;
}

describe('CL1 serialized Save contributor diagnostics', () => {
  it('CL1 includes categories at exactly two percent and breaks equal-byte ties textures icons notes', () => {
    const project = equalDiagnosticCategories();
    const size = diagnosticBytes(project);
    const categories: DiagnosticCategory[] = ['imported textures', 'imported icons', 'notes'];
    for (const category of categories) expect(diagnosticContribution(project, category) * 50).toBe(size);
    const reason = oversizedProjectSaveReason(project, size);
    const positions = categories.map((category) => reason.indexOf(category));
    for (const position of positions) expect(position).toBeGreaterThanOrEqual(0);
    expect(positions[0]).toBeLessThan(positions[1]);
    expect(positions[1]).toBeLessThan(positions[2]);
    project.labels[0].text += 'x';
    const belowThreshold = oversizedProjectSaveReason(project, diagnosticBytes(project));
    for (const category of categories) expect(belowThreshold).not.toContain(category);
  }, 60000);

  it('CL1 omits a contributor clause when an oversized path-only file has no qualifying categories', () => {
    const project = createMapProject({ width: 128, height: 128 });
    const path = diagnosticFillerPath();
    project.paths.push(path);
    const first = diagnosticBytes(project);
    project.paths.push(path);
    const increment = diagnosticBytes(project) - first;
    const count = 1 + Math.ceil((MAX_PROJECT_FILE_BYTES + 1 - first) / increment);
    project.paths = Array.from({ length: count }, () => path);
    const size = diagnosticBytes(project);
    expect(size).toBeGreaterThan(MAX_PROJECT_FILE_BYTES);
    const reason = oversizedProjectSaveReason(project, size);
    expect(reason.replace(/\.$/, '')).toBe(
      `the project is ${(size / (1024 * 1024)).toFixed(1)} MiB, above the ${(MAX_PROJECT_FILE_BYTES / (1024 * 1024)).toFixed(1)} MiB limit`,
    );
  }, 60000);
});
