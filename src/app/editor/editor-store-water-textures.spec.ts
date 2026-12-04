import { createMapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { projectWaterTextures, setProjectWaterTextures } from '../map/water-textures';
import { EditorStore } from './editor-store';

describe('EditorStore water textures', () => {
  let store: EditorStore;
  let emissions: number;

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    emissions = 0;
    store.decorationsChanged.subscribe(() => emissions++);
  });

  it('turns them on and changes a variant: dirty, one emission each, no undo step', () => {
    expect(store.waterTextures()).toBeNull();
    expect(store.documentDirty()).toBe(false);
    expect(store.setWaterTextures({ sea: 'waves', water: 'ripples' })).toBe(true);
    expect(store.waterTextures()).toEqual({ sea: 'waves', water: 'ripples' });
    expect(projectWaterTextures(store.project)).toEqual({ sea: 'waves', water: 'ripples' });
    expect(store.documentDirty()).toBe(true);
    expect(store.setWaterTextures({ sea: 'stipple', water: 'ripples' })).toBe(true);
    expect(store.waterTextures()).toEqual({ sea: 'stipple', water: 'ripples' });
    expect(emissions).toBe(2);
    expect(store.canUndo()).toBe(false);
  });

  it('turns them off with null, removing the key', () => {
    store.setWaterTextures({ sea: 'waves', water: 'ripples' });
    expect(store.setWaterTextures(null)).toBe(true);
    expect(store.waterTextures()).toBeNull();
    expect(Object.hasOwn(store.project.settings, 'waterTextures')).toBe(false);
  });

  it('rejects invalid input and the current value without change or emission', () => {
    for (const value of [undefined, true, 'waves', {}, { sea: 'lava', water: 'waves' }, { sea: 'waves', deep: 'waves' }]) {
      expect(store.setWaterTextures(value), JSON.stringify(value)).toBe(false);
    }
    expect(store.setWaterTextures(null)).toBe(false);
    store.setWaterTextures({ sea: 'waves', water: 'ripples' });
    expect(store.setWaterTextures({ sea: 'waves', water: 'ripples' })).toBe(false);
    expect(emissions).toBe(1);
  });

  it('sets one area at a time and removes the key when both are None', () => {
    store.markDocumentSaved(store.documentRevision());
    expect(store.setWaterTexture('sea', 'waves')).toBe(true);
    expect(store.waterTextures()).toEqual({ sea: 'waves' });
    expect(store.documentDirty()).toBe(true);
    expect(store.setWaterTexture('water', 'ripples')).toBe(true);
    expect(store.waterTextures()).toEqual({ sea: 'waves', water: 'ripples' });
    expect(store.setWaterTexture('sea', null)).toBe(true);
    expect(projectWaterTextures(store.project)).toEqual({ water: 'ripples' });
    expect(store.setWaterTexture('sea', null)).toBe(false);
    expect(store.setWaterTexture('water', null)).toBe(true);
    expect(Object.hasOwn(store.project.settings, 'waterTextures')).toBe(false);
    expect(store.setWaterTexture('water', 'lava' as never)).toBe(false);
    expect(emissions).toBe(4);
    expect(store.canUndo()).toBe(false);
  });

  it('follows the opened project silently', () => {
    const source = createMapProject({ width: 128, height: 128 });
    setProjectWaterTextures(source, { sea: 'currents', water: 'stipple' });
    const parsed = parseProjectFile(serializeProject(source));
    if (!parsed.ok) throw new Error(parsed.error);
    store.loadProject(parsed.project);
    expect(store.waterTextures()).toEqual({ sea: 'currents', water: 'stipple' });
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    expect(store.waterTextures()).toBeNull();
    expect(emissions).toBe(0);
  });
});
