import {
  isProjectLayerLocked,
  projectLockedLayers,
  setProjectLayerHidden,
  setProjectLayerLocked,
  projectHiddenLayers,
  type MapLayer,
} from './layers';
import { createMapProject, type MapProject } from './map-project';

/**
 * The project helpers of layer locks (P1 LAYERS L2, AC23): an optional settings.lockedLayers array in
 * the canonical order that exists only while a layer is locked. Hostile settings objects must never
 * throw, and an inherited property is never read.
 */

const CANONICAL: MapLayer[] = ['labels', 'symbols', 'paths', 'land', 'water'];

const settingsRecord = (project: MapProject): Record<string, unknown> => project.settings as unknown as Record<string, unknown>;
const settingsKeys = (project: MapProject): string[] => Object.keys(project.settings);

describe('the lock helpers of a project', () => {
  let project: MapProject;

  beforeEach(() => {
    project = createMapProject({ width: 64, height: 48 });
  });

  it('start with every layer unlocked and the settings holding only the name', () => {
    expect(projectLockedLayers(project)).toEqual([]);
    for (const id of CANONICAL) expect(isProjectLayerLocked(project, id), id).toBe(false);
    expect(settingsKeys(project)).toEqual(['name']);
  });

  it('lock layers into settings.lockedLayers in the canonical order', () => {
    setProjectLayerLocked(project, 'water', true);
    setProjectLayerLocked(project, 'labels', true);
    expect(projectLockedLayers(project)).toEqual(['labels', 'water']);
    expect(isProjectLayerLocked(project, 'labels')).toBe(true);
    expect(isProjectLayerLocked(project, 'water')).toBe(true);
    expect(isProjectLayerLocked(project, 'land')).toBe(false);
    expect(settingsKeys(project)).toEqual(['name', 'lockedLayers']);
    expect(settingsRecord(project)['lockedLayers']).toEqual(['labels', 'water']);
  });

  it('delete the key when the last lock is removed and keep the other settings', () => {
    project.settings.name = 'Kept';
    setProjectLayerLocked(project, 'symbols', true);
    setProjectLayerLocked(project, 'paths', true);
    setProjectLayerLocked(project, 'symbols', false);
    expect(projectLockedLayers(project)).toEqual(['paths']);
    setProjectLayerLocked(project, 'paths', false);
    expect(projectLockedLayers(project)).toEqual([]);
    expect(settingsKeys(project)).toEqual(['name']);
    expect(project.settings.name).toBe('Kept');
  });

  it('treat locking a locked layer and unlocking an unlocked layer as no change', () => {
    setProjectLayerLocked(project, 'land', true);
    setProjectLayerLocked(project, 'land', true);
    expect(projectLockedLayers(project)).toEqual(['land']);
    setProjectLayerLocked(project, 'paths', false);
    expect(projectLockedLayers(project)).toEqual(['land']);
  });

  it('return a copy of the locks, so changing the result does not change the project', () => {
    setProjectLayerLocked(project, 'land', true);
    (projectLockedLayers(project) as MapLayer[]).push('water');
    expect(projectLockedLayers(project)).toEqual(['land']);
  });

  it('store a fresh array on every change instead of mutating the previous one', () => {
    setProjectLayerLocked(project, 'land', true);
    const first = settingsRecord(project)['lockedLayers'];
    setProjectLayerLocked(project, 'water', true);
    expect(settingsRecord(project)['lockedLayers']).not.toBe(first);
    expect(first).toEqual(['land']);
  });

  it('keep the name, theme, decorations and hidden layers untouched', () => {
    settingsRecord(project)['theme'] = 'parchment';
    settingsRecord(project)['borderFrame'] = true;
    settingsRecord(project)['compassRose'] = true;
    project.settings.name = 'Mapname';
    setProjectLayerHidden(project, 'symbols', true);
    setProjectLayerLocked(project, 'labels', true);
    expect(project.settings).toEqual({
      name: 'Mapname',
      theme: 'parchment',
      borderFrame: true,
      compassRose: true,
      hiddenLayers: ['symbols'],
      lockedLayers: ['labels'],
    });
    setProjectLayerLocked(project, 'labels', false);
    expect(project.settings).toEqual({
      name: 'Mapname',
      theme: 'parchment',
      borderFrame: true,
      compassRose: true,
      hiddenLayers: ['symbols'],
    });
  });

  it('keep locks and hidden layers independent of each other', () => {
    setProjectLayerHidden(project, 'land', true);
    setProjectLayerLocked(project, 'water', true);
    expect(projectHiddenLayers(project)).toEqual(['land']);
    expect(projectLockedLayers(project)).toEqual(['water']);
    setProjectLayerHidden(project, 'land', false);
    expect(projectLockedLayers(project)).toEqual(['water']);
    setProjectLayerLocked(project, 'water', false);
    setProjectLayerHidden(project, 'paths', true);
    expect(projectHiddenLayers(project)).toEqual(['paths']);
  });

  it('read a non-canonical stored lock array in the canonical order, without duplicates or junk', () => {
    settingsRecord(project)['lockedLayers'] = ['water', 'labels', 'water', 'bogus', '__proto__'];
    expect(projectLockedLayers(project)).toEqual(['labels', 'water']);
    expect(isProjectLayerLocked(project, 'water')).toBe(true);
  });

  it('never throw and never read an inherited or malformed lock value', () => {
    // Anchor: a real lock is read, so the cases below fail while the helpers are missing.
    setProjectLayerLocked(project, 'land', true);
    expect(projectLockedLayers(project)).toEqual(['land']);

    const inherited = Object.create({ lockedLayers: ['land'] }) as MapProject['settings'];
    expect(projectLockedLayers({ settings: inherited })).toEqual([]);
    expect(isProjectLayerLocked({ settings: inherited }, 'land')).toBe(false);

    const odd: unknown[] = ['land', 7, null, {}, { 0: 'land', length: 1 }, true];
    for (const value of odd) {
      settingsRecord(project)['lockedLayers'] = value;
      expect(() => projectLockedLayers(project), JSON.stringify(value)).not.toThrow();
      expect(projectLockedLayers(project), JSON.stringify(value)).toEqual([]);
    }
    const hostile = [{}, { settings: null }, { settings: 'land' }, { settings: undefined }] as unknown as MapProject[];
    for (const value of hostile) {
      expect(projectLockedLayers(value)).toEqual([]);
      expect(isProjectLayerLocked(value, 'land')).toBe(false);
    }
  });
});
