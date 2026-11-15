import { isTypingTarget } from './shortcuts';
import type { ToolId } from './tools';

/** 'hold-prevent' asks the caller to preventDefault; 'hold' must leave the default alone. */
export type SpaceKeydownResult = 'ignore' | 'hold' | 'hold-prevent';
export type SpacePointerResult = 'pan' | 'paint' | 'ignore';

type KeyTarget = Pick<KeyboardEvent, 'key' | 'code' | 'target'>;

export function isSpaceKey(e: Pick<KeyboardEvent, 'key' | 'code'>): boolean {
  return e.key === ' ' || e.code === 'Space';
}

/** Elements that a browser activates on Space (keyup). Duck-typed so it works with plain objects. */
export function isSpaceActivatedTarget(target: unknown): boolean {
  if (typeof target !== 'object' || target === null) return false;
  const el = target as { tagName?: unknown; getAttribute?: unknown };
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (tag === 'BUTTON' || tag === 'SUMMARY') return true;
  return (
    typeof el.getAttribute === 'function' &&
    (el.getAttribute as (name: string) => unknown).call(target, 'role') === 'button'
  );
}

/**
 * Space-as-pan-modifier state. Space is held for any non-typing target, including a focused
 * button, so Space+drag always pans. The focused button's default (activation on keyup) is only
 * suppressed when a pan actually happened during the hold, so plain Space still presses it.
 */
export class SpacePan {
  private heldState = false;
  private pannedState = false;

  get held(): boolean {
    return this.heldState;
  }

  get pannedDuringHold(): boolean {
    return this.pannedState;
  }

  keydown(e: KeyTarget): SpaceKeydownResult {
    if (!isSpaceKey(e) || isTypingTarget(e.target)) return 'ignore';
    this.heldState = true;
    return isSpaceActivatedTarget(e.target) ? 'hold' : 'hold-prevent';
  }

  /** Returns true when the caller must preventDefault the keyup (a pan happened during the hold). */
  keyup(e: KeyTarget): boolean {
    if (!isSpaceKey(e)) return false;
    const suppress = this.pannedState && !isTypingTarget(e.target);
    this.reset();
    return suppress;
  }

  pointerDown(button: number, activeToolId: ToolId): SpacePointerResult {
    if (button !== 0 && button !== 1) return 'ignore';
    // Deliberate extension of AC12 (which only requires button 0 to mark the hold as panned):
    // a middle-button drag while Space is held is also a Space-pan, so the Space release must not
    // press the focused button (owner answer OQ-A). Keep both buttons marking the hold; reverting
    // to button-0-only would let Space+middle-drag re-fire a focused Undo/tool button on release.
    // Buttons other than 0 and 1 are returned as 'ignore' above and never mark the hold.
    if (this.heldState) {
      this.pannedState = true;
      return 'pan';
    }
    if (button === 1) return 'pan';
    return activeToolId === 'pan' ? 'pan' : 'paint';
  }

  reset(): void {
    this.heldState = false;
    this.pannedState = false;
  }
}
