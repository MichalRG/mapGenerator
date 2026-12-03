import { DOCUMENT } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';
import { validateGenerationOptions } from '../map/generation-options';
import {
  MAP_GENERATOR_VERSION,
  copyGenerationProvenance,
  validateGenerationProvenance,
  type GenerationProvenance,
} from '../map/generation-provenance';

export const GENERATION_PRESETS_KEY = 'fmg.generation.presets';
export const MAX_GENERATION_PRESETS = 20;
export const MAX_GENERATION_PRESET_NAME_LENGTH = 40;

/** A named set of Generate options, seed included, with the generator version it was saved with. */
export interface GenerationPreset extends GenerationProvenance {
  name: string;
}

export type GenerationPresetResult = 'invalid' | 'full' | 'saved' | 'session-only';

/** Trims a requested preset name; null when it is not a string of 1 to 40 characters after trimming. */
export function normalizePresetName(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const name = input.trim();
  return name.length >= 1 && name.length <= MAX_GENERATION_PRESET_NAME_LENGTH ? name : null;
}

/**
 * The Generate dialog's named presets, kept in localStorage for the whole browser profile or
 * desktop app, never in map files. Storage failures never throw: presets then last for the session.
 */
@Injectable({ providedIn: 'root' })
export class GenerationPresets {
  private readonly presetsState = signal<readonly GenerationPreset[]>([]);
  readonly presets = this.presetsState.asReadonly();
  private readonly storage: Storage | null;
  /** Names saved while storage could not be written; kept when the list is re-read from storage. */
  private readonly sessionOnly = new Set<string>();

  constructor() {
    const document = inject(DOCUMENT);
    try {
      this.storage = document.defaultView?.localStorage ?? null;
    } catch {
      this.storage = null;
    }
    this.presetsState.set(this.read() ?? []);
  }

  isFull(): boolean {
    return this.presetsState().length >= MAX_GENERATION_PRESETS;
  }

  find(name: string): GenerationPreset | undefined {
    return this.presetsState().find((preset) => preset.name === name);
  }

  /** Saves options under a name; an existing name is replaced in place. */
  save(nameInput: unknown, options: unknown): GenerationPresetResult {
    const name = normalizePresetName(nameInput);
    const validated = validateGenerationOptions(options);
    if (name === null || !validated.ok) return 'invalid';
    const preset: GenerationPreset = { name, generatorVersion: MAP_GENERATOR_VERSION, options: validated.options };
    const list = this.current();
    const index = list.findIndex((p) => p.name === name);
    if (index >= 0) list[index] = preset;
    else if (list.length >= MAX_GENERATION_PRESETS) return 'full';
    else list.push(preset);
    return this.commit(list, name);
  }

  remove(name: string): GenerationPresetResult {
    const current = this.current();
    const list = current.filter((p) => p.name !== name);
    if (list.length === current.length) return 'invalid';
    this.sessionOnly.delete(name);
    return this.commit(list);
  }

  /** The stored list, re-read so presets saved by another tab are kept, plus this session's unsaved ones. */
  private current(): GenerationPreset[] {
    const stored = this.read();
    if (stored === null) return [...this.presetsState()];
    for (const preset of this.presetsState()) {
      if (this.sessionOnly.has(preset.name) && !stored.some((p) => p.name === preset.name)) stored.push(preset);
    }
    return stored;
  }

  private commit(list: GenerationPreset[], saved?: string): GenerationPresetResult {
    this.presetsState.set(list);
    const result = this.write(list);
    if (saved !== undefined) {
      if (result === 'saved') this.sessionOnly.clear();
      else this.sessionOnly.add(saved);
    }
    return result;
  }

  /** The valid stored presets, or null when storage is unavailable, unreadable or empty. */
  private read(): GenerationPreset[] | null {
    if (!this.storage) return null;
    let parsed: unknown;
    try {
      const saved = this.storage.getItem(GENERATION_PRESETS_KEY);
      if (saved === null) return null;
      parsed = JSON.parse(saved);
    } catch {
      return null;
    }
    if (!Array.isArray(parsed)) return [];
    const presets: GenerationPreset[] = [];
    for (const entry of parsed) {
      if (presets.length >= MAX_GENERATION_PRESETS) break;
      const preset = checkPreset(entry);
      if (preset && !presets.some((p) => p.name === preset.name)) presets.push(preset);
    }
    return presets;
  }

  private write(list: readonly GenerationPreset[]): GenerationPresetResult {
    if (!this.storage) return 'session-only';
    try {
      this.storage.setItem(GENERATION_PRESETS_KEY, JSON.stringify(list));
      return 'saved';
    } catch {
      return 'session-only';
    }
  }
}

function checkPreset(entry: unknown): GenerationPreset | null {
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return null;
  const { name, ...rest } = entry as Record<string, unknown>;
  if (typeof name !== 'string' || normalizePresetName(name) !== name) return null;
  const checked = validateGenerationProvenance(rest);
  return checked.ok ? { name, ...copyGenerationProvenance(checked.provenance) } : null;
}
