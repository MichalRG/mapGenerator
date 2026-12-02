import { DOCUMENT } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';

export const NAVIGATION_ZOOM_SPEEDS = [0.25, 0.5, 1, 1.5, 2] as const;
export type NavigationZoomSpeed = (typeof NAVIGATION_ZOOM_SPEEDS)[number];
export type NavigationPreferenceResult = 'invalid' | 'saved' | 'session-only';

@Injectable({ providedIn: 'root' })
export class NavigationPreferences {
  private readonly touchpadState = signal(false);
  private readonly speedState = signal<NavigationZoomSpeed>(1);
  private readonly readFailedState = signal(false);
  readonly touchpadNavigation = this.touchpadState.asReadonly();
  readonly zoomSpeed = this.speedState.asReadonly();
  readonly storageReadFailed = this.readFailedState.asReadonly();
  private readonly storage: Storage | null;

  constructor() {
    const document = inject(DOCUMENT);
    try {
      this.storage = document.defaultView?.localStorage ?? null;
      if (!this.storage) this.readFailedState.set(true);
    } catch {
      this.storage = null;
      this.readFailedState.set(true);
    }
    const touchpad = this.read('fmg.navigation.touchpad');
    const speed = this.read('fmg.navigation.zoom-speed');
    if (typeof touchpad === 'boolean') this.touchpadState.set(touchpad);
    if (isZoomSpeed(speed)) this.speedState.set(speed);
  }

  setTouchpadNavigation(input: unknown): NavigationPreferenceResult {
    if (typeof input !== 'boolean') return 'invalid';
    this.touchpadState.set(input);
    return this.save('fmg.navigation.touchpad', input);
  }

  setZoomSpeed(input: unknown): NavigationPreferenceResult {
    if (!isZoomSpeed(input)) return 'invalid';
    this.speedState.set(input);
    return this.save('fmg.navigation.zoom-speed', input);
  }

  private read(key: string): unknown {
    if (!this.storage) return null;
    let saved: string | null;
    try {
      saved = this.storage.getItem(key);
    } catch {
      this.readFailedState.set(true);
      return null;
    }
    if (saved === null) return null;
    try {
      return JSON.parse(saved);
    } catch {
      // Malformed preferences use their own default; this is not a storage-access failure.
      return null;
    }
  }

  private save(key: string, value: boolean | NavigationZoomSpeed): NavigationPreferenceResult {
    if (!this.storage) return 'session-only';
    try {
      this.storage.setItem(key, JSON.stringify(value));
      return 'saved';
    } catch {
      return 'session-only';
    }
  }
}

function isZoomSpeed(input: unknown): input is NavigationZoomSpeed {
  return typeof input === 'number' && NAVIGATION_ZOOM_SPEEDS.some((speed) => speed === input);
}
