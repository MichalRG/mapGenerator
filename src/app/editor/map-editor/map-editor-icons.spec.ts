import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { MapAsset } from '../../map/assets';
import { CUSTOM_SYMBOL_KIND, type PlacedSymbol } from '../../map/symbols';
import { EditorStore, type IconChoice, type IconRemoval } from '../editor-store';
import { MapEditor } from './map-editor';

/**
 * A1 (AC12, AC14, AC35): in the whole editor the status bar shows the icon name, shortcuts act on a
 * custom symbol like on a built-in, and no shortcut ever removes an icon.
 */

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

function key(init: KeyboardEventInit, target: EventTarget = document): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

const pngData = (n: number): string =>
  'data:image/png;base64,' + btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n));
const custom = (asset: string, x: number, y: number): PlacedSymbol =>
  ({ kind: CUSTOM_SYMBOL_KIND, asset, x, y, scale: 1 }) as unknown as PlacedSymbol;

describe('MapEditor with imported icons', () => {
  let fixture: ComponentFixture<MapEditor>;
  let store: EditorStore;
  let choice: IconChoice;
  let removal: IconRemoval;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapEditor] }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    await settle(fixture);
    store = fixture.debugElement.injector.get(EditorStore);
    choice = store as unknown as IconChoice;
    removal = store as unknown as IconRemoval;
    choice.addIcons(store.project, [
      { name: 'Dragon', data: pngData(1) },
      { name: 'Tree', data: pngData(2) },
    ]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const status = (): string =>
    (fixture.nativeElement as HTMLElement).querySelector('[data-testid="status"]')?.textContent?.trim() ?? '';

  it('shows the active icon name in the status bar and the kind label again after a built-in choice', async () => {
    store.selectTool('place-symbol');
    await settle(fixture);
    expect(status()).toBe('Place symbol: Dragon · Scale 1');
    choice.selectIcon('icon-2');
    await settle(fixture);
    expect(status()).toBe('Place symbol: Tree · Scale 1');
    store.selectSymbolKind('castle');
    await settle(fixture);
    expect(status()).toBe('Place symbol: Castle · Scale 1');
  });

  it('deletes a selected custom symbol with Delete, undoes it with Ctrl+Z, and keeps both icons', () => {
    store.project.symbols.push(custom('icon-1', 500, 500), custom('icon-2', 1000, 1000));
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 500, y: 500 });
    const event = key({ key: 'Delete' });
    expect(event.defaultPrevented).toBe(true);
    expect(store.project.symbols).toEqual([custom('icon-2', 1000, 1000)]);
    expect(choice.icons().map((a: MapAsset) => a.id)).toEqual(['icon-1', 'icon-2']);
    key({ key: 'z', ctrlKey: true });
    expect(store.project.symbols).toEqual([custom('icon-1', 500, 500), custom('icon-2', 1000, 1000)]);
  });

  it('never removes an icon with Delete or Backspace, with or without a selected symbol', () => {
    store.project.symbols.push(custom('icon-1', 500, 500));
    store.selectTool('select-symbol');
    key({ key: 'Delete' });
    key({ key: 'Backspace' });
    expect(store.project.symbols.length).toBe(1);
    store.selectSymbolAt({ x: 500, y: 500 });
    key({ key: 'Backspace' });
    key({ key: 'Delete' });
    key({ key: 'Escape' });
    key({ key: 'Enter' });
    expect(store.project.symbols).toEqual([]);
    expect(choice.icons().map((a: MapAsset) => a.id)).toEqual(['icon-1', 'icon-2']);
    expect(removal.isIconInUse('icon-2')).toBe(false);
    expect('assets' in store.project).toBe(true);
  });
});
