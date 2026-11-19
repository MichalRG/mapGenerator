import type { Observable, Subscription } from 'rxjs';
import type { Signal } from '@angular/core';
import type { Point } from '../map/coordinates';
import { createMapProject } from '../map/map-project';
import { EditorStore, type StrokeActivity } from './editor-store';
import type { ToolId } from './tools';

// P1 DEBT D3b, AC9: the store tells when a terrain stroke is open and when one ended.

const tid = (id: string): ToolId => id as unknown as ToolId;
const pt = (x: number, y: number): Point => ({ x, y });

describe('EditorStore stroke activity', () => {
  let store: EditorStore;
  let activity: StrokeActivity;
  let ended: number;
  let subscription: Subscription;

  beforeEach(() => {
    store = new EditorStore();
    activity = store as unknown as StrokeActivity;
    ended = 0;
    subscription = (activity.strokeEnded as Observable<void>).subscribe(() => {
      ended++;
    });
    store.selectTool(tid('land'));
  });

  afterEach(() => {
    subscription.unsubscribe();
  });

  const active = (): boolean => (activity.strokeActive as Signal<boolean>)();

  it('is not active before any stroke', () => {
    expect(active()).toBe(false);
    expect(ended).toBe(0);
  });

  it('becomes active on beginStroke with a brush tool and inactive, with one emission, on endStroke', () => {
    store.beginStroke(pt(100, 100));
    expect(active()).toBe(true);
    expect(ended).toBe(0);
    store.extendStroke(pt(140, 100));
    expect(active()).toBe(true);
    store.endStroke();
    expect(active()).toBe(false);
    expect(ended).toBe(1);
  });

  it('is already active when the first region change of the stroke arrives', () => {
    const seen: boolean[] = [];
    const sub = store.regionChanged.subscribe(() => seen.push(active()));
    store.beginStroke(pt(100, 100));
    sub.unsubscribe();
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((v: boolean) => v)).toBe(true);
  });

  it('emits once for a stroke that changed no cell', () => {
    store.selectTool(tid('sea'));
    store.beginStroke(pt(100, 100));
    store.endStroke();
    expect(active()).toBe(false);
    expect(ended).toBe(1);
  });

  it('does not emit for an endStroke without a stroke', () => {
    store.endStroke();
    store.beginStroke(pt(100, 100));
    store.endStroke();
    store.endStroke();
    expect(ended).toBe(1);
  });

  it('ends the previous stroke once when a second beginStroke starts', () => {
    store.beginStroke(pt(100, 100));
    store.beginStroke(pt(300, 300));
    expect(ended).toBe(1);
    expect(active()).toBe(true);
    store.endStroke();
    expect(ended).toBe(2);
    expect(active()).toBe(false);
  });

  it('stays inactive and silent for a non-brush tool', () => {
    store.selectTool(tid('pan'));
    store.beginStroke(pt(100, 100));
    expect(active()).toBe(false);
    expect(ended).toBe(0);
  });

  it('stays inactive and silent for a non-finite point', () => {
    store.beginStroke(pt(Number.NaN, 100));
    expect(active()).toBe(false);
    expect(ended).toBe(0);
  });

  it('keeps an open stroke active when a later beginStroke is refused', () => {
    store.beginStroke(pt(100, 100));
    store.beginStroke(pt(Number.POSITIVE_INFINITY, 0));
    expect(active()).toBe(true);
    expect(ended).toBe(0);
  });

  it('ends the stroke when Land is locked', () => {
    store.beginStroke(pt(100, 100));
    store.setLayerLocked('land', true);
    expect(active()).toBe(false);
    expect(ended).toBe(1);
  });

  it('ends the stroke on undo and on redo, once each', () => {
    store.beginStroke(pt(100, 100));
    store.endStroke();
    ended = 0;
    store.beginStroke(pt(300, 300));
    store.undo();
    expect(active()).toBe(false);
    expect(ended).toBe(1);
    store.redo();
    expect(active()).toBe(false);
    expect(ended).toBe(1);
    store.beginStroke(pt(500, 500));
    store.undo();
    expect(ended).toBe(2);
  });

  it('turns inactive without an emission on New', () => {
    store.beginStroke(pt(100, 100));
    store.newProject();
    expect(active()).toBe(false);
    expect(ended).toBe(0);
    store.endStroke();
    expect(ended).toBe(0);
  });

  it('turns inactive without an emission on Open', () => {
    store.beginStroke(pt(100, 100));
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    expect(active()).toBe(false);
    expect(ended).toBe(0);
  });
});
