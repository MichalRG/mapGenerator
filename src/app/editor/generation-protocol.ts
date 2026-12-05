import { validateGenerationOptions, type GenerationOptions } from '../map/generation-options';
import { generateLandmass, type GeneratedLandmass } from '../map/landmass';
import { MAX_MAP_DIMENSION } from '../map/map-project';
import type { PlacedSymbol } from '../map/symbols';
import type { GeneratedCliff, GeneratedPath } from '../map/paths';
import type { PlacedLabel } from '../map/labels';
import { errorText } from './error-text';
import { validSettlementNameBounds, type SettlementNameBounds } from '../map/world-settlement-name-runs';
import type { GeneratedRoadLink } from '../map/world-road-network';
import { validRegionAnchors, type RegionAnchor } from '../map/generated-crests';

/**
 * The message protocol between the editor and the landmass generation worker.
 * Pure TypeScript shared by the worker entry and the specs: no Angular, rxjs, Konva or DOM.
 */

/** A request posted to the worker. */
export interface GenerationRequest {
  id: number;
  options: unknown;
  width: number;
  height: number;
  nameBounds?: readonly SettlementNameBounds[];
  /** The visual centres of the regions the generation keeps, for 'regions' crests. */
  regionAnchors?: readonly RegionAnchor[];
}

/** The generated rasters and decorations carried by a successful response. */
export interface GenerationResult {
  columns: number;
  rows: number;
  terrain: Uint8Array;
  biome: Uint8Array;
  symbols: PlacedSymbol[];
  paths?: GeneratedPath[];
  labels?: PlacedLabel[];
  settlementCount?: number;
  roadSpanCounts?: number[];
  roadCapacityOmitted?: boolean;
  roadLinks?: GeneratedRoadLink[];
  cliffs?: GeneratedCliff[];
  /** The generated Wilds raster (codes 0..3, non-zero only on Land), columns * rows long. */
  wilds?: Uint8Array;
  /** Generated resources for the Resources layer. */
  resources?: PlacedSymbol[];
  /** Generated crests for the Crests layer. */
  crests?: PlacedSymbol[];
}

export type GenerationResponse =
  | ({ id: number; ok: true } & GenerationResult)
  | { id: number; ok: false; error: string };

export type LandmassGenerator = (
  options: GenerationOptions,
  size: { width: number; height: number },
  nameBounds?: readonly SettlementNameBounds[],
  regionAnchors?: readonly RegionAnchor[],
) => GeneratedLandmass;

function isMapDimension(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_MAP_DIMENSION;
}

function readId(message: unknown): number {
  if (typeof message !== 'object' || message === null || Array.isArray(message)) return -1;
  if (!Object.prototype.hasOwnProperty.call(message, 'id')) return -1;
  const id: unknown = (message as { id?: unknown }).id;
  return typeof id === 'number' && Number.isSafeInteger(id) && id >= 0 ? id : -1;
}

/**
 * Answers one worker request. Never throws: invalid ids, options or sizes, and generator failures,
 * become an error response (id -1 when the message carries no usable id). A success response holds
 * the generator's own freshly allocated arrays, so the worker can transfer their buffers.
 */
export function handleGenerationRequest(
  message: unknown,
  generate: LandmassGenerator = generateLandmass,
): GenerationResponse {
  let id = -1;
  try {
    id = readId(message);
    if (id < 0) return { id: -1, ok: false, error: 'invalid request: id must be a non-negative integer' };
    const request = message as Partial<GenerationRequest>;

    const validated = validateGenerationOptions(request.options);
    if (!validated.ok) return { id, ok: false, error: 'invalid options: ' + validated.reason };

    const width: unknown = request.width;
    const height: unknown = request.height;
    if (!isMapDimension(width) || !isMapDimension(height)) {
      return {
        id,
        ok: false,
        error: `invalid map size: width and height must be integers from 1 to ${MAX_MAP_DIMENSION}`,
      };
    }

    let landmass: GeneratedLandmass;
    if (Object.hasOwn(request, 'nameBounds') && !validSettlementNameBounds(validated.options.seed, request.nameBounds))
      return { id, ok: false, error: 'Invalid settlement name measurements.' };
    if (Object.hasOwn(request, 'regionAnchors') && !validRegionAnchors(request.regionAnchors))
      return { id, ok: false, error: 'invalid request: regionAnchors must be a list of at most 500 points with a radius' };
    try {
      landmass = Object.hasOwn(request, 'regionAnchors')
        ? generate(validated.options, { width, height }, request.nameBounds, request.regionAnchors)
        : generate(validated.options, { width, height }, request.nameBounds);
    } catch (error) {
      return { id, ok: false, error: 'the generator failed: ' + errorText(error) };
    }
    return {
      id,
      ok: true,
      columns: landmass.columns,
      rows: landmass.rows,
      terrain: landmass.terrain,
      biome: landmass.biome,
      symbols: landmass.symbols,
      ...(Object.hasOwn(landmass, 'paths') ? { paths: landmass.paths } : {}),
      ...(Object.hasOwn(landmass, 'labels') ? { labels: landmass.labels } : {}),
      ...(Object.hasOwn(landmass, 'settlementCount') ? { settlementCount: landmass.settlementCount } : {}),
      ...(Object.hasOwn(landmass, 'roadSpanCounts') ? { roadSpanCounts: landmass.roadSpanCounts } : {}),
      ...(Object.hasOwn(landmass, 'roadLinks') ? { roadLinks: landmass.roadLinks } : {}),
      ...(Object.hasOwn(landmass, 'roadCapacityOmitted') ? { roadCapacityOmitted: landmass.roadCapacityOmitted } : {}),
      ...(Object.hasOwn(landmass, 'cliffs') ? { cliffs: landmass.cliffs } : {}),
      ...(Object.hasOwn(landmass, 'wilds') ? { wilds: landmass.wilds } : {}),
      ...(Object.hasOwn(landmass, 'resources') ? { resources: landmass.resources } : {}),
      ...(Object.hasOwn(landmass, 'crests') ? { crests: landmass.crests } : {}),
    };
  } catch (error) {
    return { id, ok: false, error: 'invalid request: ' + errorText(error) };
  }
}
