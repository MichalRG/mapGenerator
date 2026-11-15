import { SpacePan, isSpaceActivatedTarget, isSpaceKey } from './space-pan';

type KeyLike = Pick<KeyboardEvent, 'key' | 'code' | 'target'>;

function ev(key: string, target: unknown, code = ''): KeyLike {
  return { key, code, target } as KeyLike;
}

/** A Space key event on the given target. */
function space(target: unknown): KeyLike {
  return ev(' ', target, 'Space');
}

const BUTTON = { tagName: 'BUTTON' };
const BODY = { tagName: 'BODY' };
const DIV = { tagName: 'DIV' };
const DOCUMENT = { nodeName: '#document' };

describe('isSpaceKey', () => {
  it('accepts key " " or code "Space"', () => {
    expect(isSpaceKey({ key: ' ', code: '' })).toBe(true);
    expect(isSpaceKey({ key: ' ', code: 'Space' })).toBe(true);
    expect(isSpaceKey({ key: 'Unidentified', code: 'Space' })).toBe(true);
  });

  it('rejects other keys', () => {
    expect(isSpaceKey({ key: 'a', code: 'KeyA' })).toBe(false);
    expect(isSpaceKey({ key: 'Enter', code: 'Enter' })).toBe(false);
    expect(isSpaceKey({ key: '', code: '' })).toBe(false);
    expect(isSpaceKey({ key: 'Spacebar', code: 'KeyS' })).toBe(false);
  });
});

describe('isSpaceActivatedTarget', () => {
  it('is true for BUTTON and SUMMARY in any letter case', () => {
    for (const tagName of ['BUTTON', 'button', 'Button', 'SUMMARY', 'summary']) {
      expect(isSpaceActivatedTarget({ tagName })).toBe(true);
    }
  });

  it('is true for role=button on any element', () => {
    const el = { tagName: 'DIV', getAttribute: (name: string) => (name === 'role' ? 'button' : null) };
    expect(isSpaceActivatedTarget(el)).toBe(true);
  });

  it('is false for other roles and other elements', () => {
    const link = { tagName: 'DIV', getAttribute: (name: string) => (name === 'role' ? 'link' : null) };
    expect(isSpaceActivatedTarget(link)).toBe(false);
    for (const tagName of ['DIV', 'BODY', 'A', 'SPAN', 'INPUT', 'CANVAS']) {
      expect(isSpaceActivatedTarget({ tagName })).toBe(false);
    }
  });

  it('is false for null, undefined, primitives and objects without a usable tagName', () => {
    expect(isSpaceActivatedTarget(null)).toBe(false);
    expect(isSpaceActivatedTarget(undefined)).toBe(false);
    expect(isSpaceActivatedTarget(42)).toBe(false);
    expect(isSpaceActivatedTarget('button')).toBe(false);
    expect(isSpaceActivatedTarget(true)).toBe(false);
    expect(isSpaceActivatedTarget({})).toBe(false);
    expect(isSpaceActivatedTarget({ tagName: 5 })).toBe(false);
    expect(isSpaceActivatedTarget({ getAttribute: 'button' })).toBe(false);
  });
});

describe('SpacePan', () => {
  let sp: SpacePan;

  beforeEach(() => {
    sp = new SpacePan();
  });

  it('starts with nothing held and nothing panned', () => {
    expect(sp.held).toBe(false);
    expect(sp.pannedDuringHold).toBe(false);
  });

  describe('keydown', () => {
    it('ignores non-Space keys and leaves the state unchanged', () => {
      expect(sp.keydown(ev('a', BODY, 'KeyA'))).toBe('ignore');
      expect(sp.keydown(ev('Enter', BUTTON, 'Enter'))).toBe('ignore');
      expect(sp.held).toBe(false);
      expect(sp.pannedDuringHold).toBe(false);
    });

    it('leaves an existing held and panned state unchanged for a non-Space key', () => {
      sp.keydown(space(BODY));
      sp.pointerDown(0, 'land');
      expect(sp.keydown(ev('a', BODY, 'KeyA'))).toBe('ignore');
      expect(sp.held).toBe(true);
      expect(sp.pannedDuringHold).toBe(true);
    });

    it.each([
      ['INPUT', { tagName: 'INPUT' }],
      ['TEXTAREA', { tagName: 'TEXTAREA' }],
      ['SELECT', { tagName: 'SELECT' }],
      ['lower-case input', { tagName: 'input' }],
      ['contentEditable element', { tagName: 'DIV', isContentEditable: true }],
    ])('ignores Space on a typing target (%s) and does not hold', (_name, target) => {
      expect(sp.keydown(space(target))).toBe('ignore');
      expect(sp.held).toBe(false);
      expect(sp.pannedDuringHold).toBe(false);
    });

    it('does not release an existing hold when Space is typed into an input', () => {
      sp.keydown(space(BODY));
      expect(sp.keydown(space({ tagName: 'INPUT' }))).toBe('ignore');
      expect(sp.held).toBe(true);
    });

    it.each([
      ['BUTTON', { tagName: 'BUTTON' }],
      ['SUMMARY', { tagName: 'SUMMARY' }],
      [
        'role=button',
        { tagName: 'DIV', getAttribute: (n: string) => (n === 'role' ? 'button' : null) },
      ],
    ])('holds without preventing the default on a space-activated target (%s)', (_name, target) => {
      expect(sp.keydown(space(target))).toBe('hold');
      expect(sp.held).toBe(true);
      expect(sp.pannedDuringHold).toBe(false);
    });

    it.each([
      ['body', BODY],
      ['container div', DIV],
      ['document', DOCUMENT],
      ['null', null],
    ])('holds and asks the caller to prevent the default on %s', (_name, target) => {
      expect(sp.keydown(space(target))).toBe('hold-prevent');
      expect(sp.held).toBe(true);
    });

    it('recognises Space by key only or by code only', () => {
      expect(sp.keydown(ev(' ', BODY, ''))).toBe('hold-prevent');
      sp.reset();
      expect(sp.keydown(ev('Unidentified', BODY, 'Space'))).toBe('hold-prevent');
      expect(sp.held).toBe(true);
    });

    it('never clears pannedDuringHold on a repeated Space keydown', () => {
      sp.keydown(space(BUTTON));
      sp.pointerDown(0, 'land');
      expect(sp.pannedDuringHold).toBe(true);
      expect(sp.keydown(space(BUTTON))).toBe('hold');
      expect(sp.keydown(space(BODY))).toBe('hold-prevent');
      expect(sp.held).toBe(true);
      expect(sp.pannedDuringHold).toBe(true);
    });
  });

  describe('pointerDown', () => {
    it('pans for the middle button in any state', () => {
      expect(sp.pointerDown(1, 'land')).toBe('pan');
      expect(sp.pointerDown(1, 'pan')).toBe('pan');
      sp.keydown(space(BODY));
      expect(sp.pointerDown(1, 'forest')).toBe('pan');
    });

    it('pans for the primary button while Space is held, whatever the tool', () => {
      sp.keydown(space(BODY));
      expect(sp.pointerDown(0, 'land')).toBe('pan');
      expect(sp.pannedDuringHold).toBe(true);
      expect(sp.pointerDown(0, 'forest')).toBe('pan');
      expect(sp.pointerDown(0, 'pan')).toBe('pan');
      expect(sp.held).toBe(true);
    });

    it('pans with the primary button when Space is held on a focused button (the S1b defect)', () => {
      expect(sp.keydown(space(BUTTON))).toBe('hold');
      expect(sp.pointerDown(0, 'land')).toBe('pan');
      expect(sp.pannedDuringHold).toBe(true);
    });

    it('pans for the primary button with the Pan tool and paints with any other tool', () => {
      expect(sp.pointerDown(0, 'pan')).toBe('pan');
      expect(sp.pointerDown(0, 'land')).toBe('paint');
      expect(sp.pointerDown(0, 'water')).toBe('paint');
      expect(sp.pointerDown(0, 'sea')).toBe('paint');
      expect(sp.pointerDown(0, 'forest')).toBe('paint');
      expect(sp.pointerDown(0, 'hills')).toBe('paint');
    });

    it('does not mark a hold as panned when Space is not held', () => {
      sp.pointerDown(0, 'pan');
      sp.pointerDown(0, 'land');
      sp.pointerDown(1, 'land');
      expect(sp.pannedDuringHold).toBe(false);
    });

    it.each([2, 3, 4, -1])('ignores button %i, also while Space is held', (button) => {
      expect(sp.pointerDown(button, 'land')).toBe('ignore');
      sp.keydown(space(BODY));
      expect(sp.pointerDown(button, 'land')).toBe('ignore');
      expect(sp.pannedDuringHold).toBe(false);
    });

    it('ignores Space typed into an input, so a later drag paints', () => {
      sp.keydown(space({ tagName: 'INPUT' }));
      expect(sp.pointerDown(0, 'land')).toBe('paint');
    });
  });

  describe('keyup', () => {
    it('returns false and leaves the state unchanged for a non-Space key', () => {
      sp.keydown(space(BODY));
      sp.pointerDown(0, 'land');
      expect(sp.keyup(ev('a', BODY, 'KeyA'))).toBe(false);
      expect(sp.held).toBe(true);
      expect(sp.pannedDuringHold).toBe(true);
    });

    it('returns false for a plain Space press and release on a button', () => {
      sp.keydown(space(BUTTON));
      expect(sp.keyup(space(BUTTON))).toBe(false);
      expect(sp.held).toBe(false);
      expect(sp.pannedDuringHold).toBe(false);
    });

    it('returns false for a plain Space press and release on the body', () => {
      sp.keydown(space(BODY));
      expect(sp.keyup(space(BODY))).toBe(false);
      expect(sp.held).toBe(false);
    });

    it('returns false for a Space keyup with no keydown', () => {
      expect(sp.keyup(space(BODY))).toBe(false);
      expect(sp.held).toBe(false);
    });

    it('returns true after a Space-pan and clears both flags', () => {
      sp.keydown(space(BODY));
      sp.pointerDown(0, 'land');
      expect(sp.keyup(space(BODY))).toBe(true);
      expect(sp.held).toBe(false);
      expect(sp.pannedDuringHold).toBe(false);
    });

    it('returns true when the keyup target differs from the keydown target', () => {
      sp.keydown(space(BUTTON));
      sp.pointerDown(0, 'land');
      expect(sp.keyup(space(BODY))).toBe(true);
    });

    it('returns true after a Space-pan with a null keyup target', () => {
      sp.keydown(space(BODY));
      sp.pointerDown(0, 'land');
      expect(sp.keyup(space(null))).toBe(true);
    });

    it('returns false the second time, because the flags were cleared', () => {
      sp.keydown(space(BODY));
      sp.pointerDown(0, 'land');
      expect(sp.keyup(space(BODY))).toBe(true);
      expect(sp.keyup(space(BODY))).toBe(false);
    });

    it('returns false for a typing target after a pan but still clears the flags', () => {
      sp.keydown(space(BODY));
      sp.pointerDown(0, 'land');
      expect(sp.keyup(space({ tagName: 'INPUT' }))).toBe(false);
      expect(sp.held).toBe(false);
      expect(sp.pannedDuringHold).toBe(false);
    });

    it('recognises Space on keyup by code as well as by key', () => {
      sp.keydown(space(BODY));
      sp.pointerDown(0, 'land');
      expect(sp.keyup(ev('Unidentified', BODY, 'Space'))).toBe(true);
    });

    it('does not suppress a hold with no pan, even after an earlier Space-pan', () => {
      sp.keydown(space(BODY));
      sp.pointerDown(0, 'land');
      sp.keyup(space(BODY));
      sp.keydown(space(BUTTON));
      expect(sp.keyup(space(BUTTON))).toBe(false);
    });
  });

  describe('regression: Space+drag with a focused button', () => {
    it('pans instead of painting, suppresses the release, then paints again', () => {
      expect(sp.keydown(space(BUTTON))).toBe('hold');
      expect(sp.pointerDown(0, 'land')).toBe('pan');
      expect(sp.pannedDuringHold).toBe(true);
      expect(sp.keyup(space(BUTTON))).toBe(true);
      expect(sp.pointerDown(0, 'land')).toBe('paint');
    });

    it('lets a plain Space press through to the focused button', () => {
      expect(sp.keydown(space(BUTTON))).toBe('hold');
      expect(sp.keyup(space(BUTTON))).toBe(false);
      expect(sp.pointerDown(0, 'land')).toBe('paint');
    });
  });

  describe('reset', () => {
    it('clears held and pannedDuringHold', () => {
      sp.keydown(space(BODY));
      sp.pointerDown(0, 'land');
      expect(sp.held).toBe(true);
      expect(sp.pannedDuringHold).toBe(true);
      sp.reset();
      expect(sp.held).toBe(false);
      expect(sp.pannedDuringHold).toBe(false);
      expect(sp.pointerDown(0, 'land')).toBe('paint');
    });

    it('makes the next Space keyup report nothing to suppress', () => {
      sp.keydown(space(BODY));
      sp.pointerDown(0, 'land');
      sp.reset();
      expect(sp.keyup(space(BODY))).toBe(false);
    });

    it('is harmless on a fresh instance', () => {
      sp.reset();
      expect(sp.held).toBe(false);
      expect(sp.pannedDuringHold).toBe(false);
    });
  });
});
