const TYPING_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

/** Duck-typed so it works without DOM globals and with plain objects. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (target === null || target === undefined || typeof target !== 'object') {
    return false;
  }
  const view = target as { tagName?: unknown; isContentEditable?: unknown };
  if (view.isContentEditable === true) {
    return true;
  }
  return typeof view.tagName === 'string' && TYPING_TAGS.has(view.tagName.toUpperCase());
}

export function shortcutAction(
  e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'target'>,
): 'undo' | 'redo' | null {
  if (!(e.ctrlKey || e.metaKey) || isTypingTarget(e.target)) {
    return null;
  }
  const key = typeof e.key === 'string' ? e.key.toLowerCase() : '';
  if (key === 'z') {
    return e.shiftKey ? 'redo' : 'undo';
  }
  if (key === 'y') {
    return 'redo';
  }
  return null;
}

type PlainKeyEvent = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'target'>;

/** The one shared guard for editing keys: no Ctrl, Meta or Alt held and not aimed at a typing target. */
function isPlainKeyEvent(e: PlainKeyEvent): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  return !isTypingTarget(e.target);
}

export function isSymbolMirrorKey(e: PlainKeyEvent & Pick<KeyboardEvent, 'repeat'>): boolean {
  return !e.repeat && (e.key === 'm' || e.key === 'M') && isPlainKeyEvent(e);
}

/** Delete or Backspace with no Ctrl, Meta or Alt held, outside a typing target: delete the selected symbol. */
export function isSymbolDeleteKey(e: PlainKeyEvent): boolean {
  if (e.key !== 'Delete' && e.key !== 'Backspace') return false;
  return isPlainKeyEvent(e);
}

type PathKeyEvent = PlainKeyEvent;

function isPlainKey(e: PathKeyEvent, key: string): boolean {
  return e.key === key && isPlainKeyEvent(e);
}

/** Enter with no Ctrl, Meta or Alt held, outside a typing target: finish the path draft. */
export function isPathFinishKey(e: PathKeyEvent): boolean {
  return isPlainKey(e, 'Enter');
}

/** Escape returns to Pan when no field or dialog owns the key. */
export function isPanShortcut(e: PlainKeyEvent & Pick<KeyboardEvent, 'defaultPrevented' | 'isComposing'>): boolean {
  return !e.defaultPrevented && !e.isComposing && isPlainKey(e, 'Escape');
}
