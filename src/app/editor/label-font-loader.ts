import type { LabelLayoutMetrics } from '../map/label-geometry';
import {
  labelCssFont,
  labelCurve,
  labelFontEntry,
  type PlacedLabel,
} from '../map/labels';
import type {
  BundledLabelFace,
  LabelFontStyle,
  LoadedLabelFontFace,
} from './label-fonts';

export function matchBundledLabelFace(
  style: LabelFontStyle,
): BundledLabelFace | undefined {
  const regular = REGULAR.get(style.font);
  if (!regular) return undefined;
  let path = regular;
  if (style.font === 'almendra') {
    if (style.italic) path = 'almendra/Almendra-Italic.ttf';
    else if (style.bold) path = 'almendra/Almendra-Bold.ttf';
  } else if (style.font === 'cinzel-decorative' && style.bold) {
    path = 'cinzeldecorative/CinzelDecorative-Bold.ttf';
  }
  return {
    path,
    family: labelFontEntry(style.font)!.family.split(',')[0].replace(/"/g, ''),
    weight: path.endsWith('-Bold.ttf') ? '700' : '400',
    style: path.endsWith('-Italic.ttf') ? 'italic' : 'normal',
  };
}

export async function prepareLabelFonts(
  styles: readonly LabelFontStyle[],
): Promise<readonly LoadedLabelFontFace[]> {
  const faces = new Map<string, BundledLabelFace>();
  for (const style of styles) {
    const face = matchBundledLabelFace(style);
    if (face) faces.set(face.path, face);
  }
  return Promise.all([...faces.values()].map(loadFace));
}

export function labelFontMetrics(
  label: PlacedLabel,
): LabelLayoutMetrics | undefined {
  const face = matchBundledLabelFace(label);
  if (!face || typeof document === 'undefined' || !document.fonts)
    return undefined;
  const resources = currentResources();
  if (!resources.faces.get(face.path)?.ready) return undefined;
  const key = [
    label.text,
    label.font,
    label.bold,
    label.italic,
    label.size,
    label.letterSpacing,
    labelCurve(label),
  ].join('\0');
  const cached = resources.metrics.get(label);
  if (cached?.key === key) return cached.value;
  const ctx = (resources.context ??= document
    .createElement('canvas')
    .getContext('2d'));
  if (!ctx) throw new Error(`The font "${face.family}" could not be measured.`);
  ctx.font = labelCssFont(label);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.letterSpacing = `${label.letterSpacing}px`;
  const run = ctx.measureText(label.text);
  let baselineOffset = -run.alphabeticBaseline;
  if (!Number.isFinite(baselineOffset)) {
    ctx.textBaseline = 'alphabetic';
    baselineOffset =
      ctx.measureText(label.text).actualBoundingBoxAscent -
      run.actualBoundingBoxAscent;
    ctx.textBaseline = 'middle';
  }
  ctx.letterSpacing = '0px';
  const glyphs = Array.from(label.text).map((ch) => ctx.measureText(ch));
  const advances = glyphs.map((g) => g.width + label.letterSpacing);
  const width = labelCurve(label)
    ? advances.reduce((a, b) => a + b, 0)
    : run.width;
  const overhang = Math.max(
    0,
    ...glyphs.map((g) =>
      Math.max(
        g.actualBoundingBoxLeft - g.width / 2,
        g.actualBoundingBoxRight - g.width / 2,
      ),
    ),
  );
  const value: LabelLayoutMetrics = {
    width,
    left: run.actualBoundingBoxLeft,
    right: run.actualBoundingBoxRight,
    ascent: Math.max(
      run.actualBoundingBoxAscent,
      ...glyphs.map((g) => g.actualBoundingBoxAscent),
    ),
    descent: Math.max(
      run.actualBoundingBoxDescent,
      ...glyphs.map((g) => g.actualBoundingBoxDescent),
    ),
    advances,
    overhang,
    baselineOffset,
  };
  resources.metrics.set(label, { key, value });
  return value;
}

const REGULAR = new Map<string, string>([
  ['uncial-antiqua', 'uncialantiqua/UncialAntiqua-Regular.ttf'],
  ['medieval-sharp', 'medievalsharp/MedievalSharp.ttf'],
  ['im-fell-dw-pica', 'imfelldwpica/IMFePIrm28P.ttf'],
  ['cinzel-decorative', 'cinzeldecorative/CinzelDecorative-Regular.ttf'],
  ['pirata-one', 'pirataone/PirataOne-Regular.ttf'],
  ['almendra', 'almendra/Almendra-Regular.ttf'],
]);

interface FaceLoad {
  promise: Promise<LoadedLabelFontFace>;
  ready: boolean;
}

interface FontResources {
  faces: Map<string, FaceLoad>;
  metrics: WeakMap<PlacedLabel, { key: string; value: LabelLayoutMetrics }>;
  context: CanvasRenderingContext2D | null;
}

const resourcesBySet = new WeakMap<FontFaceSet, FontResources>();

function currentResources(): FontResources {
  const fonts = document.fonts;
  let resources = resourcesBySet.get(fonts);
  if (!resources) {
    resources = { faces: new Map(), metrics: new WeakMap(), context: null };
    resourcesBySet.set(fonts, resources);
  }
  return resources;
}

function loadFace(face: BundledLabelFace): Promise<LoadedLabelFontFace> {
  const fonts = document.fonts;
  if (!fonts || typeof FontFace === 'undefined') {
    return Promise.reject(
      new Error(
        `The font "${face.family}" could not be loaded: font loading is unavailable.`,
      ),
    );
  }
  const resources = currentResources();
  const existing = resources.faces.get(face.path);
  if (existing) return existing.promise;
  const entry: FaceLoad = {
    ready: false,
    promise: (async () => {
      try {
        const response = await fetch(
          new URL(`fonts/${face.path}`, document.baseURI),
        );
        if (
          !response.ok ||
          response.headers.get('Content-Type')?.includes('text/html')
        ) {
          throw new Error('the asset could not be read');
        }
        const bytes = await response.arrayBuffer();
        const decoded = await new FontFace(face.family, bytes, {
          weight: face.weight,
          style: face.style,
        }).load();
        fonts.add(decoded);
        return { ...face, bytes: new Uint8Array(bytes) };
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        throw new Error(
          `The font "${face.family}" (${face.path}) could not be loaded: ${detail}`,
        );
      }
    })().then((loaded) => {
      entry.ready = true;
      return loaded;
    }),
  };
  resources.faces.set(face.path, entry);
  return entry.promise;
}
