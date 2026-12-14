import { Injectable, inject } from '@angular/core';
import { Subject, type Observable } from 'rxjs';
import { findProjectAsset, type MapAsset } from '../map/assets';
import type { MapProject } from '../map/map-project';
import type { SymbolIcon, SymbolIconLookup } from '../map/symbol-render';
import { projectTheme, type MapTheme } from '../map/themes';
import { hasThemedCreatureArtwork, resolveCreatureArtwork } from './bundled-creatures';
import { IconDecoder } from './icon-decoder';

/** Loads the decoded image of an icon; rejects when it cannot be decoded. */
export interface IconSource {
  load(asset: MapAsset): Promise<SymbolIcon>;
}

interface CacheEntry {
  readonly promise: Promise<SymbolIcon>;
  icon: SymbolIcon | null;
}

/**
 * The editor's cache of decoded icon images (A1), keyed by the data URL, so an id reused with other
 * data never returns an old image. One decode runs per data URL; a failed decode is evicted, so a
 * later load tries again.
 */
@Injectable({ providedIn: 'root' })
export class IconImages implements IconSource {
  private readonly decoder = inject(IconDecoder);
  private readonly cache = new Map<string, CacheEntry>();
  private readonly themed = new WeakMap<MapAsset, Map<MapTheme, { resolved?: MapAsset }>>();
  private readonly changedSubject = new Subject<void>();
  /** Emits once after each successful decode. */
  readonly changed: Observable<void> = this.changedSubject.asObservable();

  load(asset: MapAsset): Promise<SymbolIcon> {
    const data = asset.data;
    const cached = this.cache.get(data);
    if (cached) return cached.promise;
    let decoding: Promise<SymbolIcon>;
    try {
      decoding = Promise.resolve(this.decoder.decode(data));
    } catch (error) {
      decoding = Promise.reject(error);
    }
    const entry: CacheEntry = {
      icon: null,
      promise: decoding.then(
        (icon) => {
          if (this.cache.get(data) === entry) entry.icon = icon;
          this.changedSubject.next();
          return icon;
        },
        (error: unknown) => {
          if (this.cache.get(data) === entry) this.cache.delete(data);
          throw error;
        },
      ),
    };
    this.cache.set(data, entry);
    return entry.promise;
  }

  /** The decoded image, or null while it is not ready; an unknown asset starts a decode. */
  icon(asset: MapAsset): SymbolIcon | null {
    const cached = this.cache.get(asset.data);
    if (cached) return cached.icon;
    this.load(asset).catch(() => undefined);
    return null;
  }

  /** Resolves icon ids of the project to ready images; unknown or not-ready icons give null. */
  lookup(project: MapProject): SymbolIconLookup {
    const theme = projectTheme(project);
    return (assetId) => {
      const asset = findProjectAsset(project, assetId);
      return asset ? this.iconForTheme(asset, theme) : null;
    };
  }

  private iconForTheme(asset: MapAsset, theme: MapTheme): SymbolIcon | null {
    if (!hasThemedCreatureArtwork(asset, theme)) return this.icon(asset);
    let variants = this.themed.get(asset);
    if (!variants) {
      variants = new Map();
      this.themed.set(asset, variants);
    }
    let entry = variants.get(theme);
    if (!entry) {
      const request: { resolved?: MapAsset } = {};
      variants.set(theme, request);
      entry = request;
      void resolveCreatureArtwork(asset, theme).then((resolved) => {
        request.resolved = resolved;
        this.changedSubject.next();
      }, () => {
        request.resolved = asset;
      });
    }
    const resolved = entry.resolved ?? asset;
    return this.icon(resolved) ?? (resolved !== asset ? this.icon(asset) : null);
  }

  /**
   * Drops the image of one data URL at once (D2), unless an asset of keep holds that data. Input that is
   * not a string and data that is not cached are ignored. A decode that is still running resolves for
   * its caller but is not stored.
   */
  evict(data: unknown, keep: readonly MapAsset[]): void {
    if (typeof data !== 'string') return;
    if (keep.some((a) => a.data === data)) return;
    this.cache.delete(data);
  }

  /** Drops every cached image whose data is not among these assets. */
  retain(assets: readonly MapAsset[]): void {
    const keep = new Set(assets.map((a) => a.data));
    for (const data of [...this.cache.keys()]) {
      if (!keep.has(data)) this.cache.delete(data);
    }
  }
}
