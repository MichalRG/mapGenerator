/// <reference types="node" />
import { createHash } from 'node:crypto';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  LANDMASS_STYLES,
  type GenerationOptions,
} from '../map/generation-options';
import { generateLandmass } from '../map/landmass';
import { createMapProject } from '../map/map-project';
import { EditorStore } from './editor-store';
import type { GenerationClientRequest } from './generation-client';
import { GenerateDialog } from './generate-dialog/generate-dialog';
import { SeedSource } from './seed-source';

const creatures = new Set([
  'deer',
  'wolf',
  'brown-bear',
  'polar-bear',
  'camel',
  'beaver',
  'flying-dragon',
  'griffin',
  'eagle',
  'sea-serpent',
]);
const hash = (value: Uint8Array | string) =>
  createHash('sha256').update(value).digest('hex');
const sharedLabels = [
  'Mountain style',
  'Width',
  'Height',
  'Sea coverage',
  'Brush shape',
  'Land amount',
  'Lakes',
  'Seed',
  'Decorations',
  'Hills and dunes',
  'Mirror decorations',
  'Symbols',
  'Cliffs',
  'Wilds',
  'Tree style',
  'Sea creatures',
  'Resources',
  'Resource placement',
  'Crests',
  'Keep existing symbols, paths, labels and regions',
  'Presets',
];
const worldLabels = [
  'Settlements',
  'Settlement style',
  'Roads',
  'Name settlements',
  'Rivers',
  'Climate preset',
  'Desert areas',
  'Swamp areas',
  'Cold north',
  'Mountains',
  'Mountain passes',
  'Coastline',
];

describe('S9 Generate regression', () => {
  let fixture: ComponentFixture<GenerateDialog> | undefined;

  afterEach(() => {
    fixture?.destroy();
    fixture = undefined;
    TestBed.resetTestingModule();
  });

  it('S9 Generate retains Classic and World controls and applies unchanged requested generation', async () => {
    await TestBed.configureTestingModule({
      imports: [GenerateDialog],
      providers: [
        EditorStore,
        { provide: SeedSource, useValue: { next: () => 42 } },
      ],
    }).compileComponents();
    const store = TestBed.inject(EditorStore);
    const size = { width: 321, height: 249 };
    const calls: GenerationClientRequest[] = [];
    store.setGenerationClient({
      generate: async (request) => {
        calls.push(request);
        return generateLandmass(request.options, request);
      },
      dispose: () => undefined,
    });
    try {
      for (const generator of ['classic', 'world'] as const) {
        store.loadProject(createMapProject(size));
        store.setGenerationGenerator(generator);
        // The Extras (on by default since the generator extras) would add cliffs, Wilds, sea
        // creatures, resources and crests; switched off, Generate must stay the unchanged requested generation.
        store.setGenerationMountainStyle('classic');
        store.setGenerationTerrainRelief(false);
        store.setGenerationCliffs('none');
        store.setGenerationWilds('none');
        store.setGenerationSeaCreatures(false);
        store.setGenerationResources('none');
        store.setGenerationCrests(false);
        store.openGenerateDialog();
        fixture = TestBed.createComponent(GenerateDialog);
        const root: HTMLElement = fixture.nativeElement;
        const settle = async () => {
          fixture!.detectChanges();
          await fixture!.whenStable();
          fixture!.detectChanges();
        };
        await settle();
        const dialog = root.querySelector('[role="dialog"]');
        expect(dialog, 'Generate dialog is mounted').not.toBeNull();
        expect(
          [...dialog!.querySelectorAll('label')].map((label) =>
            label.textContent?.trim(),
          ),
        ).toEqual([
          'Style',
          'Generator',
          ...(generator === 'world' ? worldLabels : []),
          ...sharedLabels,
        ]);
        const style = [...dialog!.querySelectorAll('label')].find(
          (label) => label.textContent?.trim() === 'Style',
        )?.control;
        expect(style).toBeInstanceOf(HTMLSelectElement);
        if (!(style instanceof HTMLSelectElement))
          throw new Error('Generate Style select is missing');
        expect(
          [...style.options].map((option) => [
            option.value,
            option.textContent,
          ]),
        ).toEqual([
          ['continents', 'Continents'],
          ['islands', 'Islands'],
          ['archipelago', 'Archipelago'],
          ['pangaea', 'Pangaea'],
        ]);
        const expectedOptions: GenerationOptions =
          generator === 'classic'
            ? {
                seed: 42,
                style: 'continents',
                landAmount: 0.4,
                decorate: true,
                mirrorDecorations: true,
              }
            : {
                seed: 42,
                style: 'continents',
                landAmount: 0.4,
                decorate: true,
                mirrorDecorations: true,
                generator: 'world',
                mountains: 'normal',
                mountainPasses: 'some',
                coastline: 'mixed',
              };
        const expected = generateLandmass(expectedOptions, size);
        const button = [...dialog!.querySelectorAll('button')].find(
          (node) => node.textContent?.trim() === 'Generate',
        );
        expect(button, 'Generate action is available').toBeDefined();
        button!.click();
        await settle();
        expect(calls.at(-1)?.options).toEqual(expectedOptions);
        expect(store.project.terrain).toEqual(expected.terrain);
        expect(store.project.biome).toEqual(expected.biome);
        expect(store.project.symbols).toEqual(expected.symbols);
        expect(store.project.paths).toEqual(expected.paths ?? []);
        expect(store.project.labels).toEqual(expected.labels ?? []);
        expect(expected.symbols.length).toBeGreaterThan(0);
        expect(store.project.symbols.some((symbol) => symbol.mirror)).toBe(true);
        expect(store.project.symbols.some((symbol) => !symbol.mirror)).toBe(true);
        const unmirrored = generateLandmass({ ...expectedOptions, mirrorDecorations: false }, size);
        expect(unmirrored.symbols).toEqual(expected.symbols.map(({ mirror, ...symbol }) => symbol));
        expect(
          store.project.symbols.some((symbol) => creatures.has(symbol.kind)),
        ).toBe(false);
        expect(dialog!.querySelector('[role="status"]')?.textContent).toContain(
          'Map generated',
        );
        fixture.destroy();
        fixture = undefined;
        store.closeGenerateDialog();
      }
    } finally {
      store.setGenerationClient(null);
    }
  });

  it('S9 seeded Classic and World retain published raster expectations and never generate Creatures', () => {
    const size = { width: 1025, height: 769 };
    const common = { seed: 42, landAmount: 0.4, decorate: true };
    const classic = generateLandmass({ ...common, style: 'continents' }, size);
    // Published pins in symbol-s8-generation.spec.ts and generation-gn2.spec.ts.
    expect(hash(classic.terrain)).toBe(
      '38ce8f9fb3b3dc667520bc65adf86e4355cec6a639d41df6c171c52e671869dc',
    );
    expect(hash(classic.biome)).toBe(
      '9da4ff7ac489a59ad2b126b39c67ba5d488160896ad2ece1e97b1d99ea9fa0a4',
    );
    expect(hash(JSON.stringify(classic.symbols))).toBe(
      'bb1b497d3e764b98734358a1e6ef1151311de9735f0bd38d9ee3f01bc746e433',
    );
    const world = generateLandmass(
      {
        ...common,
        style: 'pangaea',
        landAmount: 0.6,
        generator: 'world',
        mountains: 'normal',
        mountainPasses: 'some',
        coastline: 'normal',
        climatePreset: 'temperate',
        settlements: 'none',
      },
      size,
    );
    expect(hash(world.terrain)).toBe(
      'e5674822ddada3be9b6f814f1b925b28d2bdc00a0066f0a6691d8fe24df6eed9',
    );
    for (const generator of ['classic', 'world'] as const) {
      for (const style of LANDMASS_STYLES) {
        for (const mountainStyle of ['classic', 'blended'] as const) {
          const options: GenerationOptions =
            generator === 'classic'
              ? { ...common, style, mountainStyle }
              : {
                  ...common,
                  style,
                  mountainStyle,
                  generator: 'world',
                  mountains: 'normal',
                  mountainPasses: 'some',
                  coastline: 'normal',
                  settlements: 'some',
                  settlementStyle: 'illustrated',
                  roads: 'main',
                  nameSettlements: true,
                  rivers: 'some',
                };
          const map = generateLandmass(options, size);
          expect(generateLandmass(options, size)).toEqual(map);
          expect(map.symbols.length).toBeGreaterThan(0);
          expect(map.symbols.some((symbol) => creatures.has(symbol.kind))).toBe(
            false,
          );
        }
      }
    }
  }, 120000);
});
