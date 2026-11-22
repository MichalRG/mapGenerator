import { findProjectAsset } from '../../map/assets';
import type { MapProject } from '../../map/map-project';
import { REGION_KIND_CATALOG, type PlacedRegion } from '../../map/regions';
import { isCustomSymbol, symbolEntry } from '../../map/symbols';
import type { PlaceTarget } from '../place-navigation';
import { PlaceContainment } from './place-containment';

export interface PlaceRow {
  target: PlaceTarget;
  name: string;
  description: string;
  kindLabel: string;
  containingRegionLabel?: string;
}

export type PlaceKindFilter = 'all' | 'symbol' | 'label' | 'region';

export class GazetteerIndex {
  private readonly containment = new PlaceContainment();
  private readonly collator = new Intl.Collator(undefined, { sensitivity: 'base' });

  rows(project: MapProject): readonly PlaceRow[] {
    const rows: PlaceRow[] = [];
    const add = (target: PlaceTarget, kindLabel: string): void => {
      if (!target.item.name) return;
      const region = target.kind === 'region' ? undefined : this.containment.regionAt(project.regions, target.item);
      const row: PlaceRow = {
        target, name: target.item.name, description: target.item.description ?? '', kindLabel,
        ...(region ? { containingRegionLabel: region.name || regionKind(region) } : {}),
      };
      searchKeys.set(row, [row.name.toLowerCase(), row.description.toLowerCase()]);
      rows.push(row);
    };
    for (const item of project.symbols) {
      add({ kind: 'symbol', item }, isCustomSymbol(item)
        ? findProjectAsset(project, item.asset)!.name : symbolEntry(item.kind)!.label);
    }
    for (const item of project.labels) add({ kind: 'label', item }, 'Label');
    for (const item of project.regions) add({ kind: 'region', item }, regionKind(item));
    return rows.sort((a, b) => this.collator.compare(a.name, b.name));
  }
}

export function filterPlaces(rows: readonly PlaceRow[], query: string, kind: PlaceKindFilter): readonly PlaceRow[] {
  const needle = query.toLowerCase();
  return rows.filter((row) => {
    if (kind !== 'all' && row.target.kind !== kind) return false;
    const keys = searchKeys.get(row) ?? [row.name.toLowerCase(), row.description.toLowerCase()];
    return keys.some((key) => key.includes(needle));
  });
}

const searchKeys = new WeakMap<PlaceRow, readonly string[]>();

function regionKind(region: PlacedRegion): string {
  return REGION_KIND_CATALOG.find((entry) => entry.id === region.kind)!.label;
}
