import { validateGenerationOptions, type GenerationOptions } from './generation-options';

/**
 * The generator version recorded with every generated map. Bump it whenever the same seed and
 * options would produce different terrain, so reopened maps can warn that a rerun may differ.
 */
export const MAP_GENERATOR_VERSION = 1;

/** How a map was generated: the generator version and the validated options, seed included. */
export interface GenerationProvenance {
  generatorVersion: number;
  options: GenerationOptions;
}

export type GenerationProvenanceResult =
  | { ok: true; provenance: GenerationProvenance }
  | { ok: false; reason: string };

const PROVENANCE_KEYS: ReadonlySet<string> = new Set(['generatorVersion', 'options']);

/** Strictly validates untrusted provenance; the result never aliases the input. */
export function validateGenerationProvenance(input: unknown): GenerationProvenanceResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { ok: false, reason: 'must be an object' };
  }
  const obj = input as Record<string, unknown>;
  for (const key of Reflect.ownKeys(obj)) {
    if (typeof key !== 'string' || !PROVENANCE_KEYS.has(key)) {
      return { ok: false, reason: `has an unknown key ${String(key)}` };
    }
  }
  const version = Object.hasOwn(obj, 'generatorVersion') ? obj['generatorVersion'] : undefined;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1 || version > 1_000_000) {
    return { ok: false, reason: 'generatorVersion must be a positive integer' };
  }
  const options = validateGenerationOptions(Object.hasOwn(obj, 'options') ? obj['options'] : undefined);
  if (!options.ok) return { ok: false, reason: `options: ${options.reason}` };
  return { ok: true, provenance: { generatorVersion: version, options: options.options } };
}

export function copyGenerationProvenance(provenance: GenerationProvenance): GenerationProvenance {
  return {
    generatorVersion: provenance.generatorVersion,
    options: copyGenerationOptions(provenance.options),
  };
}

export function copyGenerationOptions(options: GenerationOptions): GenerationOptions {
  const copy = { ...options } as GenerationOptions;
  if (options.customShares) copy.customShares = { ...options.customShares };
  return copy;
}

export function sameGenerationProvenance(
  a: GenerationProvenance | undefined, b: GenerationProvenance | undefined,
): boolean {
  if (!a || !b) return a === b;
  return JSON.stringify(a) === JSON.stringify(b);
}
