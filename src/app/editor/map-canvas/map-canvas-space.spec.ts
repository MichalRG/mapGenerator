import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EditorStore } from '../editor-store';
import { MapCanvas } from './map-canvas';

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

function spaceEvent(type: 'keydown' | 'keyup'): KeyboardEvent {
  return new KeyboardEvent(type, { key: ' ', code: 'Space', bubbles: true, cancelable: true });
}

function press(target: EventTarget): KeyboardEvent {
  const event = spaceEvent('keydown');
  target.dispatchEvent(event);
  return event;
}

function release(target: EventTarget): KeyboardEvent {
  const event = spaceEvent('keyup');
  target.dispatchEvent(event);
  return event;
}

/**
 * Pointer handlers are attached to the container only when a 2D context exists, so they are not
 * wired under jsdom. onPointerDown, onPointerMove and onPointerEnd are private, so these specs call
 * them directly with minimal event doubles.
 */
interface PointerHandlers {
  onPointerDown(e: unknown): void;
  onPointerMove(e: unknown): void;
  onPointerEnd(e: unknown): void;
}

function pointer(button: number, x: number, y: number, pointerId = 1) {
  return { button, clientX: x, clientY: y, pointerId, preventDefault: () => undefined };
}

describe('MapCanvas Space handling (jsdom, no 2D context)', () => {
  let fixture: ComponentFixture<MapCanvas>;
  let store: EditorStore;
  let handlers: PointerHandlers;
  const added: HTMLElement[] = [];

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({
      imports: [MapCanvas],
      providers: [EditorStore],
    }).compileComponents();
    fixture = TestBed.createComponent(MapCanvas);
    store = TestBed.inject(EditorStore);
    handlers = fixture.componentInstance as unknown as PointerHandlers;
    await settle(fixture);
  });

  afterEach(() => {
    for (const el of added.splice(0)) el.remove();
    vi.restoreAllMocks();
  });

  function attach<T extends HTMLElement>(el: T): T {
    document.body.appendChild(el);
    added.push(el);
    return el;
  }

  function focusedButton(label = 'Land'): HTMLButtonElement {
    const button = attach(document.createElement('button'));
    button.type = 'button';
    button.textContent = label;
    button.focus();
    return button;
  }

  function anyPainted(): boolean {
    return store.project.terrain.some((v) => v !== 0) || store.project.biome.some((v) => v !== 0);
  }

  describe('keyboard default handling', () => {
    it('does not prevent Space keydown on a focused button', () => {
      const button = focusedButton();
      expect(document.activeElement).toBe(button);
      expect(press(button).defaultPrevented).toBe(false);
    });

    it('does not prevent Space keydown on role=button or summary elements', () => {
      const div = attach(document.createElement('div'));
      div.setAttribute('role', 'button');
      expect(press(div).defaultPrevented).toBe(false);
      const summary = attach(document.createElement('summary'));
      expect(press(summary).defaultPrevented).toBe(false);
    });

    it('prevents Space keydown on the body (page scrolling stays suppressed)', () => {
      expect(press(document.body).defaultPrevented).toBe(true);
    });

    it('prevents Space keydown on a plain container', () => {
      const div = attach(document.createElement('div'));
      expect(press(div).defaultPrevented).toBe(true);
    });

    it.each(['input', 'textarea', 'select'])('does not prevent Space keydown or keyup on a %s', (tag) => {
      const el = attach(document.createElement(tag));
      expect(press(el).defaultPrevented).toBe(false);
      expect(release(el).defaultPrevented).toBe(false);
    });

    it('does not prevent Space typed into an input with id brush-size', () => {
      const input = attach(document.createElement('input'));
      input.id = 'brush-size';
      input.type = 'number';
      input.focus();
      expect(press(input).defaultPrevented).toBe(false);
      expect(release(input).defaultPrevented).toBe(false);
    });

    it('does not prevent Space keyup when no pan happened during the hold', () => {
      const button = focusedButton();
      press(button);
      expect(release(button).defaultPrevented).toBe(false);
      press(document.body);
      expect(release(document.body).defaultPrevented).toBe(false);
    });

    it('does not prevent other keys', () => {
      const down = new KeyboardEvent('keydown', { key: 'a', code: 'KeyA', bubbles: true, cancelable: true });
      document.body.dispatchEvent(down);
      expect(down.defaultPrevented).toBe(false);
      const up = new KeyboardEvent('keyup', { key: 'a', code: 'KeyA', bubbles: true, cancelable: true });
      document.body.dispatchEvent(up);
      expect(up.defaultPrevented).toBe(false);
    });

    it('does not prevent the next body Space keyup after a window blur', () => {
      press(document.body);
      window.dispatchEvent(new Event('blur'));
      expect(release(document.body).defaultPrevented).toBe(false);
    });

    it('stops listening once destroyed', () => {
      fixture.destroy();
      expect(press(document.body).defaultPrevented).toBe(false);
    });
  });

  describe('pan or paint decision', () => {
    it('paints with a brush tool when Space is not held', () => {
      handlers.onPointerDown(pointer(0, 100, 100));
      expect(anyPainted()).toBe(true);
      handlers.onPointerEnd(pointer(0, 100, 100));
      expect(store.canUndo()).toBe(true);
    });

    it('pans and does not paint on Space+drag with body focus', () => {
      press(document.body);
      handlers.onPointerDown(pointer(0, 100, 100));
      handlers.onPointerMove(pointer(0, 130, 120));
      handlers.onPointerEnd(pointer(0, 130, 120));
      expect(anyPainted()).toBe(false);
      expect(store.canUndo()).toBe(false);
      expect(store.view().x).toBe(30);
      expect(store.view().y).toBe(20);
    });

    it('pans and does not paint on Space+drag while a tool button has focus (S1b defect)', () => {
      const button = focusedButton('Land');
      press(button);
      handlers.onPointerDown(pointer(0, 100, 100));
      handlers.onPointerMove(pointer(0, 160, 90));
      handlers.onPointerEnd(pointer(0, 160, 90));
      expect(anyPainted()).toBe(false);
      expect(store.canUndo()).toBe(false);
      expect(store.view().x).toBe(60);
      expect(store.view().y).toBe(-10);
    });

    it('leaves Undo disabled and adds no undo step on Space+drag with the Undo button focused', () => {
      const undo = focusedButton('Undo');
      press(undo);
      handlers.onPointerDown(pointer(0, 50, 50));
      handlers.onPointerMove(pointer(0, 70, 70));
      handlers.onPointerEnd(pointer(0, 70, 70));
      expect(anyPainted()).toBe(false);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
    });

    it('does not leave a focused space-activated button focused once a Space-pan starts', () => {
      const button = focusedButton();
      expect(document.activeElement).toBe(button);
      press(button);
      handlers.onPointerDown(pointer(0, 100, 100));
      expect(document.activeElement).not.toBe(button);
    });

    it('prevents the Space keyup after a Space-pan, on the button and on the body', () => {
      const button = focusedButton();
      press(button);
      handlers.onPointerDown(pointer(0, 100, 100));
      handlers.onPointerEnd(pointer(0, 100, 100));
      expect(release(button).defaultPrevented).toBe(true);

      press(document.body);
      handlers.onPointerDown(pointer(0, 100, 100));
      handlers.onPointerEnd(pointer(0, 100, 100));
      expect(release(document.body).defaultPrevented).toBe(true);
    });

    it('does not prevent a second Space keyup, and a later primary drag paints again', () => {
      press(document.body);
      handlers.onPointerDown(pointer(0, 100, 100));
      handlers.onPointerEnd(pointer(0, 100, 100));
      expect(release(document.body).defaultPrevented).toBe(true);
      expect(release(document.body).defaultPrevented).toBe(false);

      handlers.onPointerDown(pointer(0, 100, 100));
      handlers.onPointerEnd(pointer(0, 100, 100));
      expect(anyPainted()).toBe(true);
      expect(store.canUndo()).toBe(true);
    });

    it('paints again after a window blur that followed a Space press', () => {
      press(document.body);
      window.dispatchEvent(new Event('blur'));
      handlers.onPointerDown(pointer(0, 100, 100));
      handlers.onPointerEnd(pointer(0, 100, 100));
      expect(anyPainted()).toBe(true);
    });

    it('stops an active Space-pan on window blur', () => {
      press(document.body);
      handlers.onPointerDown(pointer(0, 100, 100));
      window.dispatchEvent(new Event('blur'));
      handlers.onPointerMove(pointer(0, 150, 150));
      expect(store.view().x).toBe(0);
      expect(store.view().y).toBe(0);
    });

    it('does not enter pan mode for Space typed into an input, so a drag paints', () => {
      const input = attach(document.createElement('input'));
      input.id = 'brush-size';
      input.focus();
      press(input);
      release(input);
      handlers.onPointerDown(pointer(0, 100, 100));
      handlers.onPointerEnd(pointer(0, 100, 100));
      expect(anyPainted()).toBe(true);
    });

    it('still pans with the middle button without Space', () => {
      handlers.onPointerDown(pointer(1, 100, 100));
      handlers.onPointerMove(pointer(1, 110, 140));
      handlers.onPointerEnd(pointer(1, 110, 140));
      expect(anyPainted()).toBe(false);
      expect(store.view().x).toBe(10);
      expect(store.view().y).toBe(40);
    });

    it('still pans with the Pan tool and the primary button', () => {
      store.selectTool('pan');
      handlers.onPointerDown(pointer(0, 100, 100));
      handlers.onPointerMove(pointer(0, 90, 95));
      handlers.onPointerEnd(pointer(0, 90, 95));
      expect(anyPainted()).toBe(false);
      expect(store.view().x).toBe(-10);
      expect(store.view().y).toBe(-5);
    });

    it('does not start a stroke for the secondary button', () => {
      handlers.onPointerDown(pointer(2, 100, 100));
      handlers.onPointerEnd(pointer(2, 100, 100));
      expect(anyPainted()).toBe(false);
      expect(store.canUndo()).toBe(false);
    });
  });
});
