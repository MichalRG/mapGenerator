import { isSymbolDeleteKey, shortcutAction } from './shortcuts';

type DeleteEvent = Parameters<typeof isSymbolDeleteKey>[0];

function ev(
  key: unknown,
  mods: { ctrl?: boolean; meta?: boolean; alt?: boolean } = {},
  target: unknown = null,
): DeleteEvent {
  return {
    key,
    ctrlKey: mods.ctrl ?? false,
    metaKey: mods.meta ?? false,
    altKey: mods.alt ?? false,
    target,
  } as DeleteEvent;
}

describe('isSymbolDeleteKey', () => {
  it('accepts Delete and Backspace without modifiers', () => {
    expect(isSymbolDeleteKey(ev('Delete'))).toBe(true);
    expect(isSymbolDeleteKey(ev('Backspace'))).toBe(true);
  });

  it('accepts Delete and Backspace aimed at a non-typing element', () => {
    const div = document.createElement('div');
    const button = document.createElement('button');
    for (const target of [div, button, document.body, document]) {
      expect(isSymbolDeleteKey(ev('Delete', {}, target))).toBe(true);
      expect(isSymbolDeleteKey(ev('Backspace', {}, target))).toBe(true);
    }
  });

  it('rejects Delete and Backspace while Ctrl is held', () => {
    expect(isSymbolDeleteKey(ev('Delete', { ctrl: true }))).toBe(false);
    expect(isSymbolDeleteKey(ev('Backspace', { ctrl: true }))).toBe(false);
  });

  it('rejects Delete and Backspace while Meta is held', () => {
    expect(isSymbolDeleteKey(ev('Delete', { meta: true }))).toBe(false);
    expect(isSymbolDeleteKey(ev('Backspace', { meta: true }))).toBe(false);
  });

  it('rejects Delete and Backspace while Alt is held', () => {
    expect(isSymbolDeleteKey(ev('Delete', { alt: true }))).toBe(false);
    expect(isSymbolDeleteKey(ev('Backspace', { alt: true }))).toBe(false);
  });

  it('rejects every other key', () => {
    for (const key of ['a', 'z', 'Enter', 'Escape', ' ', 'Tab', 'ArrowLeft', '']) {
      expect(isSymbolDeleteKey(ev(key)), JSON.stringify(key)).toBe(false);
    }
  });

  it('rejects a key that is not a string without throwing', () => {
    for (const key of [undefined, null, 46, 8, {}, ['Delete'], true]) {
      expect(() => isSymbolDeleteKey(ev(key))).not.toThrow();
      expect(isSymbolDeleteKey(ev(key))).toBe(false);
    }
  });

  it('rejects input, textarea and select targets', () => {
    for (const tag of ['input', 'textarea', 'select']) {
      const el = document.createElement(tag);
      expect(isSymbolDeleteKey(ev('Delete', {}, el)), tag).toBe(false);
      expect(isSymbolDeleteKey(ev('Backspace', {}, el)), tag).toBe(false);
    }
  });

  it('rejects typing-target doubles by tag name and by isContentEditable', () => {
    expect(isSymbolDeleteKey(ev('Delete', {}, { tagName: 'INPUT' }))).toBe(false);
    expect(isSymbolDeleteKey(ev('Backspace', {}, { tagName: 'TEXTAREA' }))).toBe(false);
    expect(isSymbolDeleteKey(ev('Delete', {}, { tagName: 'SELECT' }))).toBe(false);
    expect(isSymbolDeleteKey(ev('Delete', {}, { tagName: 'DIV', isContentEditable: true }))).toBe(false);
    expect(isSymbolDeleteKey(ev('Backspace', {}, { tagName: 'DIV', isContentEditable: true }))).toBe(false);
  });

  it('rejects a typing target even with a modifier-free Delete on a number or range input', () => {
    for (const type of ['number', 'range', 'text']) {
      const input = document.createElement('input');
      input.type = type;
      expect(isSymbolDeleteKey(ev('Delete', {}, input)), type).toBe(false);
    }
  });
});

describe('shortcutAction next to isSymbolDeleteKey', () => {
  type ActionEvent = Parameters<typeof shortcutAction>[0];
  const action = (key: string, mods: { ctrl?: boolean; meta?: boolean; shift?: boolean } = {}): unknown =>
    shortcutAction({
      key,
      ctrlKey: mods.ctrl ?? false,
      metaKey: mods.meta ?? false,
      shiftKey: mods.shift ?? false,
      target: null,
    } as ActionEvent);

  it('still maps Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y and nothing else', () => {
    expect(action('z', { ctrl: true })).toBe('undo');
    expect(action('z', { meta: true })).toBe('undo');
    expect(action('Z', { ctrl: true, shift: true })).toBe('redo');
    expect(action('y', { ctrl: true })).toBe('redo');
    expect(action('Delete')).toBeNull();
    expect(action('Backspace')).toBeNull();
    expect(action('Delete', { ctrl: true })).toBeNull();
    expect(action('Backspace', { meta: true })).toBeNull();
  });
});
