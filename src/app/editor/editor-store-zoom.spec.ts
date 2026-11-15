import { MAX_ZOOM, MIN_ZOOM, fitView } from '../map/coordinates';
import { EditorStore } from './editor-store';

function expected(store: EditorStore): string {
  return `${Math.round(store.view().scale * 100)}%`;
}

describe('EditorStore.zoomText', () => {
  let store: EditorStore;

  beforeEach(() => {
    store = new EditorStore();
  });

  it('reads 100% in a fresh store', () => {
    expect(store.zoomText()).toBe('100%');
  });

  it('follows the fitted scale after setViewportSize and resetView', () => {
    store.setViewportSize(800, 600);
    store.resetView();
    const fitted = fitView(2048, 2048, 800, 600).scale;
    expect(store.zoomText()).toBe(`${Math.round(fitted * 100)}%`);
    expect(store.zoomText()).toBe(expected(store));
  });

  it('follows zoomIn and zoomOut', () => {
    store.setViewportSize(800, 600);
    store.zoomIn();
    expect(store.zoomText()).toBe('125%');
    expect(store.zoomText()).toBe(expected(store));
    store.zoomOut();
    store.zoomOut();
    expect(store.zoomText()).toBe('80%');
    expect(store.zoomText()).toBe(expected(store));
  });

  it('follows zoomAt with an arbitrary factor and rounds to a whole percent', () => {
    store.zoomAt({ x: 10, y: 10 }, 1.2345);
    expect(store.zoomText()).toBe(expected(store));
    expect(store.zoomText()).toBe('123%');
  });

  it('is not affected by panning', () => {
    store.zoomIn();
    const before = store.zoomText();
    store.panBy(123, -45);
    expect(store.zoomText()).toBe(before);
  });

  it('reaches 1600% at the maximum zoom and stays there', () => {
    for (let i = 0; i < 40; i++) store.zoomIn();
    expect(store.view().scale).toBe(MAX_ZOOM);
    expect(store.zoomText()).toBe('1600%');
    store.zoomIn();
    expect(store.zoomText()).toBe('1600%');
  });

  it('reaches 5% at the minimum zoom and stays there', () => {
    for (let i = 0; i < 40; i++) store.zoomOut();
    expect(store.view().scale).toBe(MIN_ZOOM);
    expect(store.zoomText()).toBe('5%');
    store.zoomOut();
    expect(store.zoomText()).toBe('5%');
  });

  it('returns to the formula value after resetView from an extreme zoom', () => {
    store.setViewportSize(800, 600);
    for (let i = 0; i < 40; i++) store.zoomIn();
    store.resetView();
    expect(store.zoomText()).toBe(expected(store));
    expect(store.zoomText()).not.toBe('1600%');
  });
});
