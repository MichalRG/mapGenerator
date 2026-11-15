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

/** Delete or Backspace with no Ctrl, Meta or Alt held, outside a typing target: delete the selected symbol. */
export function isSymbolDeleteKey(
  e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'target'>,
): boolean {
  if (e.key !== 'Delete' && e.key !== 'Backspace') return false;
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  return !isTypingTarget(e.target);
}
