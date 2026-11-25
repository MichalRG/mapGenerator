import {
  isLabelFont,
  labelCssFont,
  labelFontEntry,
  type LabelFont,
  type PlacedLabel,
} from './labels';
import { createMapProject } from './map-project';
import { parseProjectFile, serializeProject } from './project-file';

const FANTASY_IDS = [
  'uncial-antiqua',
  'medieval-sharp',
  'im-fell-dw-pica',
  'cinzel-decorative',
  'pirata-one',
  'almendra',
] as const;

function label(font: string, bold = false, italic = false): PlacedLabel {
  // The cast permits the approved persisted IDs to be exercised on the pre-feature base.
  return {
    text: 'Northmere',
    x: 32,
    y: 24,
    size: 20,
    font: font as LabelFont,
    bold,
    italic,
    color: 'ink',
    halo: true,
    letterSpacing: 2,
    curve: 60,
  };
}

describe('N1 font file contract and requested styles', () => {
  it('N1 round-trips every fantasy ID and style combination without a format migration', () => {
    const project = createMapProject({ width: 64, height: 48 });
    const oldVersion = (
      JSON.parse(serializeProject(project)) as { version: number }
    ).version;
    for (const id of FANTASY_IDS)
      for (const bold of [false, true])
        for (const italic of [false, true])
          project.labels.push(label(id, bold, italic));
    const saved = serializeProject(project);
    expect((JSON.parse(saved) as { version: number }).version).toBe(oldVersion);
    const opened = parseProjectFile(saved);
    expect(opened.ok, opened.ok ? '' : opened.error).toBe(true);
    if (!opened.ok) return;
    expect(opened.project.labels).toEqual(project.labels);
  });

  it('N1 retains legacy system fonts and their exact CSS stacks', () => {
    const project = createMapProject({ width: 64, height: 48 });
    project.labels.push(label('serif'), label('sans', true, true));
    const result = parseProjectFile(serializeProject(project));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.project.labels).toEqual(project.labels);
    expect(labelFontEntry('serif')?.family).toBe(
      '"Palatino Linotype", Palatino, "Book Antiqua", Georgia, "Times New Roman", serif',
    );
    expect(labelFontEntry('sans')?.family).toBe(
      '"Segoe UI", "Helvetica Neue", Arial, sans-serif',
    );
  });

  it('N1 preserves requested bold and italic flags for every fantasy family including synthetic styles', () => {
    for (const id of FANTASY_IDS) {
      expect(isLabelFont(id), id).toBe(true);
      for (const bold of [false, true])
        for (const italic of [false, true]) {
          const style = label(id, bold, italic);
          const css = labelCssFont(style);
          expect(
            css.startsWith(
              `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${style.size}px `,
            ),
          ).toBe(true);
          expect(css).toContain(labelFontEntry(id)!.family);
          expect(style).toEqual(label(id, bold, italic));
        }
    }
  });
});
