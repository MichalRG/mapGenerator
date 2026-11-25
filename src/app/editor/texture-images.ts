import { Injectable, inject } from '@angular/core';
import { Subject, type Observable } from 'rxjs';
import type { MapTexture, ProjectTextures, TextureDrawable } from '../map/textures';
import type { MapTheme } from '../map/themes';
import { IconDecoder } from './icon-decoder';
import { TextureGreyscale } from './texture-greyscale';

/** Loads the drawable of a texture for a theme (a grey copy for Monochrome); rejects on failure. */
export interface TextureSource {
  load(texture: MapTexture, theme: MapTheme): Promise<TextureDrawable>;
}

interface CacheEntry {
  readonly promise: Promise<TextureDrawable>;
  value: TextureDrawable | null;
}

type TextureReferences = ProjectTextures | readonly { texture: MapTexture }[];

function referenceData(textures: TextureReferences): Set<string> {
  if ('length' in textures) return new Set(textures.map(({ texture }) => texture.data));
  return new Set([textures.land?.data, textures.sea?.data].filter((data): data is string => !!data));
}

/**
 * The editor's cache of decoded textures (A2), keyed by the data URL and separate from IconImages, so
 * retaining icons never evicts a texture. IconDecoder stays the only Image user. The plain image is
 * used for Coloured and Parchment; Monochrome gets a grey copy, made once per data URL. A failed
 * decode or conversion is evicted, so a later load tries again.
 */
@Injectable({ providedIn: 'root' })
export class TextureImages implements TextureSource {
  private readonly decoder = inject(IconDecoder);
  private readonly greyscale = inject(TextureGreyscale);
  private readonly plain = new Map<string, CacheEntry>();
  private readonly grey = new Map<string, CacheEntry>();
  private readonly changedSubject = new Subject<void>();
  /** Emits after each successful decode or grey conversion. */
  readonly changed: Observable<void> = this.changedSubject.asObservable();

  /** The plain decoded image; one decode per data URL. */
  decode(texture: MapTexture): Promise<TextureDrawable> {
    const data = texture.data;
    return this.cached(this.plain, data, () => {
      try {
        return Promise.resolve(this.decoder.decode(data));
      } catch (error) {
        return Promise.reject(error);
      }
    });
  }

  load(texture: MapTexture, theme: MapTheme): Promise<TextureDrawable> {
    if (theme !== 'monochrome') return this.decode(texture);
    const data = texture.data;
    return this.cached(this.grey, data, () =>
      this.decode(texture).then((plain) => {
        const copy = this.greyscale.convert(plain);
        if (!copy) throw new Error('the grey copy of the texture could not be made');
        return copy;
      }),
    );
  }

  /** The ready drawable for the theme, or null while it is not ready; a miss starts a load. */
  drawable(texture: MapTexture, theme: MapTheme): TextureDrawable | null {
    const entry = (theme === 'monochrome' ? this.grey : this.plain).get(texture.data);
    if (entry) return entry.value;
    this.load(texture, theme).catch(() => undefined);
    return null;
  }

  /** Drops every cached image whose data is not among these textures. */
  retain(textures: TextureReferences): void {
    const keep = referenceData(textures);
    for (const cache of [this.plain, this.grey]) {
      for (const data of [...cache.keys()]) {
        if (!keep.has(data)) cache.delete(data);
      }
    }
  }

  /**
   * Drops the plain and grey images of one data URL at once (D2), unless the land or sea texture of keep
   * has that data. Input that is not a string and data that is not cached are ignored. A decode that is
   * still running resolves for its caller but is not stored.
   */
  evict(data: unknown, keep: TextureReferences): void {
    if (typeof data !== 'string') return;
    if (referenceData(keep).has(data)) return;
    this.plain.delete(data);
    this.grey.delete(data);
  }

  private cached(cache: Map<string, CacheEntry>, data: string, start: () => Promise<TextureDrawable>): Promise<TextureDrawable> {
    const existing = cache.get(data);
    if (existing) return existing.promise;
    const entry: CacheEntry = {
      value: null,
      promise: start().then(
        (drawable) => {
          if (cache.get(data) === entry) entry.value = drawable;
          this.changedSubject.next();
          return drawable;
        },
        (error: unknown) => {
          if (cache.get(data) === entry) cache.delete(data);
          throw error;
        },
      ),
    };
    cache.set(data, entry);
    return entry.promise;
  }
}
