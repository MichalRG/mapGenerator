import { TestBed } from '@angular/core/testing';
import { createMapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import type { SymbolIcon } from '../map/symbol-render';
import { EditorStore } from './editor-store';
import { IconDecoder } from './icon-decoder';
import { IconImporter, type IconFile } from './icon-import';

/**
 * A2 AC7: an SVG icon whose 'url(' is hidden behind a zero-padded character reference is rejected on
 * import and on Open, with the existing message patterns.
 */

const PADDED_URL = '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect fill="&#x000000075;rl(http://example.com/x)" width="8" height="8"/></svg>';
const PADDED_DECIMAL = '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect fill="&#00000000117;rl(http://example.com/x)" width="8" height="8"/></svg>';

function svgFile(name: string, text: string): IconFile {
  const bytes = new TextEncoder().encode(text);
  return {
    name,
    type: 'image/svg+xml',
    size: bytes.length,
    arrayBuffer: () => Promise.resolve(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)),
  };
}

function svgDataUrl(text: string): string {
  let binary = '';
  for (const b of new TextEncoder().encode(text)) binary += String.fromCharCode(b);
  return 'data:image/svg+xml;base64,' + btoa(binary);
}

describe('a padded url( reference in an imported SVG icon', () => {
  const decoder = {
    decode: vi.fn((url: string): Promise<SymbolIcon> =>
      Promise.resolve({ image: { url } as unknown as CanvasImageSource, width: 8, height: 8 }),
    ),
  };

  beforeEach(() => {
    decoder.decode.mockClear();
    TestBed.configureTestingModule({ providers: [EditorStore, IconImporter, { provide: IconDecoder, useValue: decoder }] });
  });

  it('is rejected on import with the external resource message and adds no icon', async () => {
    const store = TestBed.inject(EditorStore);
    const importer = TestBed.inject(IconImporter);
    const project = store.project;
    const hex = await importer.importFiles([svgFile('padded.svg', PADDED_URL)]);
    expect(hex.added).toEqual([]);
    expect(hex.message).toBe('Could not import icon "padded.svg": the SVG references an external resource.');
    const decimal = await importer.importFiles([svgFile('decimal.svg', PADDED_DECIMAL)]);
    expect(decimal.added).toEqual([]);
    expect(decimal.message).toBe('Could not import icon "decimal.svg": the SVG references an external resource.');
    expect(store.project).toBe(project);
    expect((project as unknown as { assets?: unknown }).assets).toBeUndefined();
    expect(decoder.decode).not.toHaveBeenCalled();
  });
});

describe('a padded url( reference in an SVG icon of a project file', () => {
  it('is rejected on Open with the located safe-SVG message', () => {
    for (const text of [PADDED_URL, PADDED_DECIMAL]) {
      const file = JSON.parse(serializeProject(createMapProject({ width: 256, height: 256 }))) as Record<string, unknown>;
      file['assets'] = [{ id: 'icon-1', name: 'Padded', data: svgDataUrl(text) }];
      const result = parseProjectFile(JSON.stringify(file));
      expect(result.ok).toBe(false);
      expect(result.ok ? '' : result.error).toBe(
        'assets[0].data must be a safe SVG image: the SVG references an external resource',
      );
    }
  });
});
