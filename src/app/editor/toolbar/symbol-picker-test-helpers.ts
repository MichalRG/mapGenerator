import type { ComponentFixture } from '@angular/core/testing';
import { SYMBOL_LIBRARY } from '../symbol-library';

export const SYMBOL_LIBRARY_ROOT_LABELS = [
  'Terrain & plants',
  'Buildings & landmarks',
  'Water & weather',
  'Creatures',
  'People & beastfolk',
  'Markers',
];

export function revealSymbolCategory(fixture: ComponentFixture<unknown>, label: string | RegExp): void {
  if (typeof label !== 'string') return;
  const root: HTMLElement = fixture.nativeElement;
  const index = SYMBOL_LIBRARY.findIndex((group) => group.categories.some((category) => category.label === label));
  const branch = root.querySelector<HTMLButtonElement>(`[data-symbol-group="${index}"][aria-expanded="false"]`);
  if (branch) {
    branch.click();
    fixture.detectChanges();
  }
}

export function rootSymbolCategoryNames(root: ParentNode): string[] {
  return Array.from(root.querySelectorAll('.symbol-categories > li > button'))
    .map((button) => button.getAttribute('aria-label') ?? button.textContent?.trim() ?? '');
}
