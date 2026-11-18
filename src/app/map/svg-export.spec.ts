import { projectFileName } from './project-file';
import { MAX_SVG_EXPORT_BYTES, SVG_TOO_LARGE, svgExportFileName } from './svg-export';

/**
 * The SVG export rules that are plain values (P1 EXPORT X3, AC2, AC24): the download name, which is the
 * project-based PNG name with '.svg', never with a scale suffix, and the size cap with its message.
 */

describe('svgExportFileName', () => {
  it('turns a project name into a lower-case file name ending in .svg', () => {
    expect(svgExportFileName('Northmere')).toBe('northmere.svg');
  });

  it('names a blank project untitled-map.svg', () => {
    expect(svgExportFileName('')).toBe('untitled-map.svg');
    expect(svgExportFileName('   ')).toBe('untitled-map.svg');
  });

  it('uses the same base as the PNG name, for names with accents, symbols and angle brackets', () => {
    for (const name of ['Ünïcode & <Map>', 'My Kingdom', 'a'.repeat(300), '../../etc/passwd', 'Map.svg']) {
      const png = projectFileName(name, 'png');
      const expected = `${png.slice(0, png.length - '.png'.length)}.svg`;
      expect(svgExportFileName(name), name).toBe(expected);
    }
  });

  it('never adds a scale suffix', () => {
    expect(svgExportFileName('Northmere')).not.toContain('@');
  });
});

describe('SVG size cap', () => {
  it('is 16 MiB, with the message the status line shows', () => {
    expect(MAX_SVG_EXPORT_BYTES).toBe(16 * 1024 * 1024);
    expect(SVG_TOO_LARGE).toBe('the SVG would be larger than 16 MiB');
  });
});
