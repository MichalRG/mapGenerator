import { TestBed } from '@angular/core/testing';
import { createMapProject, type MapProject } from '../map/map-project';
import { serializeProject } from '../map/project-file';
import type { PlacedRegion } from '../map/regions';
import { EditorStore, type GenerateKeepChoice, type MapGeneration, type LayerLocking, type GenerateDialogState } from './editor-store';
import type { GenerationClient } from './generation-client';
import type { GenerationResult } from './generation-protocol';
import { GenerateDialog } from './generate-dialog/generate-dialog';

const OPTIONS = { seed: 7, style: 'islands', landAmount: 0.4, decorate: false };
const regionsOf = (project: MapProject): PlacedRegion[] =>
  (project as unknown as { regions: PlacedRegion[] }).regions;

function region(name: string): PlacedRegion {
  return {
    kind: 'kingdom', color: 'berry', borderStyle: 'solid',
    points: [{ x: 12, y: 12 }, { x: 52, y: 12 }, { x: 32, y: 40 }],
    name, description: `${name}\nLore`,
  };
}

describe('M2 regions during generation', () => {
  let store: EditorStore;
  let generation: MapGeneration;
  let keep: GenerateKeepChoice;
  let pending: ((result: GenerationResult) => void) | null;
  let requests: number;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [GenerateDialog], providers: [EditorStore] }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    regionsOf(store.project).push(region('First'), region('Second'));
    generation = store as unknown as MapGeneration;
    keep = store as unknown as GenerateKeepChoice;
    pending = null;
    requests = 0;
    const client: GenerationClient = {
      generate: () => {
        requests++;
        return new Promise<GenerationResult>((resolve) => { pending = resolve; });
      },
      dispose: () => undefined,
    };
    generation.setGenerationClient(client);
  });

  afterEach(() => vi.restoreAllMocks());

  function complete(): void {
    if (!pending) throw new Error('No pending generation');
    const terrain = store.project.terrain.slice();
    const biome = store.project.biome.slice();
    terrain[0] = 2;
    biome[0] = 1;
    pending({ columns: store.project.columns, rows: store.project.rows, terrain, biome, symbols: [] });
    pending = null;
  }

  it('M2 keep-on and programmatic generation retain regions while keep-off undo restores apply-time contents', async () => {
    const original = regionsOf(store.project).map((r) => JSON.parse(JSON.stringify(r)) as PlacedRegion);
    const kept = keep.generateMapFromDialog(OPTIONS, true);
    complete();
    expect(await kept).toBe('applied');
    expect(regionsOf(store.project)).toEqual(original);
    const programmatic = generation.generateMap(OPTIONS);
    complete();
    expect(await programmatic).toBe('applied');
    expect(regionsOf(store.project)).toEqual(original);
    const cleared = keep.generateMapFromDialog(OPTIONS, false);
    regionsOf(store.project).push(region('Added while waiting'));
    const before = serializeProject(store.project);
    complete();
    expect(await cleared).toBe('applied');
    expect(regionsOf(store.project)).toEqual([]);
    store.undo();
    expect(serializeProject(store.project)).toBe(before);
    store.redo();
    expect(regionsOf(store.project)).toEqual([]);
  });

  it('M2 Regions locks refuse keep-off at dispatch and apply but allow keep-on', async () => {
    const locking = store as unknown as LayerLocking;
    locking.setLayerLocked('regions', true);
    const before = serializeProject(store.project);
    expect(await keep.generateMapFromDialog(OPTIONS, false)).toBe('locked');
    expect(requests).toBe(0);
    expect(generation.generationMessage()).toContain('Regions');
    expect(serializeProject(store.project)).toBe(before);
    expect(store.canUndo()).toBe(false);
    const kept = keep.generateMapFromDialog(OPTIONS, true);
    complete();
    expect(await kept).toBe('applied');
    expect(regionsOf(store.project).map((r) => r.name)).toEqual(['First', 'Second']);
    locking.setLayerLocked('regions', false);
    const clearing = keep.generateMapFromDialog(OPTIONS, false);
    locking.setLayerLocked('regions', true);
    const atApply = serializeProject(store.project);
    complete();
    expect(await clearing).toBe('locked');
    expect(serializeProject(store.project)).toBe(atApply);
    store.undo();
    expect(store.canUndo()).toBe(false);
    expect(regionsOf(store.project).map((r) => r.name)).toEqual(['First', 'Second']);
  });

  it('M2 a regions-only map asks for keep-off confirmation that names region removal', async () => {
    keep.setGenerationKeepExisting(false);
    (store as unknown as GenerateDialogState).openGenerateDialog();
    const fixture = TestBed.createComponent(GenerateDialog);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const dialog = root.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog).not.toBeNull();
    const generate = Array.from(dialog?.querySelectorAll<HTMLButtonElement>('button') ?? []).find((b) => b.textContent?.trim() === 'Generate');
    expect(generate).toBeDefined();
    generate?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(dialog?.textContent).toMatch(/regions.*removed/i);
    expect(requests).toBe(0);
    expect(regionsOf(store.project).map((r) => r.name)).toEqual(['First', 'Second']);
    fixture.destroy();
  });
});
