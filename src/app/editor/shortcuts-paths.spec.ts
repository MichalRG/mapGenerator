import { isPanShortcut, isPathFinishKey, isSymbolDeleteKey, shortcutAction } from './shortcuts';

type KeyInit = {
  key: string;
  defaultPrevented?: boolean;
  isComposing?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  target?: unknown;
};

/** Plain key doubles: the helpers are duck-typed, so no DOM event is needed. */
function ev(init: KeyInit): Parameters<typeof isPanShortcut>[0] {
  return {
    key: init.key,
    defaultPrevented: init.defaultPrevented ?? false,
    isComposing: init.isComposing ?? false,
    ctrlKey: init.ctrlKey ?? false,
    metaKey: init.metaKey ?? false,
    altKey: init.altKey ?? false,
    target: (init.target ?? null) as EventTarget | null,
  };
}

describe('isPathFinishKey and isPanShortcut', () => {
  it('treats a plain Enter as finish and a plain Escape as Pan', () => {
    expect(isPathFinishKey(ev({ key: 'Enter' }))).toBe(true);
    expect(isPanShortcut(ev({ key: 'Escape' }))).toBe(true);
  });

  it('leaves Escape to the composing field or control that already handled it', () => {
    expect(isPanShortcut(ev({ key: 'Escape', isComposing: true }))).toBe(false);
    expect(isPanShortcut(ev({ key: 'Escape', defaultPrevented: true }))).toBe(false);
  });

  it('does not mix the two keys up and ignores every other key', () => {
    expect(isPathFinishKey(ev({ key: 'Escape' }))).toBe(false);
    expect(isPanShortcut(ev({ key: 'Enter' }))).toBe(false);
    for (const key of ['a', ' ', 'Tab', 'Delete', 'Backspace', 'ArrowLeft', 'z', '']) {
      expect(isPathFinishKey(ev({ key })), key).toBe(false);
      expect(isPanShortcut(ev({ key })), key).toBe(false);
    }
  });

  it('returns false for Enter and Escape with Ctrl, Meta or Alt held', () => {
    for (const mod of ['ctrlKey', 'metaKey', 'altKey'] as const) {
      expect(isPathFinishKey(ev({ key: 'Enter', [mod]: true })), mod).toBe(false);
      expect(isPanShortcut(ev({ key: 'Escape', [mod]: true })), mod).toBe(false);
    }
  });

  it('returns false when the target is an INPUT, TEXTAREA, SELECT or contentEditable element', () => {
    const targets: unknown[] = [
      document.createElement('input'),
      document.createElement('textarea'),
      document.createElement('select'),
      { tagName: 'INPUT' },
      { tagName: 'select' },
      { isContentEditable: true },
    ];
    for (const target of targets) {
      expect(isPathFinishKey(ev({ key: 'Enter', target })), JSON.stringify(target)).toBe(false);
      expect(isPanShortcut(ev({ key: 'Escape', target })), JSON.stringify(target)).toBe(false);
    }
  });

  it('returns true for non-typing targets: a div, a button, the document body and no target', () => {
    const targets: unknown[] = [
      document.createElement('div'),
      document.createElement('button'),
      document.body,
      null,
      undefined,
    ];
    for (const target of targets) {
      expect(isPathFinishKey(ev({ key: 'Enter', target })), String(target)).toBe(true);
      expect(isPanShortcut(ev({ key: 'Escape', target })), String(target)).toBe(true);
    }
  });

  it('leaves isSymbolDeleteKey and shortcutAction behaving as before', () => {
    expect(isPathFinishKey(ev({ key: 'Enter' }))).toBe(true);
    expect(isSymbolDeleteKey(ev({ key: 'Delete' }))).toBe(true);
    expect(isSymbolDeleteKey(ev({ key: 'Backspace' }))).toBe(true);
    expect(isSymbolDeleteKey(ev({ key: 'Enter' }))).toBe(false);
    expect(isSymbolDeleteKey(ev({ key: 'Escape' }))).toBe(false);
    expect(isSymbolDeleteKey(ev({ key: 'Delete', ctrlKey: true }))).toBe(false);
    expect(isSymbolDeleteKey(ev({ key: 'Delete', target: document.createElement('input') }))).toBe(false);
    const z = { key: 'z', ctrlKey: true, metaKey: false, shiftKey: false, target: null };
    expect(shortcutAction(z)).toBe('undo');
    expect(shortcutAction({ ...z, shiftKey: true })).toBe('redo');
    expect(shortcutAction({ ...z, key: 'y' })).toBe('redo');
    expect(shortcutAction({ ...z, key: 'Enter' })).toBeNull();
  });
});
