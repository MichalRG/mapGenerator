import { copyLegend, legendValidationError, type MapLegend } from './map-legend';
import {
  MAX_ICONS,
  MAX_ICON_DATA_TOTAL,
  MAX_ICON_FILE_BYTES,
  MAX_ICON_NAME_LENGTH,
  iconContentFault,
  iconDataTotal,
  inspectIconDataUrl,
  isAssetId,
  projectAssets,
  type MapAsset,
} from './assets';
import { base64Length, decodeBase64, encodeBase64 } from './base64';
import { copyGenerationProvenance, validateGenerationProvenance } from './generation-provenance';
import { readAtlasGeneration } from './atlas-themes';
import { copyBiomeLooks, isBiomeColor, isBiomeShade, isTextureBiome, type BiomeLook } from './biome-looks';
import { BIOME_TYPES, BiomeCode, TERRAIN_TYPES, TerrainCode } from './catalog';
import {
  MAX_LABELS,
  MAX_LABEL_CURVE,
  MAX_LABEL_LETTER_SPACING,
  MAX_LABEL_SIZE,
  MAX_LABEL_TEXT_LENGTH,
  MIN_LABEL_CURVE,
  MIN_LABEL_LETTER_SPACING,
  MIN_LABEL_SIZE,
  copyPlacedLabel,
  isLabelBackground,
  isLabelColor,
  isLabelFont,
  isLabelText,
  type PlacedLabel,
} from './labels';
import { CREST_OPACITY_STEP, MAX_CREST_OPACITY, MIN_CREST_OPACITY, isCrestItem, isCrestOpacity } from './crests';
import { MAP_LAYERS, isMapLayer, projectHiddenLayers, projectLockedLayers, type MapLayer } from './layers';
import { ITEM_LAYERS, compactLayerOrder, isDefaultLayerOrder, isItemLayer, isLayerOrder, projectLayerOrder, type ItemLayer } from './layer-order';
import { copyPlacedRegion, isRegionKind, isRegionColor, isRegionBorderStyle, isRegionCustomColor, isRegionBorderWidth, isRegionFillOpacity, regionPaletteColor, DEFAULT_REGION_BORDER_WIDTH, DEFAULT_REGION_FILL_OPACITY, MAX_REGIONS, MIN_REGION_POINTS, MAX_REGION_POINTS, type PlacedRegion } from './regions';
import { regionThemeBorderColor } from './region-render';
import {
  BORDER_COLOR_KEYS, isBorderFrameShape, isBorderFrameStyle, isBorderOrnament, isCompassStyle, isFrameCornerDepth, normalizeBorderColor,
  projectBorderFrame, projectCompassRose, type BorderFrameOptions,
} from './map-decorations';
import { isWaterColor, isWaterTextureVariant, projectWaterColors, projectWaterTextureRandomise, projectWaterTextures, WATER_TEXTURE_VARIANTS, type WaterTextureVariant } from './water-textures';
import { MAX_SCALE_DISTANCE, MAX_SCALE_UNIT_LENGTH, MIN_SCALE_DISTANCE, isScaleDistance, isScaleUnit, projectMapScale, projectScaleBar } from './map-scale';
import { MAX_GRID_SIZE, MIN_GRID_SIZE, GRID_SHAPES, isGridShape, isGridSize, projectGrid } from './map-grid';
import { CELL_SIZE, MAP_PROJECT_VERSION, MAX_MAP_DIMENSION, projectDescription, projectSoftCoast, projectSoftCoastStyle, isDefaultSoftCoastStyle, isSoftCoastMultiplier, isCoastColor, projectCoastlineColor, MIN_SOFT_COAST_MULTIPLIER, MAX_SOFT_COAST_MULTIPLIER, projectBiomeTextures, type MapProject, type MapSettings } from './map-project';
import { itemNotes, isNoteName, isNoteDescription, MAX_NOTE_NAME_LENGTH, MAX_NOTE_DESCRIPTION_LENGTH, type PlaceNotes } from './place-notes';
import {
  MAX_PATHS,
  MAX_PATH_POINTS,
  MAX_PATH_WIDTH,
  MIN_PATH_POINTS,
  MIN_PATH_WIDTH,
  isPathKind,
  isPathLineStyle,
  isPathColor,
  defaultPathLineStyle,
  pathKindHasLineStyle,
  type PlacedPath,
} from './paths';
import {
  CUSTOM_SYMBOL_KIND,
  MAX_SYMBOLS,
  MAX_SYMBOL_SCALE,
  MIN_SYMBOL_SCALE,
  isSymbolShade,
  isCustomSymbol,
  isSymbolKind,
  type PlacedSymbol,
} from './symbols';
import {
  MAX_TEXTURE_FILE_BYTES,
  MAX_TEXTURE_NAME_LENGTH,
  TEXTURE_AREAS,
  inspectTextureDataUrl,
  isTextureArea,
  projectTextures,
  type MapTexture,
  type ProjectTextures,
} from './textures';
import { MAP_THEMES, isMapTheme, projectTheme, pathThemeColor, type MapTheme } from './themes';
import { MAX_WILDS_CODE, anyWilds } from './wilds';
import { SYMBOL_ATTRIBUTES, SYMBOL_ATTRIBUTE_KEYS, setSymbolAttributeField } from './symbol-attributes';

/**
 * Versioned JSON project files. Pure TypeScript: no DOM, Angular or Konva.
 * Opened files are untrusted, so parseProjectFile validates everything and builds a brand-new
 * MapProject from validated primitives only.
 */

export const PROJECT_FILE_FORMAT = 'fantasy-map-generator/project';
export const PROJECT_FILE_VERSION = 3;
export const DETAIL_PROJECT_FILE_VERSION = 4;
export const MAX_PROJECT_FILE_BYTES = 16 * 1024 * 1024;
/** Reason given for a file over MAX_PROJECT_FILE_BYTES; derived from the limit so the two cannot drift. */
export const PROJECT_FILE_TOO_LARGE_REASON = `the file is larger than ${MAX_PROJECT_FILE_BYTES / (1024 * 1024)} MiB`;
export const MAX_PROJECT_NAME_LENGTH = 200;

export type ProjectFileResult = { ok: true; project: MapProject } | { ok: false; error: string };

const FILE_KEYS = [
  'format',
  'version',
  'width',
  'height',
  'cellSize',
  'columns',
  'rows',
  'terrain',
  'biome',
  // Optional (version 2 and later): written only while some cell holds Wilds, directly after biome.
  'wilds',
  'cracks',
  // Optional (A1): written only when the project has icons, directly before symbols.
  'assets',
  // Optional (A2): written only when the project has textures, after assets and before symbols.
  'textures',
  'symbols',
  'paths',
  'labels',
  'regions',
  'legend',
  'settings',
] as const;
const FILE_KEY_SET: ReadonlySet<string> = new Set(FILE_KEYS);
// A built-in symbol has kind, a custom symbol (A1) has asset instead; never both.
const SYMBOL_KEY_SET: ReadonlySet<string> = new Set(['kind', 'asset', 'x', 'y', 'scale', 'rotation', 'mirror', 'shade', 'crest', 'opacity', ...SYMBOL_ATTRIBUTE_KEYS]);
const ASSET_KEY_SET: ReadonlySet<string> = new Set(['id', 'name', 'data']);
const PATH_KEY_SET: ReadonlySet<string> = new Set(['kind', 'width', 'points', 'lineStyle', 'color', 'cliffSide']);
const POINT_KEY_SET: ReadonlySet<string> = new Set(['x', 'y']);
const REGION_KEY_SET = new Set(['kind', 'color', 'borderStyle', 'points', 'name', 'description', 'borderColor', 'fillColor', 'borderWidth', 'fillOpacity']);
// letterSpacing is optional when reading (absent means 0) and always written. curve (C1) is optional
// when reading (absent or 0 means straight) and written, as the eleventh key, only when not 0.
const LABEL_KEY_SET: ReadonlySet<string> = new Set([
  'text',
  'x',
  'y',
  'size',
  'font',
  'bold',
  'italic',
  'color',
  'halo',
  'letterSpacing',
  'curve',
  'background',
]);

function allowedCodes(entries: readonly { code: number }[]): Uint8Array {
  const table = new Uint8Array(256);
  for (const entry of entries) table[entry.code] = 1;
  return table;
}
const TERRAIN_ALLOWED = allowedCodes(TERRAIN_TYPES);
const BIOME_ALLOWED = allowedCodes(BIOME_TYPES);

/** The allow-listed keys of the settings object. */
const SETTINGS_KEYS: ReadonlySet<string> = new Set(['name', 'theme', 'borderFrame', 'borderFrameStyle', 'borderFrameOptions', 'compassRose', 'compassStyle', 'compassPosition', 'softCoast', 'biomeTextures', 'smoothBiomeTransitions', 'biomeLooks', 'hiddenLayers', 'lockedLayers', 'layerOrder']);
const SYMBOL_METADATA_KEYS = new Set([...SYMBOL_KEY_SET, 'name', 'description']);
const LABEL_METADATA_KEYS = new Set([...LABEL_KEY_SET, 'name', 'description']);
const SETTINGS_METADATA_KEYS = new Set([...SETTINGS_KEYS, 'description', 'generation', 'atlasGeneration', 'mapScale', 'scaleBar', 'grid', 'waterTextures', 'waterTextureRandomise', 'softCoastStyle', 'coastlineColor', 'waterColors']);

/**
 * settings.theme is written only when the theme is not Coloured, after the name; then borderFrame and
 * compassRose (P1 THEME T3), each only when true. A project with both off is written as before T3.
 */
function serializeSettings(project: MapProject): MapSettings {
  const theme = projectTheme(project);
  const settings: MapSettings = theme === 'coloured' ? { name: project.settings.name } : { name: project.settings.name, theme };
  const description = projectDescription(project);
  if (description) settings.description = description;
  if (projectBorderFrame(project)) settings.borderFrame = true;
  const frameStyle = project.settings.borderFrameStyle;
  if (isBorderFrameStyle(frameStyle) && frameStyle !== 'classic') settings.borderFrameStyle = frameStyle;
  const frameOptions = project.settings.borderFrameOptions;
  if (frameOptions && Object.keys(frameOptions).length) settings.borderFrameOptions = { ...frameOptions };
  if (projectCompassRose(project)) settings.compassRose = true;
  if (project.settings.compassStyle && project.settings.compassStyle !== 'classic') settings.compassStyle = project.settings.compassStyle;
  if (project.settings.compassPosition) settings.compassPosition = { ...project.settings.compassPosition };
  const mapScale = projectMapScale(project);
  if (mapScale) {
    settings.mapScale = { distance: mapScale.distance, unit: mapScale.unit };
    if (projectScaleBar(project)) settings.scaleBar = true;
  }
  const grid = projectGrid(project);
  if (grid) settings.grid = { shape: grid.shape, size: grid.size };
  const coastlineColor = projectCoastlineColor(project);
  if (coastlineColor) settings.coastlineColor = coastlineColor;
  if (projectSoftCoast(project)) {
    settings.softCoast = true;
    const style = projectSoftCoastStyle(project);
    // Strength and width are always written with the style, so files without colours stay as before.
    if (!isDefaultSoftCoastStyle(style)) settings.softCoastStyle = { ...style };
  }
  if (projectBiomeTextures(project)) settings.biomeTextures = true;
  if (project.settings.smoothBiomeTransitions === true) settings.smoothBiomeTransitions = true;
  const looks = copyBiomeLooks(project.settings.biomeLooks);
  if (Object.keys(looks).length) settings.biomeLooks = looks;
  const waterTextures = projectWaterTextures(project);
  if (waterTextures) settings.waterTextures = { ...waterTextures };
  const waterTextureRandomise = projectWaterTextureRandomise(project);
  if (waterTextureRandomise) settings.waterTextureRandomise = { ...waterTextureRandomise };
  const waterColors = projectWaterColors(project);
  if (waterColors) settings.waterColors = { ...waterColors };
  // P1 LAYERS L1: only while some layer is hidden, so files with every layer visible stay unchanged.
  const hidden = projectHiddenLayers(project);
  if (hidden.length > 0) settings.hiddenLayers = hidden;
  // P1 LAYERS L2: after hiddenLayers, only while some layer is locked.
  const locked = projectLockedLayers(project);
  if (locked.length > 0) settings.lockedLayers = locked;
  // P1 LAYERS L3: the last settings key, only while the item-layer order differs from the default.
  // Compact: Resources and Crests are written only once moved from where legacy orders put them.
  const order = projectLayerOrder(project);
  if (!isDefaultLayerOrder(order)) settings.layerOrder = compactLayerOrder(order);
  if (project.settings.detailOf) settings.detailOf = { ...project.settings.detailOf };
  if (project.settings.detailSeed !== undefined) settings.detailSeed = project.settings.detailSeed;
  if (project.settings.generation) settings.generation = copyGenerationProvenance(project.settings.generation);
  if (project.settings.atlasGeneration) settings.atlasGeneration = { ...project.settings.atlasGeneration };
  return settings;
}

function parseBorderFrameOptions(raw: unknown): BorderFrameOptions | undefined {
  if (raw === undefined) return undefined;
  if (!isPlainObject(raw)) reject('settings.borderFrameOptions must be an object');
  const options: BorderFrameOptions = {};
  for (const key of BORDER_COLOR_KEYS) {
    const color = own(raw, key);
    if (color === undefined) continue;
    const normalized = normalizeBorderColor(color);
    if (!normalized) reject(`settings.borderFrameOptions.${key} must be a six-digit RGB colour`);
    options[key] = normalized;
  }
  const ornament = own(raw, 'ornament');
  if (ornament !== undefined) {
    if (!isBorderOrnament(ornament)) reject('settings.borderFrameOptions.ornament is unknown');
    options.ornament = ornament;
  }
  const shape = own(raw, 'shape');
  if (shape !== undefined) {
    if (!isBorderFrameShape(shape)) reject('settings.borderFrameOptions.shape is unknown');
    options.shape = shape;
  }
  const depth = own(raw, 'cornerDepth');
  if (depth !== undefined) {
    if (!isFrameCornerDepth(depth)) reject('settings.borderFrameOptions.cornerDepth is out of range');
    options.cornerDepth = depth;
  }
  if (Object.keys(raw).length !== Object.keys(options).length) reject('settings.borderFrameOptions has an unknown key');
  return Object.keys(options).length ? options : undefined;
}

function serializeSymbol(s: PlacedSymbol): Record<string, unknown> {
  const record: Record<string, unknown> = isCustomSymbol(s)
    ? { asset: s.asset, x: s.x, y: s.y, scale: s.scale, ...itemNotes(s) }
    : { kind: s.kind, x: s.x, y: s.y, scale: s.scale, ...itemNotes(s) };
  if (s.rotation !== undefined) record['rotation'] = s.rotation;
  if (s.mirror !== undefined) record['mirror'] = s.mirror;
  if (s.shade !== undefined && s.shade !== 0) record['shade'] = s.shade;
  // Crests layer: an imported crest is marked; an opacity is written only below 1.
  if (s.crest === true && isCustomSymbol(s)) record['crest'] = true;
  if (s.opacity !== undefined && s.opacity !== 1) record['opacity'] = s.opacity;
  // Skin tone, species, roof, sail, fruit: written only on a kind that carries it and only when not the default.
  for (const attribute of SYMBOL_ATTRIBUTES) {
    const value = s[attribute.key];
    if (value !== undefined && value !== attribute.defaultValue && attribute.supports(s.kind)) record[attribute.key] = value;
  }
  return record;
}

function serializeAssets(assets: readonly MapAsset[]): Record<string, unknown>[] {
  return assets.map((a) => ({ id: a.id, name: a.name, data: a.data }));
}

export function oversizedProjectSaveReason(project: MapProject, sizeBytes: number): string {
  const encoder = new TextEncoder();
  const propertyBytes = (fields: object): number => {
    const json = JSON.stringify(fields);
    // Each optional field removes its preceding comma along with its key and value.
    return json === '{}' ? 0 : encoder.encode(json).length - 1;
  };
  const assets = projectAssets(project), textures = projectTextures(project);
  let notesBytes = propertyBytes(projectDescription(project) ? { description: projectDescription(project) } : {});
  for (const items of [project.symbols, project.labels, project.regions]) {
    for (const item of items) notesBytes += propertyBytes(itemNotes(item));
  }
  const categories = [
    { name: 'imported textures', bytes: propertyBytes(textures.land || textures.sea ? { textures } : {}) },
    { name: 'imported icons', bytes: propertyBytes(assets.length ? { assets: serializeAssets(assets) } : {}) },
    { name: 'notes', bytes: notesBytes },
  ].filter((category) => category.bytes * 50 >= sizeBytes && category.bytes > 0)
    .sort((a, b) => b.bytes - a.bytes);
  const mib = 1024 * 1024;
  const reason = `the project is ${(sizeBytes / mib).toFixed(1)} MiB, above the ${(MAX_PROJECT_FILE_BYTES / mib).toFixed(1)} MiB limit`;
  return categories.length ? `${reason}; largest contributors: ${categories.map((category) => category.name).join(', ')}` : reason;
}

export function serializeProject(project: MapProject): string {
  const assets = projectAssets(project);
  // Built in key order; the assets slot (A1) only with icons, so files without icons are unchanged.
  const head: Record<string, unknown> = {
    format: PROJECT_FILE_FORMAT,
    version: project.settings.detailOf || project.paths.some((p) => p.geometry === 'linear') ? DETAIL_PROJECT_FILE_VERSION : PROJECT_FILE_VERSION,
    width: project.width,
    height: project.height,
    cellSize: CELL_SIZE,
    columns: Math.ceil(project.width / CELL_SIZE),
    rows: Math.ceil(project.height / CELL_SIZE),
    terrain: encodeBase64(project.terrain),
    biome: encodeBase64(project.biome),
  };
  // Only Land cells may hold Wilds in a file, so any other value is written as 0.
  if (project.wilds?.length === project.terrain.length) {
    const wilds = project.wilds.map((w, i) => (project.terrain[i] === TerrainCode.Land ? w : 0));
    if (anyWilds(wilds)) head['wilds'] = encodeBase64(wilds);
  }
  if (project.cracks?.length === project.terrain.length) {
    const cracks = project.cracks.map((c, i) => project.terrain[i] === TerrainCode.Land ? c : 0);
    if (cracks.some(Boolean)) head['cracks'] = encodeBase64(cracks);
  }
  if (assets.length > 0) head['assets'] = serializeAssets(assets);
  // The textures slot (A2) only with textures, land then sea, each entry as name then data.
  const textures = projectTextures(project);
  if (textures.land || textures.sea) head['textures'] = textures;
  const file = {
    ...head,
    // New plain objects with a fixed key order, so runtime-only properties never reach the file.
    symbols: project.symbols.map(serializeSymbol),
    paths: project.paths.map((p) => ({
      kind: p.kind,
      width: p.width,
      points: p.points.map((q) => ({ x: q.x, y: q.y })),
      ...(p.geometry ? { geometry: p.geometry } : {}),
      ...(pathKindHasLineStyle(p.kind) && p.lineStyle && p.lineStyle !== defaultPathLineStyle(p.kind) ? { lineStyle: p.lineStyle } : {}),
      ...(p.color && (projectTheme(project) === 'parchment-tinted' ||
        p.color.toLowerCase() !== pathThemeColor(p.kind, projectTheme(project)).toLowerCase()) ? { color: p.color } : {}),
      ...(p.kind === 'cliff' && p.cliffSide === 'left' ? { cliffSide: 'left' } : {}),
    })),
    // The ten fields in their fixed order, then curve only for a curved label.
    labels: project.labels.map((l) => copyPlacedLabel(l)),
    regions: project.regions.map((region) => {
      const copy = copyPlacedRegion(region);
      if (copy.borderWidth === DEFAULT_REGION_BORDER_WIDTH) delete copy.borderWidth;
      if (copy.fillOpacity === DEFAULT_REGION_FILL_OPACITY) delete copy.fillOpacity;
      if (projectTheme(project) !== 'parchment-tinted') {
        if (copy.fillColor?.toLowerCase() === regionPaletteColor(copy.color).toLowerCase()) delete copy.fillColor;
        if (copy.borderColor?.toLowerCase() === regionThemeBorderColor(copy.color, projectTheme(project)).toLowerCase()) delete copy.borderColor;
      }
      return copy;
    }),
    ...(project.legend ? { legend: copyLegend(project.legend) } : {}),
    settings: serializeSettings(project),
  };
  return JSON.stringify(file);
}

class Rejection {
  constructor(readonly message: string) {}
}

function reject(message: string): never {
  throw new Rejection(message);
}

function parseNotes(item: Record<string, unknown>, at: string): PlaceNotes {
  const notes: PlaceNotes = {};
  const name = own(item, 'name');
  if (name !== undefined) {
    if (!isNoteName(name)) reject(`${at}.name must be a single-line string of at most ${MAX_NOTE_NAME_LENGTH} characters without control characters`);
    if (name) notes.name = name;
  }
  const description = own(item, 'description');
  if (description !== undefined) {
    if (!isNoteDescription(description)) reject(`${at}.description must be a string of at most ${MAX_NOTE_DESCRIPTION_LENGTH} characters`);
    if (description) notes.description = description;
  }
  return notes;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

/**
 * Optional settings.layerOrder: distinct item layer ids, top first. Legacy orders append Regions and put
 * Resources directly above Symbols and Crests directly above Resources. Absent
 * gives null; an explicit default order is returned too and normalised away by the caller.
 */
function parseLayerOrder(raw: unknown, version: number): ItemLayer[] | null {
  // JSON never yields an own property whose value is undefined, so undefined means absent.
  if (raw === undefined) return null;
  if (!Array.isArray(raw)) reject('settings.layerOrder must be an array');
  const seen = new Set<ItemLayer>();
  const order: ItemLayer[] = [];
  for (let i = 0; i < raw.length; i++) {
    const id: unknown = raw[i];
    const allowed: readonly ItemLayer[] = version < 3 ? ITEM_LAYERS.filter((id) => id !== 'regions' && id !== 'resources' && id !== 'crests') : ITEM_LAYERS;
    if (!isItemLayer(id) || !allowed.includes(id)) reject(`settings.layerOrder[${i}] must be one of ${allowed.join(', ')}`);
    if (seen.has(id)) reject(`settings.layerOrder[${i}] must not repeat a layer`);
    seen.add(id);
    // Rebuilt from the validated ids, never the parsed array itself.
    order.push(id);
  }
  if (!isLayerOrder(order)) reject('settings.layerOrder must list labels, symbols, paths and regions once each');
  return compactLayerOrder(order);
}

/**
 * Optional settings.hiddenLayers (P1 LAYERS L1) and settings.lockedLayers (L2): an array of distinct
 * layer ids in any order, returned in the canonical order; absent or empty means no layer is listed.
 */
function parseLayerList(raw: unknown, key: 'hiddenLayers' | 'lockedLayers', version: number): MapLayer[] {
  // JSON never yields an own property whose value is undefined, so undefined means absent.
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) reject(`settings.${key} must be an array`);
  const seen = new Set<MapLayer>();
  for (let i = 0; i < raw.length; i++) {
    const id: unknown = raw[i];
    const allowed: readonly MapLayer[] = version < 3 ? MAP_LAYERS.filter((id) => id !== 'regions' && id !== 'resources' && id !== 'crests') : MAP_LAYERS;
    if (!isMapLayer(id) || !allowed.includes(id)) reject(`settings.${key}[${i}] must be one of ${allowed.join(', ')}`);
    if (seen.has(id)) reject(`settings.${key}[${i}] must not repeat a layer`);
    seen.add(id);
  }
  // Rebuilt from the validated ids, in the canonical order.
  return MAP_LAYERS.filter((id) => seen.has(id));
}

function own(obj: Record<string, unknown>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined;
}

function quoteKey(key: string): string {
  return JSON.stringify(key.length > 100 ? `${key.slice(0, 100)}…` : key);
}

function dimension(obj: Record<string, unknown>, field: 'width' | 'height'): number {
  const value = own(obj, field);
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > MAX_MAP_DIMENSION) {
    reject(`${field} must be an integer from 1 to ${MAX_MAP_DIMENSION}`);
  }
  return value;
}

function raster(obj: Record<string, unknown>, field: 'terrain' | 'biome' | 'wilds' | 'cracks', cells: number): Uint8Array {
  const value = own(obj, field);
  if (typeof value !== 'string') reject(`${field} must be a base64 string`);
  if (value.length !== base64Length(cells)) {
    reject(`${field} must be canonical base64 of ${cells} bytes`);
  }
  const bytes = decodeBase64(value, cells);
  if (!bytes) reject(`${field} is not canonical base64`);
  return bytes;
}

function inRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

const TEXTURE_KEY_SET: ReadonlySet<string> = new Set(['name', 'data']);

/** Validates the optional untrusted textures slot (A2); absent or {} gives {}. Rebuilt from validated primitives. */
function parseTextures(obj: Record<string, unknown>): ProjectTextures {
  const slot = own(obj, 'textures');
  const textures: ProjectTextures = {};
  if (slot === undefined) return textures;
  if (!isPlainObject(slot)) reject('textures must be an object');
  for (const key of Object.keys(slot)) {
    if (!isTextureArea(key)) reject(`textures has an unknown key ${quoteKey(key)}`);
  }
  for (const area of TEXTURE_AREAS) {
    const item = own(slot, area);
    if (item === undefined) continue;
    textures[area] = parseTexture(item, `textures.${area}`);
  }
  return textures;
}

function parseTexture(item: unknown, at: string): MapTexture {
  if (!isPlainObject(item)) reject(`${at} must be an object`);
  for (const key of Object.keys(item)) {
    if (!TEXTURE_KEY_SET.has(key)) reject(`${at} has an unknown key ${quoteKey(key)}`);
  }
  const name = own(item, 'name');
  if (typeof name !== 'string' || name.length < 1 || name.length > MAX_TEXTURE_NAME_LENGTH) {
    reject(`${at}.name must be a string of 1 to ${MAX_TEXTURE_NAME_LENGTH} characters`);
  }
  const data = own(item, 'data');
  const parsed = inspectTextureDataUrl(data);
  if (!parsed.ok) {
    if (parsed.reason === 'size') reject(`${at}.data must be at most ${MAX_TEXTURE_FILE_BYTES} bytes`);
    if (parsed.reason === 'not-png') reject(`${at}.data must be a PNG image`);
    reject(`${at}.data must be a PNG data URL`);
  }
  return { name, data: data as string };
}

/** settings.mapScale: absent, or exactly { distance, unit } within the allowed ranges. */
function parseMapScale(raw: unknown): MapSettings['mapScale'] {
  if (raw === undefined) return undefined;
  if (!isPlainObject(raw)) reject('settings.mapScale must be an object');
  for (const key of Object.keys(raw)) {
    if (key !== 'distance' && key !== 'unit') reject(`settings.mapScale has an unknown key ${quoteKey(key)}`);
  }
  const distance = own(raw, 'distance');
  if (!isScaleDistance(distance)) reject(`settings.mapScale.distance must be a number from ${MIN_SCALE_DISTANCE} to ${MAX_SCALE_DISTANCE}`);
  const unit = own(raw, 'unit');
  if (!isScaleUnit(unit)) reject(`settings.mapScale.unit must be a trimmed string of 1 to ${MAX_SCALE_UNIT_LENGTH} characters`);
  return { distance, unit };
}

/** settings.grid: absent, or exactly { shape, size } with a known shape and a whole size in range. */
function parseGrid(raw: unknown): MapSettings['grid'] {
  if (raw === undefined) return undefined;
  if (!isPlainObject(raw)) reject('settings.grid must be an object');
  for (const key of Object.keys(raw)) {
    if (key !== 'shape' && key !== 'size') reject(`settings.grid has an unknown key ${quoteKey(key)}`);
  }
  const shape = own(raw, 'shape');
  if (!isGridShape(shape)) reject(`settings.grid.shape must be one of ${GRID_SHAPES.join(', ')}`);
  const size = own(raw, 'size');
  if (!isGridSize(size)) reject(`settings.grid.size must be a whole number from ${MIN_GRID_SIZE} to ${MAX_GRID_SIZE}`);
  return { shape, size };
}

const SOFT_COAST_STYLE_KEYS = ['strength', 'width', 'landColor', 'waterColor'];

/** settings.softCoastStyle: every key optional; multipliers default to 1 and colours to the theme's. */
function parseSoftCoastStyle(raw: unknown, softCoast: boolean): MapSettings['softCoastStyle'] {
  if (raw === undefined) return undefined;
  if (!softCoast) reject('settings.softCoastStyle requires settings.softCoast to be true');
  if (!isPlainObject(raw)) reject('settings.softCoastStyle must be an object');
  for (const key of Object.keys(raw)) {
    if (!SOFT_COAST_STYLE_KEYS.includes(key)) reject(`settings.softCoastStyle has an unknown key ${quoteKey(key)}`);
  }
  const values: { strength: number; width: number; landColor?: string; waterColor?: string } = { strength: 1, width: 1 };
  for (const key of ['strength', 'width'] as const) {
    const value = own(raw, key);
    if (value === undefined) continue;
    if (!isSoftCoastMultiplier(value)) {
      reject(`settings.softCoastStyle.${key} must be a number from ${MIN_SOFT_COAST_MULTIPLIER} to ${MAX_SOFT_COAST_MULTIPLIER} with at most two decimals`);
    }
    values[key] = value;
  }
  for (const key of ['landColor', 'waterColor'] as const) {
    const value = own(raw, key);
    if (value === undefined) continue;
    if (!isCoastColor(value)) reject(`settings.softCoastStyle.${key} must be a six-digit RGB colour`);
    values[key] = value.toLowerCase();
  }
  // 100 %/100 % with theme colours is the default look and is normalised away like an explicit false.
  return isDefaultSoftCoastStyle(values) ? undefined : values;
}

function parseCoastlineColor(raw: unknown): string | undefined {
  if (raw === undefined) return undefined;
  if (!isCoastColor(raw)) reject('settings.coastlineColor must be a six-digit RGB colour');
  return raw.toLowerCase();
}

function parseWaterTextures(raw: unknown): MapSettings['waterTextures'] {
  if (raw === undefined) return undefined;
  if (!isPlainObject(raw)) reject('settings.waterTextures must be an object');
  const keys = Object.keys(raw);
  for (const key of keys) {
    if (key !== 'sea' && key !== 'water') reject(`settings.waterTextures has an unknown key ${quoteKey(key)}`);
  }
  if (keys.length === 0) reject('settings.waterTextures must have a sea or a water key');
  const parsed: { sea?: WaterTextureVariant; water?: WaterTextureVariant } = {};
  for (const key of ['sea', 'water'] as const) {
    if (!keys.includes(key)) continue;
    const variant = own(raw, key);
    if (!isWaterTextureVariant(variant)) reject(`settings.waterTextures.${key} must be one of ${WATER_TEXTURE_VARIANTS.join(', ')}`);
    parsed[key] = variant;
  }
  return parsed;
}

function parseWaterTextureRandomise(raw: unknown): MapSettings['waterTextureRandomise'] {
  if (raw === undefined) return undefined;
  if (!isPlainObject(raw)) reject('settings.waterTextureRandomise must be an object');
  const parsed: { sea?: true; water?: true } = {};
  for (const key of Object.keys(raw)) {
    if (key !== 'sea' && key !== 'water') reject(`settings.waterTextureRandomise has an unknown key ${quoteKey(key)}`);
    const value = own(raw, key);
    if (typeof value !== 'boolean') reject(`settings.waterTextureRandomise.${key} must be a boolean`);
    if (value) parsed[key] = true;
  }
  return parsed.sea || parsed.water ? parsed : undefined;
}

function parseWaterColors(raw: unknown): MapSettings['waterColors'] {
  if (raw === undefined) return undefined;
  if (!isPlainObject(raw)) reject('settings.waterColors must be an object');
  const keys = Object.keys(raw);
  for (const key of keys) {
    if (key !== 'sea' && key !== 'water') reject(`settings.waterColors has an unknown key ${quoteKey(key)}`);
  }
  if (keys.length === 0) reject('settings.waterColors must have a sea or a water key');
  const parsed: { sea?: string; water?: string } = {};
  for (const key of ['sea', 'water'] as const) {
    if (!keys.includes(key)) continue;
    const color = own(raw, key);
    if (!isWaterColor(color)) reject(`settings.waterColors.${key} must be a six-digit RGB colour`);
    parsed[key] = color.toLowerCase();
  }
  return parsed;
}

function parseBiomeLooks(raw: unknown): MapSettings['biomeLooks'] {
  if (raw === undefined) return undefined;
  if (!isPlainObject(raw)) reject('settings.biomeLooks must be an object');
  const looks: Partial<Record<BiomeCode, BiomeLook>> = {};
  for (const key of Object.keys(raw)) {
    const at = `settings.biomeLooks.${key}`, biome = Number(key);
    if (!isTextureBiome(biome) || String(biome) !== key) reject(`${at} is not a land biome`);
    const item = raw[key];
    if (!isPlainObject(item)) reject(`${at} must be an object`);
    for (const field of Object.keys(item)) {
      if (!['mode', 'color', 'png', 'builtInVariant', 'randomiseTexture', 'overrideLandTexture', 'shade', 'textureColor'].includes(field)) reject(`${at} has an unknown key ${quoteKey(field)}`);
    }
    const mode = own(item, 'mode'), color = own(item, 'color');
    const variant = own(item, 'builtInVariant'), randomise = own(item, 'randomiseTexture');
    const overrideLandTexture = own(item, 'overrideLandTexture');
    if (overrideLandTexture !== undefined && typeof overrideLandTexture !== 'boolean')
      reject(`${at}.overrideLandTexture must be a boolean`);
    if (biome === BiomeCode.None && overrideLandTexture !== undefined)
      reject(`${at}.overrideLandTexture is not valid for None`);
    if (variant !== undefined && variant !== 1 && variant !== 2 && variant !== 3)
      reject(`${at}.builtInVariant must be an integer from 1 through 3`);
    if (randomise !== undefined && typeof randomise !== 'boolean')
      reject(`${at}.randomiseTexture must be a boolean`);
    const shade = own(item, 'shade');
    const textureColor = own(item, 'textureColor');
    if (textureColor !== undefined && (biome === BiomeCode.None || !isBiomeColor(textureColor)))
      reject(`${at}.textureColor must be a six-digit RGB colour for a paintable biome`);
    if (biome === BiomeCode.None && shade !== undefined) reject(`${at}.shade is not valid for None`);
    if (shade !== undefined && !isBiomeShade(shade))
      reject(`${at}.shade must be a non-zero number from -0.5 to 0.5 with at most two decimals`);
    if (biome === BiomeCode.None && mode !== 'built-in') reject(`${at}.mode must be built-in for None`);
    if (biome === BiomeCode.None && own(item, 'png') !== undefined) reject(`${at}.png is not valid for None`);
    const png = own(item, 'png') === undefined ? undefined : parseTexture(own(item, 'png'), `${at}.png`);
    if (mode === 'manual') {
      if (!isBiomeColor(color)) reject(`${at}.color must be a six-digit RGB colour`);
      looks[biome] = { mode, color, ...(png ? { png } : {}) };
    } else {
      if (color !== undefined) reject(`${at}.color is only valid for Manual colour`);
      if (mode === 'png') {
        if (!png) reject(`${at}.png is required`);
        looks[biome] = { mode, png };
      } else if (mode === 'built-in') {
        looks[biome] = { mode, ...(png ? { png } : {}) };
      } else reject(`${at}.mode must be built-in, manual or png`);
    }
    const look = looks[biome];
    if (look) looks[biome] = {
      ...look,
      ...(variant === 2 || variant === 3 ? { builtInVariant: variant } : {}),
      ...(randomise === true ? { randomiseTexture: true } : {}),
      ...(overrideLandTexture === true ? { overrideLandTexture: true } : {}),
      ...(isBiomeShade(shade) ? { shade } : {}),
      ...(isBiomeColor(textureColor) ? { textureColor } : {}),
    };
  }
  const copy = copyBiomeLooks(looks);
  return Object.keys(copy).length ? copy : undefined;
}

/** Validates the optional untrusted assets slot (A1); absent or [] gives []. Rebuilt from validated primitives. */
function parseAssets(obj: Record<string, unknown>): MapAsset[] {
  const items = own(obj, 'assets');
  if (items === undefined) return [];
  if (!Array.isArray(items)) reject('assets must be an array');
  if (items.length > MAX_ICONS) reject(`assets must have at most ${MAX_ICONS} entries`);
  const assets: MapAsset[] = [];
  const ids = new Set<string>();
  for (let i = 0; i < items.length; i++) {
    const item: unknown = items[i];
    const at = `assets[${i}]`;
    if (!isPlainObject(item)) reject(`${at} must be an object`);
    for (const key of Object.keys(item)) {
      if (!ASSET_KEY_SET.has(key)) reject(`${at} has an unknown key ${quoteKey(key)}`);
    }
    const id = own(item, 'id');
    if (!isAssetId(id)) {
      reject(`${at}.id must be 1 to 64 letters, digits, "-" or "_", starting with a letter or digit`);
    }
    if (ids.has(id)) reject(`${at}.id must be unique`);
    ids.add(id);
    const name = own(item, 'name');
    if (typeof name !== 'string' || name.length < 1 || name.length > MAX_ICON_NAME_LENGTH) {
      reject(`${at}.name must be a string of 1 to ${MAX_ICON_NAME_LENGTH} characters`);
    }
    const data = own(item, 'data');
    const parsed = inspectIconDataUrl(data);
    if (!parsed.ok) {
      reject(
        parsed.reason === 'size'
          ? `${at}.data must be at most ${MAX_ICON_FILE_BYTES} bytes`
          : `${at}.data must be a PNG or SVG data URL`,
      );
    }
    const fault = iconContentFault(parsed.kind, parsed.bytes);
    if (fault) {
      if (fault.fault === 'not-png') reject(`${at}.data must be a PNG image`);
      if (fault.fault === 'not-svg') reject(`${at}.data must be an SVG image`);
      reject(`${at}.data must be a safe SVG image: ${fault.problem}`);
    }
    assets.push({ id, name, data: data as string });
  }
  if (iconDataTotal(assets) > MAX_ICON_DATA_TOTAL) reject('assets must hold at most 4 MiB of image data');
  return assets;
}

/** Validates the untrusted symbols slot and rebuilds every entry from validated primitives. */
function parseSymbols(
  obj: Record<string, unknown>,
  width: number,
  height: number,
  assetIds: ReadonlySet<string>,
  version: number,
): PlacedSymbol[] {
  const items = own(obj, 'symbols');
  if (!Array.isArray(items)) reject('symbols must be an array');
  if (items.length > MAX_SYMBOLS) reject(`symbols must have at most ${MAX_SYMBOLS} entries`);
  const symbols: PlacedSymbol[] = [];
  for (let i = 0; i < items.length; i++) {
    const item: unknown = items[i];
    const at = `symbols[${i}]`;
    if (!isPlainObject(item)) reject(`${at} must be an object`);
    for (const key of Object.keys(item)) {
      if (!(version === 1 ? SYMBOL_KEY_SET : SYMBOL_METADATA_KEYS).has(key)) reject(`${at} has an unknown key ${quoteKey(key)}`);
    }
    const hasKind = Object.prototype.hasOwnProperty.call(item, 'kind');
    const hasAsset = Object.prototype.hasOwnProperty.call(item, 'asset');
    if (hasKind && hasAsset) reject(`${at} must have either kind or asset, not both`);
    let asset: string | null = null;
    let kind: PlacedSymbol['kind'];
    if (hasAsset) {
      const value = own(item, 'asset');
      if (typeof value !== 'string' || !assetIds.has(value)) reject(`${at}.asset must be the id of an entry in assets`);
      asset = value;
      kind = CUSTOM_SYMBOL_KIND;
    } else {
      const value = own(item, 'kind');
      if (!isSymbolKind(value)) reject(`${at}.kind must be a known symbol kind`);
      kind = value;
    }
    const x = own(item, 'x');
    if (!inRange(x, 0, width)) reject(`${at}.x must be a number from 0 to ${width}`);
    const y = own(item, 'y');
    if (!inRange(y, 0, height)) reject(`${at}.y must be a number from 0 to ${height}`);
    const scale = own(item, 'scale');
    if (!inRange(scale, MIN_SYMBOL_SCALE, MAX_SYMBOL_SCALE)) {
      reject(`${at}.scale must be a number from ${MIN_SYMBOL_SCALE} to ${MAX_SYMBOL_SCALE}`);
    }
    const notes = parseNotes(item, at);
    const symbol: PlacedSymbol = asset === null ? { kind, x, y, scale, ...notes } : { kind, asset, x, y, scale, ...notes };
    if (Object.prototype.hasOwnProperty.call(item, 'rotation')) {
      const rotation = own(item, 'rotation');
      if (!inRange(rotation, -180, 180)) reject(`${at}.rotation must be a number from -180 to 180`);
      symbol.rotation = rotation;
    }
    if (Object.prototype.hasOwnProperty.call(item, 'mirror')) {
      const mirror = own(item, 'mirror');
      if (typeof mirror !== 'boolean') reject(`${at}.mirror must be a boolean`);
      symbol.mirror = mirror;
    }
    if (Object.prototype.hasOwnProperty.call(item, 'shade')) {
      const shade = own(item, 'shade');
      if (!isSymbolShade(shade)) reject(`${at}.shade must be a number from -1 to 1`);
      symbol.shade = shade;
    }
    if (Object.prototype.hasOwnProperty.call(item, 'crest')) {
      if (asset === null) reject(`${at}.crest is valid only on an imported image (asset)`);
      if (own(item, 'crest') !== true) reject(`${at}.crest must be true`);
      symbol.crest = true;
    }
    if (Object.prototype.hasOwnProperty.call(item, 'opacity')) {
      const opacity = own(item, 'opacity');
      if (!isCrestItem(symbol)) reject(`${at}.opacity is valid only on a crest`);
      if (!isCrestOpacity(opacity)) reject(`${at}.opacity must be a number from ${MIN_CREST_OPACITY} to ${MAX_CREST_OPACITY} in steps of ${CREST_OPACITY_STEP}`);
      if (opacity !== 1) symbol.opacity = opacity;
    }
    for (const attribute of SYMBOL_ATTRIBUTES) {
      if (!Object.prototype.hasOwnProperty.call(item, attribute.key)) continue;
      const value = own(item, attribute.key);
      if (!attribute.supports(symbol.kind)) reject(`${at}.${attribute.key} is valid only on ${attribute.holder}`);
      if (!(attribute.values as readonly unknown[]).includes(value)) reject(`${at}.${attribute.key} must be one of ${attribute.values.join(', ')}`);
      if (value !== attribute.defaultValue) setSymbolAttributeField(symbol, attribute.key, value as string);
    }
    symbols.push(symbol);
  }
  return symbols;
}

/** Validates the untrusted paths slot and rebuilds every path and point from validated primitives. */
function parsePaths(obj: Record<string, unknown>, width: number, height: number, version: number): PlacedPath[] {
  const items = own(obj, 'paths');
  if (!Array.isArray(items)) reject('paths must be an array');
  if (items.length > MAX_PATHS) reject(`paths must have at most ${MAX_PATHS} entries`);
  const paths: PlacedPath[] = [];
  for (let i = 0; i < items.length; i++) {
    const item: unknown = items[i];
    const at = `paths[${i}]`;
    if (!isPlainObject(item)) reject(`${at} must be an object`);
    for (const key of Object.keys(item)) {
      if (!PATH_KEY_SET.has(key) && !(version === 4 && key === 'geometry')) reject(`${at} has an unknown key ${quoteKey(key)}`);
    }
    const kind = own(item, 'kind');
    if (!isPathKind(kind) || (kind === 'cliff' && version < 2)) reject(`${at}.kind must be a known path kind`);
    const lineStyle = own(item, 'lineStyle');
    if (Object.hasOwn(item, 'lineStyle') && (!pathKindHasLineStyle(kind) || !isPathLineStyle(lineStyle))) {
      reject(`${at}.lineStyle must be a known road or sea-route line style`);
    }
    const cliffSide = own(item, 'cliffSide');
    if (Object.hasOwn(item, 'cliffSide') && (kind !== 'cliff' || cliffSide !== 'left')) {
      reject(`${at}.cliffSide must be left and only on a cliff`);
    }
    const color = own(item, 'color');
    if (Object.hasOwn(item, 'color') && !isPathColor(color)) reject(`${at}.color must be a six-digit #RRGGBB colour`);
    const pathWidth = own(item, 'width');
    if (!inRange(pathWidth, MIN_PATH_WIDTH, MAX_PATH_WIDTH)) {
      reject(`${at}.width must be a number from ${MIN_PATH_WIDTH} to ${MAX_PATH_WIDTH}`);
    }
    const rawPoints = own(item, 'points');
    if (!Array.isArray(rawPoints)) reject(`${at}.points must be an array`);
    if (rawPoints.length < MIN_PATH_POINTS || rawPoints.length > MAX_PATH_POINTS) {
      reject(`${at}.points must have from ${MIN_PATH_POINTS} to ${MAX_PATH_POINTS} entries`);
    }
    const points: PlacedPath['points'] = [];
    for (let j = 0; j < rawPoints.length; j++) {
      const point: unknown = rawPoints[j];
      const pat = `${at}.points[${j}]`;
      if (!isPlainObject(point)) reject(`${pat} must be an object`);
      for (const key of Object.keys(point)) {
        if (!POINT_KEY_SET.has(key)) reject(`${pat} has an unknown key ${quoteKey(key)}`);
      }
      const x = own(point, 'x');
      if (!inRange(x, 0, width)) reject(`${pat}.x must be a number from 0 to ${width}`);
      const y = own(point, 'y');
      if (!inRange(y, 0, height)) reject(`${pat}.y must be a number from 0 to ${height}`);
      points.push({ x, y });
    }
    const geometry = own(item, 'geometry');
    if (geometry !== undefined && geometry !== 'linear') reject(`${at}.geometry must be linear`);
    paths.push({ kind, width: pathWidth, points, ...(geometry === 'linear' ? { geometry } : {}),
      ...(isPathLineStyle(lineStyle) && lineStyle !== defaultPathLineStyle(kind) ? { lineStyle } : {}),
      ...(isPathColor(color) ? { color } : {}),
      ...(cliffSide === 'left' ? { cliffSide } : {}),
    });
  }
  return paths;
}

/** Validates the untrusted labels slot and rebuilds every entry from validated primitives. */
function parseLabels(obj: Record<string, unknown>, width: number, height: number, version: number): PlacedLabel[] {
  const items = own(obj, 'labels');
  if (!Array.isArray(items)) reject('labels must be an array');
  if (items.length > MAX_LABELS) reject(`labels must have at most ${MAX_LABELS} entries`);
  const labels: PlacedLabel[] = [];
  for (let i = 0; i < items.length; i++) {
    const item: unknown = items[i];
    const at = `labels[${i}]`;
    if (!isPlainObject(item)) reject(`${at} must be an object`);
    for (const key of Object.keys(item)) {
      if (!(version === 1 ? LABEL_KEY_SET : LABEL_METADATA_KEYS).has(key)) reject(`${at} has an unknown key ${quoteKey(key)}`);
    }
    const text = own(item, 'text');
    if (!isLabelText(text)) {
      reject(`${at}.text must be a non-blank single line of at most ${MAX_LABEL_TEXT_LENGTH} characters`);
    }
    const x = own(item, 'x');
    if (!inRange(x, 0, width)) reject(`${at}.x must be a number from 0 to ${width}`);
    const y = own(item, 'y');
    if (!inRange(y, 0, height)) reject(`${at}.y must be a number from 0 to ${height}`);
    const size = own(item, 'size');
    if (!inRange(size, MIN_LABEL_SIZE, MAX_LABEL_SIZE)) {
      reject(`${at}.size must be a number from ${MIN_LABEL_SIZE} to ${MAX_LABEL_SIZE}`);
    }
    const font = own(item, 'font');
    if (!isLabelFont(font)) reject(`${at}.font must be a known label font`);
    const bold = own(item, 'bold');
    if (typeof bold !== 'boolean') reject(`${at}.bold must be a boolean`);
    const italic = own(item, 'italic');
    if (typeof italic !== 'boolean') reject(`${at}.italic must be a boolean`);
    const color = own(item, 'color');
    if (!isLabelColor(color)) reject(`${at}.color must be a known label color`);
    const halo = own(item, 'halo');
    if (typeof halo !== 'boolean') reject(`${at}.halo must be a boolean`);
    // JSON has no undefined, so undefined here means the optional key is absent.
    const rawSpacing = own(item, 'letterSpacing');
    const letterSpacing = rawSpacing === undefined ? 0 : rawSpacing;
    if (!inRange(letterSpacing, MIN_LABEL_LETTER_SPACING, MAX_LABEL_LETTER_SPACING)) {
      reject(
        `${at}.letterSpacing must be a number from ${MIN_LABEL_LETTER_SPACING} to ${MAX_LABEL_LETTER_SPACING}`,
      );
    }
    const rawCurve = own(item, 'curve');
    const curve = rawCurve === undefined ? 0 : rawCurve;
    if (!inRange(curve, MIN_LABEL_CURVE, MAX_LABEL_CURVE)) {
      reject(`${at}.curve must be a number from ${MIN_LABEL_CURVE} to ${MAX_LABEL_CURVE}`);
    }
    const label: PlacedLabel = { text, x, y, size, font, bold, italic, color, halo, letterSpacing };
    // Absent, 0 and -0 all mean straight, so the key is left out.
    if (curve !== 0) label.curve = curve;
    const background = own(item, 'background');
    if (Object.hasOwn(item, 'background')) {
      if (!isLabelBackground(background)) reject(`${at}.background must be a known label background`);
      if (background !== 'none' && background !== 'halo' && curve !== 0) {
        reject(`${at}.background banners require a straight label`);
      }
      label.background = background;
    }
    labels.push(copyPlacedLabel({ ...label, ...parseNotes(item, at) }));
  }
  return labels;
}

function parseRegions(obj: Record<string, unknown>, width: number, height: number, version: number): PlacedRegion[] {
  const items = own(obj, 'regions');
  if (!Array.isArray(items)) reject('regions must be an array');
  if (items.length > MAX_REGIONS) reject(`regions must have at most ${MAX_REGIONS} entries`);
  return items.map((item: unknown, i: number) => {
    const at = `regions[${i}]`;
    if (!isPlainObject(item)) reject(`${at} must be an object`);
    for (const key of Object.keys(item)) {
      if (!REGION_KEY_SET.has(key) && !(version === 4 && key === 'ringStarts')) reject(`${at} has an unknown key ${quoteKey(key)}`);
    }
    const kind = own(item, 'kind'), color = own(item, 'color'), borderStyle = own(item, 'borderStyle');
    if (!isRegionKind(kind)) reject(`${at}.kind must be a known region kind`);
    if (!isRegionColor(color)) reject(`${at}.color must be a known region color`);
    if (!isRegionBorderStyle(borderStyle)) reject(`${at}.borderStyle must be a known region border style`);
    const borderColor = own(item, 'borderColor'), fillColor = own(item, 'fillColor');
    const borderWidth = own(item, 'borderWidth'), fillOpacity = own(item, 'fillOpacity');
    if (borderColor !== undefined && !isRegionCustomColor(borderColor)) reject(`${at}.borderColor must be a six-digit RGB colour`);
    if (fillColor !== undefined && !isRegionCustomColor(fillColor)) reject(`${at}.fillColor must be a six-digit RGB colour`);
    if (borderWidth !== undefined && !isRegionBorderWidth(borderWidth)) reject(`${at}.borderWidth must be a number from 1 to 32`);
    if (fillOpacity !== undefined && !isRegionFillOpacity(fillOpacity)) reject(`${at}.fillOpacity must be a number from 0 to 100`);
    const rawPoints = own(item, 'points');
    if (!Array.isArray(rawPoints)) reject(`${at}.points must be an array`);
    if (rawPoints.length < MIN_REGION_POINTS || rawPoints.length > MAX_REGION_POINTS) {
      reject(`${at}.points must have from ${MIN_REGION_POINTS} to ${MAX_REGION_POINTS} entries`);
    }
    const points = rawPoints.map((p: unknown, j: number) => {
      const pat = `${at}.points[${j}]`;
      if (!isPlainObject(p)) reject(`${pat} must be an object`);
      for (const key of Object.keys(p)) {
        if (!POINT_KEY_SET.has(key)) reject(`${pat} has an unknown key ${quoteKey(key)}`);
      }
      const x = own(p, 'x'), y = own(p, 'y');
      if (!inRange(x, 0, width)) reject(`${pat}.x must be a number from 0 to ${width}`);
      if (!inRange(y, 0, height)) reject(`${pat}.y must be a number from 0 to ${height}`);
      return { x, y };
    });
    const starts = own(item, 'ringStarts');
    if (starts !== undefined) {
      if (!Array.isArray(starts) || starts.length === 0 || starts[0] !== 0 ||
          starts.some((s: unknown, j: number) => typeof s !== 'number' || !Number.isInteger(s) ||
            s < 0 || (j > 0 && s - starts[j - 1] < 3) ||
            (j === starts.length - 1 && points.length - s < 3))) {
        reject(`${at}.ringStarts must be increasing ring offsets starting at 0 with at least 3 points per ring`);
      }
    }
    return { kind, color, borderStyle, points, ...parseNotes(item, at),
      ...(borderColor !== undefined ? { borderColor } : {}),
      ...(fillColor !== undefined ? { fillColor } : {}),
      ...(borderWidth !== undefined ? { borderWidth } : {}),
      ...(fillOpacity !== undefined ? { fillOpacity } : {}),
      ...(Array.isArray(starts) ? { ringStarts: [...starts] as number[] } : {}) };
  });
}

function parseOrReject(text: string): MapProject {
  if (text.length > MAX_PROJECT_FILE_BYTES) reject(PROJECT_FILE_TOO_LARGE_REASON);

  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    reject('the file is not valid JSON');
  }

  if (!isPlainObject(value) || own(value, 'format') !== PROJECT_FILE_FORMAT) {
    reject('the file is not a Fantasy Map Generator project');
  }
  const obj = value;

  // The version is checked before unknown keys, so a file from a newer version that adds keys
  // is reported as an unsupported version. Reading it with own() never touches the prototype.
  const version = own(obj, 'version');
  if (version !== 1 && version !== 2 && version !== PROJECT_FILE_VERSION && version !== DETAIL_PROJECT_FILE_VERSION) {
    reject(
      typeof version === 'number'
        ? `unsupported project version ${version}`
        : 'unsupported project version',
    );
  }

  for (const key of Object.keys(obj)) {
    if (!FILE_KEY_SET.has(key) || (key === 'regions' && version < 3) || (key === 'wilds' && version < 2) || (key === 'cracks' && version < 3)) reject(`the file has an unknown key ${quoteKey(key)}`);
  }

  const width = dimension(obj, 'width');
  const height = dimension(obj, 'height');
  if (own(obj, 'cellSize') !== CELL_SIZE) reject(`cellSize must be ${CELL_SIZE}`);
  const columns = Math.ceil(width / CELL_SIZE);
  const rows = Math.ceil(height / CELL_SIZE);
  if (own(obj, 'columns') !== columns) reject(`columns must be ${columns} for a width of ${width}`);
  if (own(obj, 'rows') !== rows) reject(`rows must be ${rows} for a height of ${height}`);

  const cells = columns * rows;
  const terrain = raster(obj, 'terrain', cells);
  const biome = raster(obj, 'biome', cells);
  for (let i = 0; i < cells; i++) {
    if (TERRAIN_ALLOWED[terrain[i]] !== 1) reject(`terrain has an unknown code ${terrain[i]}`);
  }
  for (let i = 0; i < cells; i++) {
    if (BIOME_ALLOWED[biome[i]] !== 1) reject(`biome has an unknown code ${biome[i]}`);
    if (terrain[i] !== TerrainCode.Land && biome[i] !== BiomeCode.None) {
      reject('biome must be None on cells whose terrain is not Land');
    }
  }
  const cracks = own(obj, 'cracks') === undefined ? null : raster(obj, 'cracks', cells);
  if (cracks) for (let i = 0; i < cells; i++) {
    if (cracks[i] > 1) reject(`cracks has an unknown code ${cracks[i]}`);
    if (cracks[i] !== 0 && terrain[i] !== TerrainCode.Land) reject('cracks must be 0 on cells whose terrain is not Land');
  }
  const wilds = own(obj, 'wilds') === undefined ? null : raster(obj, 'wilds', cells);
  if (wilds) {
    for (let i = 0; i < cells; i++) {
      if (wilds[i] > MAX_WILDS_CODE) reject(`wilds has an unknown code ${wilds[i]}`);
      if (wilds[i] !== 0 && terrain[i] !== TerrainCode.Land) reject('wilds must be 0 on cells whose terrain is not Land');
    }
  }

  const assets = parseAssets(obj);
  const textures = parseTextures(obj);
  const symbols = parseSymbols(obj, width, height, new Set(assets.map((a) => a.id)), version);
  const paths = parsePaths(obj, width, height, version);
  const labels = parseLabels(obj, width, height, version);
  const regions = version >= 3 ? parseRegions(obj, width, height, version) : [];

  const settings = own(obj, 'settings');
  if (!isPlainObject(settings)) reject('settings must be an object');
  for (const key of Object.keys(settings)) {
    if (!(version === 1 ? SETTINGS_KEYS : SETTINGS_METADATA_KEYS).has(key) &&
        !(version === 4 && (key === 'detailOf' || key === 'detailSeed'))) {
      reject(`settings has an unknown key ${quoteKey(key)}`);
    }
  }
  const name = own(settings, 'name');
  if (typeof name !== 'string') reject('settings.name must be a string');
  if (name.length > MAX_PROJECT_NAME_LENGTH) {
    reject(`settings.name must be at most ${MAX_PROJECT_NAME_LENGTH} characters`);
  }
  // Optional; absent means Coloured. An explicit 'coloured' is accepted and normalised away.
  let theme: MapTheme = 'coloured';
  // JSON never yields an own property whose value is undefined, so undefined means absent.
  const rawTheme = own(settings, 'theme');
  if (rawTheme !== undefined) {
    if (!isMapTheme(rawTheme)) reject(`settings.theme must be one of ${MAP_THEMES.join(', ')}`);
    theme = rawTheme;
  }
  for (const path of paths) {
    if (theme !== 'parchment-tinted' &&
        path.color?.toLowerCase() === pathThemeColor(path.kind, theme).toLowerCase()) delete path.color;
  }
  const description = own(settings, 'description');
  if (description !== undefined && !isNoteDescription(description)) {
    reject(`settings.description must be a string of at most ${MAX_NOTE_DESCRIPTION_LENGTH} characters`);
  }
  // Optional map decorations (P1 THEME T3); an explicit false is accepted and normalised away.
  const rawFrame = own(settings, 'borderFrame');
  if (rawFrame !== undefined && typeof rawFrame !== 'boolean') reject('settings.borderFrame must be a boolean');
  const frameStyle = own(settings, 'borderFrameStyle');
  if (frameStyle !== undefined && !isBorderFrameStyle(frameStyle)) reject('settings.borderFrameStyle is unknown');
  const frameOptions = parseBorderFrameOptions(own(settings, 'borderFrameOptions'));
  const rawCompass = own(settings, 'compassRose');
  if (rawCompass !== undefined && typeof rawCompass !== 'boolean') reject('settings.compassRose must be a boolean');
  const compassStyle = own(settings, 'compassStyle');
  if (compassStyle !== undefined && !isCompassStyle(compassStyle)) reject('settings.compassStyle is unknown');
  const compassPosition = own(settings, 'compassPosition');
  const rawSoftCoast = own(settings, 'softCoast');
  if (rawSoftCoast !== undefined && typeof rawSoftCoast !== 'boolean') reject('settings.softCoast must be a boolean');
  const softCoastStyle = parseSoftCoastStyle(own(settings, 'softCoastStyle'), rawSoftCoast === true);
  const coastlineColor = parseCoastlineColor(own(settings, 'coastlineColor'));
  const rawBiomeTextures = own(settings, 'biomeTextures');
  if (rawBiomeTextures !== undefined && typeof rawBiomeTextures !== 'boolean') reject('settings.biomeTextures must be a boolean');
  const rawSmoothBiomeTransitions = own(settings, 'smoothBiomeTransitions');
  if (rawSmoothBiomeTransitions !== undefined && typeof rawSmoothBiomeTransitions !== 'boolean') {
    reject('settings.smoothBiomeTransitions must be a boolean');
  }
  const mapScale = parseMapScale(own(settings, 'mapScale'));
  const rawScaleBar = own(settings, 'scaleBar');
  if (rawScaleBar !== undefined && typeof rawScaleBar !== 'boolean') reject('settings.scaleBar must be a boolean');
  const grid = parseGrid(own(settings, 'grid'));
  const waterTextures = parseWaterTextures(own(settings, 'waterTextures'));
  const waterTextureRandomise = parseWaterTextureRandomise(own(settings, 'waterTextureRandomise'));
  const waterColors = parseWaterColors(own(settings, 'waterColors'));
  const hiddenLayers = parseLayerList(own(settings, 'hiddenLayers'), 'hiddenLayers', version);
  const lockedLayers = parseLayerList(own(settings, 'lockedLayers'), 'lockedLayers', version);
  const layerOrder = parseLayerOrder(own(settings, 'layerOrder'), version);
  const parsedSettings: MapSettings = theme === 'coloured' ? { name } : { name, theme };
  if (description) parsedSettings.description = description;
  if (rawFrame === true) parsedSettings.borderFrame = true;
  if (isBorderFrameStyle(frameStyle) && frameStyle !== 'classic') parsedSettings.borderFrameStyle = frameStyle;
  if (frameOptions) parsedSettings.borderFrameOptions = frameOptions;
  if (rawCompass === true) parsedSettings.compassRose = true;
  if (isCompassStyle(compassStyle) && compassStyle !== 'classic') parsedSettings.compassStyle = compassStyle;
  if (compassPosition !== undefined) {
    if (!isPlainObject(compassPosition) || Object.keys(compassPosition).length !== 2) {
      reject('settings.compassPosition must contain x and y');
    }
    const x = own(compassPosition, 'x');
    const y = own(compassPosition, 'y');
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y) ||
        x < 0 || y < 0 || x > width || y > height) reject('settings.compassPosition must be within the map');
    parsedSettings.compassPosition = { x, y };
  }
  if (mapScale) parsedSettings.mapScale = mapScale;
  // The scale bar is drawn only with a scale, so without one it is normalised away like false.
  if (mapScale && rawScaleBar === true) parsedSettings.scaleBar = true;
  if (grid) parsedSettings.grid = grid;
  if (coastlineColor) parsedSettings.coastlineColor = coastlineColor;
  if (rawSoftCoast === true) parsedSettings.softCoast = true;
  if (softCoastStyle) parsedSettings.softCoastStyle = softCoastStyle;
  if (rawBiomeTextures === true) parsedSettings.biomeTextures = true;
  if (rawSmoothBiomeTransitions === true) parsedSettings.smoothBiomeTransitions = true;
  const biomeLooks = parseBiomeLooks(own(settings, 'biomeLooks'));
  if (biomeLooks) parsedSettings.biomeLooks = biomeLooks;
  if (waterTextures) parsedSettings.waterTextures = waterTextures;
  if (waterTextureRandomise) parsedSettings.waterTextureRandomise = waterTextureRandomise;
  if (waterColors) parsedSettings.waterColors = waterColors;
  if (hiddenLayers.length > 0) parsedSettings.hiddenLayers = hiddenLayers;
  if (lockedLayers.length > 0) parsedSettings.lockedLayers = lockedLayers;
  if (layerOrder && !isDefaultLayerOrder(layerOrder)) parsedSettings.layerOrder = layerOrder;
  const detail = own(settings, 'detailOf');
  const seed = own(settings, 'detailSeed');
  if (detail !== undefined) {
    if (!isPlainObject(detail)) reject('settings.detailOf must be an object');
    const keys = ['parentTitle', 'x', 'y', 'width', 'height', 'scale'];
    for (const key of Object.keys(detail)) if (!keys.includes(key)) reject(`settings.detailOf has an unknown key ${quoteKey(key)}`);
    const parentTitle = own(detail, 'parentTitle');
    if (typeof parentTitle !== 'string' || !parentTitle.trim() || parentTitle.length > MAX_PROJECT_NAME_LENGTH) {
      reject(`settings.detailOf.parentTitle must be a nonblank string of at most ${MAX_PROJECT_NAME_LENGTH} characters`);
    }
    const values: Record<string, number> = {};
    for (const key of ['x', 'y', 'width', 'height']) {
      const value = own(detail, key);
      if (typeof value !== 'number' || !Number.isInteger(value) || value < (key === 'x' || key === 'y' ? 0 : 64) || value > MAX_MAP_DIMENSION) {
        reject(`settings.detailOf.${key} must be a bounded whole number`);
      }
      values[key] = value;
    }
    if (values['x'] + values['width'] > MAX_MAP_DIMENSION) reject('settings.detailOf.x must be within the parent bounds');
    if (values['y'] + values['height'] > MAX_MAP_DIMENSION) reject('settings.detailOf.y must be within the parent bounds');
    const scale = own(detail, 'scale');
    if (scale !== 2 && scale !== 4) reject('settings.detailOf.scale must be 2 or 4');
    if (values['width'] * scale !== width) reject('settings.detailOf.width must be consistent with the map width');
    if (values['height'] * scale !== height) reject('settings.detailOf.height must be consistent with the map height');
    parsedSettings.detailOf = { parentTitle, x: values['x'], y: values['y'], width: values['width'], height: values['height'], scale };
  } else if (seed !== undefined || regions.some((r) => r.ringStarts)) {
    reject('settings.detailOf must be present for detail seed or bounded geometry');
  }
  if (seed !== undefined) {
    if (typeof seed !== 'number' || !Number.isInteger(seed) || seed < 0 || seed > 4294967295) reject('settings.detailSeed must be an unsigned 32-bit integer');
    parsedSettings.detailSeed = seed;
  }
  const generation = own(settings, 'generation');
  if (generation !== undefined) {
    const checked = validateGenerationProvenance(generation);
    if (!checked.ok) reject(`settings.generation ${checked.reason}`);
    parsedSettings.generation = checked.provenance;
  }
  const atlas = own(settings, 'atlasGeneration');
  if (atlas !== undefined) {
    const checked = readAtlasGeneration(atlas);
    if (!checked) reject('settings.atlasGeneration must contain a supported theme, an unsigned 32-bit seed, and a valid style if specified');
    parsedSettings.atlasGeneration = checked;
  }

  const project: MapProject = {
    version: MAP_PROJECT_VERSION,
    width,
    height,
    cellSize: CELL_SIZE,
    columns,
    rows,
    terrain,
    biome,
    symbols,
    paths,
    labels,
    regions,
    settings: parsedSettings,
  };
  // An all-zero Wilds raster is normalised away.
  if (wilds && anyWilds(wilds)) project.wilds = wilds;
  if (cracks?.some(Boolean)) project.cracks = cracks;
  // The icon slot exists only with icons, so an explicit [] is normalised away.
  if (assets.length > 0) project.assets = assets;
  // Likewise the textures slot (A2): an explicit {} is normalised away.
  if (textures.land || textures.sea) project.textures = textures;
  if (Object.hasOwn(obj, 'legend')) {
    const rawLegend = own(obj, 'legend');
    const error = legendValidationError(rawLegend, project);
    if (error) reject(error);
    project.legend = copyLegend(rawLegend as MapLegend);
  }
  return project;
}

/** Never throws: every problem, including unexpected ones, becomes { ok: false }. */
export function parseProjectFile(text: string): ProjectFileResult {
  try {
    if (typeof text !== 'string') return { ok: false, error: 'the file is not valid JSON' };
    return { ok: true, project: parseOrReject(text) };
  } catch (e) {
    if (e instanceof Rejection) return { ok: false, error: e.message };
    return { ok: false, error: 'the file could not be read as a project' };
  }
}

/** A safe download name derived from the map name, for example 'untitled-map.json'. */
export function projectFileName(name: string, extension: 'json' | 'png' | 'jpg'): string {
  let base = String(name)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  base = base.slice(0, 100).replace(/-+$/, '');
  if (base === '') base = 'untitled-map';
  return `${base}.${extension}`;
}
