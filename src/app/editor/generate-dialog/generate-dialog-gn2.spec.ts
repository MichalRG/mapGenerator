import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../../map/catalog';
import { createMapProject } from '../../map/map-project';
import { parseProjectFile, serializeProject } from '../../map/project-file';
import { EditorStore } from '../editor-store';
import type { GenerationClientRequest } from '../generation-client';
import {
  handleGenerationRequest,
  type GenerationResult,
} from '../generation-protocol';
import { SeedSource } from '../seed-source';
import { GenerateDialog } from './generate-dialog';

const size = { width: 321, height: 249 };
const climateLabels = [
  'Climate preset',
  'Desert areas',
  'Swamp areas',
  'Cold north',
];
const shareLabels = [
  'Plains (Grass)',
  'Forest',
  'Sand/Desert',
  'Swamp',
  'Snow',
];
const shareKeys = ['plains', 'forest', 'desert', 'swamp', 'snow'];

describe('GN2 Generate dialog acceptance', () => {
  let fixture: ComponentFixture<GenerateDialog> | undefined;
  let store: EditorStore;
  let calls: {
    request: GenerationClientRequest;
    resolve(result: GenerationResult): void;
  }[];

  beforeEach(async () => {
    calls = [];
    await TestBed.configureTestingModule({
      imports: [GenerateDialog],
      providers: [
        EditorStore,
        { provide: SeedSource, useValue: { next: () => 42 } },
      ],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject(size));
    store.setGenerationClient({
      generate: (request) =>
        new Promise((resolve) => calls.push({ request, resolve })),
      dispose: () => undefined,
    });
  });
  afterEach(() => {
    store.setGenerationClient(null);
    fixture?.destroy();
    fixture = undefined;
    TestBed.resetTestingModule();
  });
  function root(): HTMLElement {
    return fixture!.nativeElement;
  }
  async function settle(): Promise<void> {
    fixture!.detectChanges();
    await fixture!.whenStable();
    fixture!.detectChanges();
  }
  async function mount(): Promise<void> {
    fixture?.destroy();
    store.openGenerateDialog();
    fixture = TestBed.createComponent(GenerateDialog);
    await settle();
  }
  function labelNode(label: string): HTMLLabelElement | undefined {
    const labels = [...root().querySelectorAll('label')];
    return (
      labels.find((entry) => entry.textContent?.trim() === label) ??
      labels.find((entry) => {
        const text = entry.textContent?.trim() ?? '';
        return (
          text.startsWith(label + ' ') &&
          /^\d/.test(text.slice(label.length).trim())
        );
      })
    );
  }
  function control(label: string): HTMLSelectElement | HTMLInputElement {
    const node = labelNode(label);
    expect(node, `label ${label}`).toBeDefined();
    const target = node?.control;
    if (!(
      target instanceof HTMLSelectElement || target instanceof HTMLInputElement
    ))
      throw new Error(`Missing native control: ${label}`);
    return target;
  }
  function select(label: string): HTMLSelectElement {
    const target = control(label);
    expect(target).toBeInstanceOf(HTMLSelectElement);
    if (!(target instanceof HTMLSelectElement))
      throw new Error(`Not a select: ${label}`);
    return target;
  }
  function input(label: string): HTMLInputElement {
    const target = control(label);
    expect(target).toBeInstanceOf(HTMLInputElement);
    if (!(target instanceof HTMLInputElement))
      throw new Error(`Not an input: ${label}`);
    return target;
  }
  async function choose(label: string, value: string): Promise<void> {
    const target = control(label);
    target.value = value;
    target.dispatchEvent(
      new Event(
        target instanceof HTMLInputElement && target.type === 'range'
          ? 'input'
          : 'change',
        { bubbles: true },
      ),
    );
    await settle();
  }
  async function check(label: string, checked: boolean): Promise<void> {
    const target = input(label);
    target.checked = checked;
    target.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
  }
  async function click(label: string): Promise<void> {
    const button = [...root().querySelectorAll('button')].find(
      (entry) => entry.textContent?.trim() === label,
    );
    expect(button, label).toBeDefined();
    button!.click();
    await settle();
  }
  async function finish(index: number): Promise<GenerationResult> {
    const response = handleGenerationRequest({
      ...calls[index].request,
      id: index,
    });
    expect(response.ok, response.ok ? '' : response.error).toBe(true);
    if (!response.ok) throw new Error(response.error);
    calls[index].resolve(response);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await settle();
    return response;
  }
  function requestOptions(index: number): Record<string, unknown> {
    return calls[index].request.options as unknown as Record<string, unknown>;
  }
  async function setShares(values: number[]): Promise<void> {
    for (let i = 0; i < shareLabels.length; i++)
      await choose(shareLabels[i], String(values[i]));
  }
  function assertLocked(): void {
    for (const label of [
      ...climateLabels,
      ...shareLabels,
      'Style',
      'Generator',
      'Width',
      'Height',
    ]) {
      expect(control(label).disabled, label).toBe(true);
    }
  }

  it('uses the entire frame as the starting layout for Climate zones and allows a central sea', async () => {
    await mount();
    await choose('Climate preset', 'zoned');
    expect(select('Sea coverage').value).toBe('none');
    expect(input('Land amount').disabled).toBe(true);
    expect(select('Brush shape').disabled).toBe(true);
    await choose('Sea coverage', 'central');
    await choose('Brush shape', 'mixed');
    await click('Generate');
    expect(requestOptions(0)).toMatchObject({ climatePreset: 'zoned', seaCoverage: 'central', coastBrushShape: 'mixed' });
    await finish(0);
  });

  it('GN2 fresh World native defaults retain Style focus and Classic hides and omits climate options', async () => {
    await mount();
    expect(document.activeElement).toBe(select('Style'));
    expect(select('Generator').value).toBe('world');
    expect(
      [...select('Climate preset').options]
        .map((option) => [option.value, option.textContent?.trim()])
        .sort(),
    ).toEqual(
      [
        ['temperate', 'Temperate'],
        ['arid', 'Arid'],
        ['lush', 'Lush'],
        ['cold', 'Cold'],
        ['swampy', 'Swampy'],
        ['zoned', 'Climate zones'],
        ['custom', 'Custom'],
      ].sort(),
    );
    expect(select('Climate preset').value).toBe('temperate');
    for (const label of ['Desert areas', 'Swamp areas']) {
      expect(
        [...select(label).options]
          .map((option) => [option.value, option.textContent?.trim()])
          .sort(),
      ).toEqual(
        [
          ['none', 'None'],
          ['few', 'Few'],
          ['some', 'Some'],
          ['many', 'Many'],
        ].sort(),
      );
      expect(select(label).value).toBe('some');
    }
    expect(input('Cold north').type).toBe('checkbox');
    expect(input('Cold north').checked).toBe(false);
    for (const label of shareLabels) expect(labelNode(label)).toBeUndefined();
    await click('Generate');
    expect(calls).toHaveLength(1);
    expect(requestOptions(0)).toEqual({
      seed: 42,
      style: 'continents',
      landAmount: 0.4,
      decorate: true,
      mountainStyle: 'blended',
      terrainRelief: true,
      mirrorDecorations: true,
      generator: 'world',
      mountains: 'normal',
      mountainPasses: 'some',
      coastline: 'mixed',
      cliffs: 'some',
      wilds: 'light',
      seaCreatures: true,
      resources: 'some',
      crests: 'cities',
    });
    await finish(0);
    store.newProject(size);
    await mount();
    await choose('Climate preset', 'arid');
    await choose('Generator', 'classic');
    expect(select('Style')).toBeDefined();
    expect(select('Generator').value).toBe('classic');
    for (const label of [...climateLabels, ...shareLabels])
      expect(labelNode(label)).toBeUndefined();
    await click('Generate');
    expect(requestOptions(1)).toEqual({
      seed: 42,
      style: 'continents',
      landAmount: 0.4,
      decorate: true,
      mountainStyle: 'blended',
      terrainRelief: true,
      mirrorDecorations: true,
      cliffs: 'some',
      wilds: 'light',
      seaCreatures: true,
      resources: 'some',
      crests: 'cities',
    });
    await finish(1);
  }, 120000);

  it('GN2 Custom edits affect generation and independent climate preferences survive reopening New and Open without history', async () => {
    await mount();
    const original = serializeProject(store.project),
      revision = store.documentRevision();
    await choose('Climate preset', 'custom');
    for (let i = 0; i < shareLabels.length; i++) {
      const range = input(shareLabels[i]);
      expect(range.type).toBe('range');
      expect([range.min, range.max, range.step]).toEqual(['0', '100', '1']);
      expect(Number(range.value)).toBe([55, 31, 7, 3, 4][i]);
      expect(range.tabIndex).toBeGreaterThanOrEqual(0);
      range.focus();
      expect(document.activeElement).toBe(range);
    }
    const retained = [71, 13, 9, 5, 2];
    await setShares(retained);
    for (let i = 0; i < shareLabels.length; i++) {
      expect(Number(input(shareLabels[i]).value)).toBe(retained[i]);
      expect(root().textContent).toMatch(
        new RegExp(`\\b${retained[i]}(?:\\s*%|\\b)`),
      );
    }
    await choose('Desert areas', 'few');
    expect(select('Swamp areas').value).toBe('some');
    expect(select('Climate preset').value).toBe('custom');
    await choose('Swamp areas', 'many');
    expect(select('Desert areas').value).toBe('few');
    for (const preset of [
      'cold',
      'temperate',
      'arid',
      'lush',
      'swampy',
      'custom',
    ]) {
      await choose('Climate preset', preset);
      expect(input('Cold north').checked).toBe(preset === 'cold');
      expect(select('Desert areas').value).toBe('few');
      expect(select('Swamp areas').value).toBe('many');
    }
    expect(shareLabels.map((label) => Number(input(label).value))).toEqual(
      retained,
    );
    await check('Cold north', true);
    expect(select('Climate preset').value).toBe('custom');
    expect(serializeProject(store.project)).toBe(original);
    expect(store.documentRevision()).toBe(revision);
    expect(store.canUndo()).toBe(false);
    expect(store.documentDirty()).toBe(false);
    const remembered = () => {
      expect(select('Climate preset').value).toBe('custom');
      expect(select('Desert areas').value).toBe('few');
      expect(select('Swamp areas').value).toBe('many');
      expect(input('Cold north').checked).toBe(true);
      expect(shareLabels.map((label) => Number(input(label).value))).toEqual(
        retained,
      );
      expect(store.canUndo()).toBe(false);
      expect(store.documentDirty()).toBe(false);
    };
    await choose('Generator', 'classic');
    await choose('Generator', 'world');
    remembered();
    store.closeGenerateDialog();
    await mount();
    remembered();
    store.newProject(size);
    await mount();
    remembered();
    const opened = parseProjectFile(original);
    expect(opened.ok).toBe(true);
    if (!opened.ok) throw new Error(opened.error);
    store.loadProject(opened.project);
    await mount();
    remembered();

    const rasters: Uint8Array[] = [];
    for (const values of [
      [100, 0, 0, 0, 0],
      [0, 100, 0, 0, 0],
    ]) {
      store.newProject(size);
      await mount();
      await choose('Climate preset', 'custom');
      await setShares(values);
      await click('Generate');
      const index = calls.length - 1;
      expect(requestOptions(index)['customShares']).toEqual(
        Object.fromEntries(shareKeys.map((key, i) => [key, values[i]])),
      );
      rasters.push((await finish(index)).biome);
    }
    expect(
      rasters[0].filter((b) => b === BiomeCode.Grass).length,
    ).toBeGreaterThan(rasters[1].filter((b) => b === BiomeCode.Grass).length);
    const presetRasters: Uint8Array[] = [];
    for (const values of [
      [100, 0, 0, 0, 0],
      [0, 100, 0, 0, 0],
    ]) {
      store.newProject(size);
      await mount();
      await choose('Climate preset', 'custom');
      await setShares(values);
      await choose('Climate preset', 'arid');
      await click('Generate');
      const index = calls.length - 1;
      expect(Object.hasOwn(requestOptions(index), 'customShares')).toBe(false);
      presetRasters.push((await finish(index)).biome);
    }
    expect(presetRasters[0]).toEqual(presetRasters[1]);
  }, 120000);

  it('GN2 same-size and resized confirmation snapshots climate shares locks controls and Back sends no request', async () => {
    await mount();
    expect(select('Climate preset').value).toBe('temperate');
    for (const resized of [false, true]) {
      const project = createMapProject(size);
      project.terrain.fill(TerrainCode.Land);
      store.loadProject(project);
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 80, y: 80 });
      await mount();
      await choose('Climate preset', 'custom');
      await setShares([18, 18, 23, 20, 21]);
      await choose('Desert areas', 'many');
      await choose('Swamp areas', 'few');
      await check('Cold north', true);
      const target = resized ? { width: 513, height: 385 } : size;
      for (const [label, value] of [
        ['Width', target.width],
        ['Height', target.height],
      ] as const) {
        input(label).value = String(value);
        input(label).dispatchEvent(new Event('input', { bubbles: true }));
      }
      await settle();
      const before = serializeProject(project),
        count = calls.length;
      await click('Generate');
      assertLocked();
      expect(calls).toHaveLength(count);
      await click('Back');
      expect(calls).toHaveLength(count);
      expect(serializeProject(project)).toBe(before);
      expect(select('Climate preset').disabled).toBe(false);
      await click('Generate');
      assertLocked();
      // Synthetic events can reach handlers even on disabled native controls.
      await setShares([99, 0, 0, 0, 1]);
      await choose('Desert areas', 'none');
      await choose('Swamp areas', 'none');
      await check('Cold north', false);
      await choose('Climate preset', 'arid');
      // Existing public preferences can change independently of the locked dialog.
      store.setGenerationGenerator('classic');
      await click(resized ? 'Discard changes' : 'Replace terrain');
      expect(calls).toHaveLength(count + 1);
      expect(calls[count].request).toEqual({
        ...target,
        options: {
          seed: 42,
          style: 'continents',
          landAmount: 0.4,
          decorate: true,
          mountainStyle: 'blended',
          terrainRelief: true,
          mirrorDecorations: true,
          generator: 'world',
          mountains: 'normal',
          mountainPasses: 'some',
          coastline: 'mixed',
          climatePreset: 'custom',
          customShares: {
            plains: 18,
            forest: 18,
            desert: 23,
            swamp: 20,
            snow: 21,
          },
          desertAreas: 'many',
          swampAreas: 'few',
          coldNorth: true,
          cliffs: 'some',
          wilds: 'light',
          seaCreatures: true,
          resources: 'some',
          crests: 'cities',
        },
      });
      store.setGenerationGenerator('world');
      await settle();
      for (const label of [
        ...climateLabels,
        'Style',
        'Generator',
        'Width',
        'Height',
      ]) {
        expect(control(label).disabled, label).toBe(true);
      }
      expect(store.project).toBe(project);
      expect(serializeProject(project)).toBe(before);
      await finish(count);
      await choose('Generator', 'world');
      expect(select('Climate preset').disabled).toBe(false);
      expect(root().querySelector('[role="status"]')?.textContent).toMatch(
        /generated/i,
      );
      expect([store.project.width, store.project.height]).toEqual([
        target.width,
        target.height,
      ]);
    }
  }, 120000);
});
