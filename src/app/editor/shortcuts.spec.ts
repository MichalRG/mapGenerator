import { isTypingTarget, shortcutAction } from './shortcuts';

type KeyEvent = Parameters<typeof shortcutAction>[0];

function key(
  k: string,
  mods: { ctrl?: boolean; meta?: boolean; shift?: boolean } = {},
  target: unknown = null,
): KeyEvent {
  return {
    key: k,
    ctrlKey: mods.ctrl ?? false,
    metaKey: mods.meta ?? false,
    shiftKey: mods.shift ?? false,
    target,
  } as KeyEvent;
}

function asTarget(value: unknown): EventTarget {
  return value as EventTarget;
}

describe('shortcutAction', () => {
  it('should map Ctrl+Z and Cmd+Z to undo', () => {
    expect(shortcutAction(key('z', { ctrl: true }))).toBe('undo');
    expect(shortcutAction(key('Z', { ctrl: true }))).toBe('undo');
    expect(shortcutAction(key('z', { meta: true }))).toBe('undo');
  });

  it('should map Ctrl+Shift+Z and Cmd+Shift+Z to redo in either case', () => {
    expect(shortcutAction(key('z', { ctrl: true, shift: true }))).toBe('redo');
    expect(shortcutAction(key('Z', { ctrl: true, shift: true }))).toBe('redo');
    expect(shortcutAction(key('z', { meta: true, shift: true }))).toBe('redo');
    expect(shortcutAction(key('Z', { meta: true, shift: true }))).toBe('redo');
  });

  it('should map Ctrl+Y to redo in either case', () => {
    expect(shortcutAction(key('y', { ctrl: true }))).toBe('redo');
    expect(shortcutAction(key('Y', { ctrl: true }))).toBe('redo');
  });

  it('should ignore keys without Ctrl or Meta', () => {
    expect(shortcutAction(key('z'))).toBeNull();
    expect(shortcutAction(key('Z', { shift: true }))).toBeNull();
    expect(shortcutAction(key('y'))).toBeNull();
  });

  it('should ignore other keys', () => {
    expect(shortcutAction(key('a', { ctrl: true }))).toBeNull();
    expect(shortcutAction(key('s', { meta: true }))).toBeNull();
    expect(shortcutAction(key('Control', { ctrl: true }))).toBeNull();
    expect(shortcutAction(key('', { ctrl: true }))).toBeNull();
  });

  it('should not throw for the unpinned Cmd+Y and Shift+Ctrl+Y combinations', () => {
    expect(() => shortcutAction(key('y', { meta: true }))).not.toThrow();
    expect(() => shortcutAction(key('y', { ctrl: true, shift: true }))).not.toThrow();
  });

  it('should return null while typing in a form control', () => {
    for (const tag of ['input', 'textarea', 'select']) {
      const el = document.createElement(tag);
      expect(shortcutAction(key('z', { ctrl: true }, el))).toBeNull();
      expect(shortcutAction(key('z', { ctrl: true, shift: true }, el))).toBeNull();
      expect(shortcutAction(key('y', { ctrl: true }, el))).toBeNull();
      expect(shortcutAction(key('z', { meta: true }, el))).toBeNull();
    }
  });

  it('should return null while typing in a contentEditable target', () => {
    const target = { isContentEditable: true };
    expect(shortcutAction(key('z', { ctrl: true }, target))).toBeNull();
    expect(shortcutAction(key('z', { ctrl: true, shift: true }, target))).toBeNull();
    expect(shortcutAction(key('y', { ctrl: true }, target))).toBeNull();
  });

  it('should still act when the target is a non-typing element', () => {
    const div = document.createElement('div');
    const button = document.createElement('button');
    expect(shortcutAction(key('z', { ctrl: true }, div))).toBe('undo');
    expect(shortcutAction(key('z', { ctrl: true, shift: true }, button))).toBe('redo');
    expect(shortcutAction(key('y', { ctrl: true }, null))).toBe('redo');
  });
});

describe('isTypingTarget', () => {
  it('should be true for INPUT, TEXTAREA and SELECT elements', () => {
    for (const tag of ['input', 'textarea', 'select']) {
      expect(isTypingTarget(document.createElement(tag))).toBe(true);
    }
  });

  it('should match the tag name case-insensitively on plain objects', () => {
    expect(isTypingTarget(asTarget({ tagName: 'INPUT' }))).toBe(true);
    expect(isTypingTarget(asTarget({ tagName: 'input' }))).toBe(true);
    expect(isTypingTarget(asTarget({ tagName: 'TextArea' }))).toBe(true);
    expect(isTypingTarget(asTarget({ tagName: 'select' }))).toBe(true);
  });

  it('should be true for isContentEditable === true', () => {
    expect(isTypingTarget(asTarget({ isContentEditable: true }))).toBe(true);
    expect(isTypingTarget(asTarget({ tagName: 'DIV', isContentEditable: true }))).toBe(true);
  });

  it('should be false for other elements', () => {
    expect(isTypingTarget(document.createElement('div'))).toBe(false);
    expect(isTypingTarget(document.createElement('button'))).toBe(false);
    expect(isTypingTarget(asTarget({ tagName: 'DIV' }))).toBe(false);
    expect(isTypingTarget(asTarget({ tagName: 'BUTTON', isContentEditable: false }))).toBe(false);
  });

  it('should be false for null, undefined and objects without the properties', () => {
    expect(isTypingTarget(null)).toBe(false);
    expect(isTypingTarget(asTarget(undefined))).toBe(false);
    expect(isTypingTarget(asTarget({}))).toBe(false);
    expect(isTypingTarget(asTarget({ isContentEditable: 'true' }))).toBe(false);
    expect(isTypingTarget(asTarget({ tagName: 42 }))).toBe(false);
  });
});
