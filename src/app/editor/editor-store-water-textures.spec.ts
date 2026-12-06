import { createMapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { projectWaterColors, projectWaterTextureRandomise, projectWaterTextures, setProjectWaterColors, setProjectWaterTextureRandomise, setProjectWaterTextures } from '../map/water-textures';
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

  it('switches Randomise per area as an undo step: dirty, one emission each, undo and redo restore it', () => {
    store.markDocumentSaved(store.documentRevision());
    expect(store.waterTextureRandomise()).toBeNull();
    expect(store.setWaterTextureRandomise('sea', true)).toBe(true);
    expect(store.waterTextureRandomise()).toEqual({ sea: true });
    expect(store.project.settings.waterTextureRandomise).toEqual({ sea: true });
    expect(store.documentDirty()).toBe(true);
    expect(store.canUndo()).toBe(true);
    expect(store.setWaterTextureRandomise('sea', true)).toBe(false);
    expect(store.setWaterTextureRandomise('water', true)).toBe(true);
    expect(store.waterTextureRandomise()).toEqual({ sea: true, water: true });
    expect(emissions).toBe(2);

    store.undo();
    expect(store.waterTextureRandomise()).toEqual({ sea: true });
    store.undo();
    expect(store.waterTextureRandomise()).toBeNull();
    expect(Object.hasOwn(store.project.settings, 'waterTextureRandomise')).toBe(false);
    expect(emissions).toBe(4);
    store.redo();
    expect(store.waterTextureRandomise()).toEqual({ sea: true });
    expect(emissions).toBe(5);

    expect(store.setWaterTextureRandomise('sea', false)).toBe(true);
    expect(Object.hasOwn(store.project.settings, 'waterTextureRandomise')).toBe(false);
    expect(store.setWaterTextureRandomise('sea', false)).toBe(false);
    expect(store.setWaterTextureRandomise('deep' as never, true)).toBe(false);
    expect(store.setWaterTextureRandomise('sea', 'yes' as never)).toBe(false);
  });

  it('follows the opened project silently, Randomise included', () => {
    const source = createMapProject({ width: 128, height: 128 });
    setProjectWaterTextureRandomise(source, { water: true });
    const parsed = parseProjectFile(serializeProject(source));
    if (!parsed.ok) throw new Error(parsed.error);
    store.loadProject(parsed.project);
    expect(store.waterTextureRandomise()).toEqual({ water: true });
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    expect(store.waterTextureRandomise()).toBeNull();
    expect(projectWaterTextureRandomise(store.project)).toBeNull();
    expect(emissions).toBe(0);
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

describe('EditorStore water colours', () => {
  let store: EditorStore;
  let emissions: number;

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    emissions = 0;
    store.decorationsChanged.subscribe(() => emissions++);
  });

  it('sets one area at a time: dirty, one redraw emission each, no undo step', () => {
    expect(store.waterColors()).toBeNull();
    expect(store.setWaterColor('sea', '#1E6FA8')).toBe(true);
    expect(store.waterColors()).toEqual({ sea: '#1e6fa8' });
    expect(projectWaterColors(store.project)).toEqual({ sea: '#1e6fa8' });
    expect(store.documentDirty()).toBe(true);
    expect(store.setWaterColor('water', '#7fc8e0')).toBe(true);
    expect(store.waterColors()).toEqual({ sea: '#1e6fa8', water: '#7fc8e0' });
    expect(store.setWaterColor('water', '#7FC8E0')).toBe(false);
    expect(emissions).toBe(2);
    expect(store.canUndo()).toBe(false);
  });

  it('resets each area with null and removes the key when both use the theme colour', () => {
    store.setWaterColor('sea', '#1e6fa8');
    store.setWaterColor('water', '#7fc8e0');
    expect(store.setWaterColor('sea', null)).toBe(true);
    expect(store.waterColors()).toEqual({ water: '#7fc8e0' });
    expect(store.setWaterColor('sea', null)).toBe(false);
    expect(store.setWaterColor('water', null)).toBe(true);
    expect(store.waterColors()).toBeNull();
    expect(Object.hasOwn(store.project.settings, 'waterColors')).toBe(false);
  });

  it('rejects invalid input without change or emission', () => {
    for (const [terrain, color] of [['sea', 'blue'], ['sea', '#12345'], ['land', '#123456'], ['water', 0x123456]] as const) {
      expect(store.setWaterColor(terrain as never, color as never), `${terrain} ${color}`).toBe(false);
    }
    expect(store.waterColors()).toBeNull();
    expect(emissions).toBe(0);
  });

  it('keeps them through a theme switch and follows New and Open silently', () => {
    store.setWaterColor('sea', '#1e6fa8');
    store.setTheme('monochrome');
    expect(store.waterColors()).toEqual({ sea: '#1e6fa8' });
    const source = createMapProject({ width: 128, height: 128 });
    setProjectWaterColors(source, { water: '#7fc8e0' });
    const parsed = parseProjectFile(serializeProject(source));
    if (!parsed.ok) throw new Error(parsed.error);
    store.loadProject(parsed.project);
    expect(store.waterColors()).toEqual({ water: '#7fc8e0' });
    store.newProject();
    expect(store.waterColors()).toBeNull();
    expect(emissions).toBe(1);
  });
});
