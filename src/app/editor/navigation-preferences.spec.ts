import { DOCUMENT } from '@angular/common';
import { Injector, type Signal, type Type } from '@angular/core';

interface Preferences {
  readonly touchpadNavigation: Signal<boolean>;
  readonly zoomSpeed: Signal<number>;
  readonly storageReadFailed: boolean | Signal<boolean>;
  setTouchpadNavigation(input: unknown): 'invalid' | 'saved' | 'session-only';
  setZoomSpeed(input: unknown): 'invalid' | 'saved' | 'session-only';
}

describe('NV1 local navigation preferences', () => {
  let preferenceType: Type<Preferences>;
  let values: Map<string, string>;
  let storage: Storage;
  const injectors: Injector[] = [];

  beforeEach(async () => {
    // Angular's compiled test entry resolves runtime imports relative to the workspace root.
    const module = await vi.importActual<{ NavigationPreferences: Type<Preferences> }>(
      './src/app/editor/navigation-preferences.ts',
    );
    preferenceType = module.NavigationPreferences;
    values = new Map();
    storage = {
      get length() { return values.size; },
      clear: () => values.clear(),
      getItem: (key) => values.get(key) ?? null,
      key: (index) => [...values.keys()][index] ?? null,
      removeItem: (key) => { values.delete(key); },
      setItem: (key, value) => { values.set(key, value); },
    };
  });

  afterEach(() => {
    for (const injector of injectors.splice(0)) {
      if ('destroy' in injector && typeof injector.destroy === 'function') injector.destroy();
    }
    vi.restoreAllMocks();
  });

  function create(): Preferences {
    const injector = Injector.create({
      providers: [
        { provide: DOCUMENT, useValue: { defaultView: { localStorage: storage } } },
        preferenceType,
      ],
    });
    injectors.push(injector);
    return injector.get(preferenceType);
  }

  function savedKeys(): { mode: string; speed: string } {
    const preferences = create();
    expect(preferences.setTouchpadNavigation(true)).toBe('saved');
    expect(preferences.setZoomSpeed(1.5)).toBe('saved');
    const mode = [...values].find(([, value]) => value === 'true')?.[0];
    const speed = [...values].find(([, value]) => value === '1.5')?.[0];
    expect(mode, 'separate saved boolean preference').toBeDefined();
    expect(speed, 'separate saved numeric preference').toBeDefined();
    return { mode: mode!, speed: speed! };
  }

  it('restores both navigation choices in a fresh app injector using the same storage', () => {
    const first = create();
    expect(first.setTouchpadNavigation(true)).toBe('saved');
    expect(first.setZoomSpeed(0.5)).toBe('saved');
    const restored = create();
    expect(restored).not.toBe(first);
    expect(restored.touchpadNavigation()).toBe(true);
    expect(restored.zoomSpeed()).toBe(0.5);
  });

  it('defaults missing or malformed preferences independently without losing a valid sibling', () => {
    const empty = create();
    expect(empty.touchpadNavigation()).toBe(false);
    expect(empty.zoomSpeed()).toBe(1);
    const keys = savedKeys();
    for (const invalid of [null, '', 'not-json', '"true"', '1', '{}', 'null']) {
      values.set(keys.speed, '1.5');
      if (invalid === null) values.delete(keys.mode);
      else values.set(keys.mode, invalid);
      const preferences = create();
      expect(preferences.touchpadNavigation(), String(invalid)).toBe(false);
      expect(preferences.zoomSpeed(), String(invalid)).toBe(1.5);
    }
    for (const invalid of [null, '', 'not-json', '"0.5"', '0', '0.75', '3', 'true', 'null']) {
      values.set(keys.mode, 'true');
      if (invalid === null) values.delete(keys.speed);
      else values.set(keys.speed, invalid);
      const preferences = create();
      expect(preferences.touchpadNavigation(), String(invalid)).toBe(true);
      expect(preferences.zoomSpeed(), String(invalid)).toBe(1);
    }
  });
});
