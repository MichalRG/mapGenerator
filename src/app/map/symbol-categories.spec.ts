/// <reference types="node" />

import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import type * as TypeScript from 'typescript';
import { SYMBOL_CATALOG, type SymbolKind } from './symbols';

interface CategoryContract {
  readonly id: string;
  readonly label: string;
  readonly kinds: readonly SymbolKind[];
}

describe('S1 pure symbol category catalogue', () => {
  it('S1 catalogue classifies every built-in kind once with stable ordered IDs labels and members', () => {
    const path = resolve(process.cwd(), 'src/app/map/symbol-categories.ts');
    expect(existsSync(path), 'the public pure category catalogue exists').toBe(
      true,
    );
    // Load in a DOM-free context. A missing new module must not prevent unrelated RED tests running.
    const ts = createRequire(resolve(process.cwd(), 'package.json'))(
      'typescript',
    ) as typeof TypeScript;
    const output = ts.transpileModule(readFileSync(path, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    const exports: { SYMBOL_CATEGORIES?: readonly CategoryContract[] } = {};
    runInNewContext(output, { exports }, { timeout: 1000 });
    const categories = exports.SYMBOL_CATEGORIES;
    expect(categories).toEqual([
      {
        id: 'mountains',
        label: 'Mountains',
        kinds: ['mountain', 'mountain-range', 'mountain-trio', 'snowy-peak', 'ice-mountains', 'rock-mountains', 'hill', 'blended-peak', 'blended-range', 'foothills', 'shaded-peak', 'sketched-peak', 'sketched-range', 'sketched-ridge', 'hill-pair', 'hill-range', 'desert-hill', 'dune', 'dune-pair', 'dune-field', 'mountain-hills', 'mountain-dunes', 'iso-peak', 'iso-peak-outlined', 'iso-snowy-peak', 'iso-snowy-peak-outlined', 'iso-range', 'iso-range-outlined', 'iso-hill', 'iso-hill-outlined', 'iso-foothills', 'iso-foothills-outlined', 'iso-snowy-hill', 'iso-snowy-foothills'],
      },
      { id: 'trees', label: 'Trees', kinds: ['conifer', 'deciduous', 'conifer-group', 'deciduous-group', 'dead-tree', 'jungle-tree', 'palm-tree', 'bush', 'desert-bush', 'fruit-tree', 'fruit-trees', 'flat-conifer', 'flat-conifer-group', 'flat-deciduous', 'flat-deciduous-group', 'iso-deciduous', 'iso-deciduous-group', 'iso-conifer', 'iso-conifer-group'] },
      {
        id: 'settlements',
        label: 'Settlements',
        kinds: ['city', 'village', 'camp', 'port', 'hamlet', 'town', 'walled-town', 'castle-town', 'cathedral-city', 'market-town', 'manor', 'harbour-town', 'stone-cottages', 'round-walled-town', 'city-monochrome', 'village-monochrome', 'camp-monochrome', 'port-monochrome', 'hamlet-monochrome', 'town-monochrome', 'walled-town-monochrome', 'castle-town-monochrome', 'cathedral-city-monochrome', 'market-town-monochrome', 'manor-monochrome', 'harbour-town-monochrome', 'stone-cottages-monochrome', 'round-walled-town-monochrome', 'iso-hamlet-monochrome', 'iso-village-monochrome', 'iso-town-monochrome', 'iso-city-monochrome', 'iso-castle-monochrome', 'iso-port-monochrome', 'iso-hamlet', 'iso-village', 'iso-town', 'iso-city', 'iso-castle', 'iso-port'],
      },
      {
        id: 'markers',
        label: 'Markers',
        kinds: ['dot', 'big-dot', 'ringed-dot', 'double-ring', 'star-circle', 'square-dot', 'marker-battle', 'marker-skull', 'marker-pickaxe', 'marker-axe', 'marker-scythe', 'marker-hammer', 'marker-bow', 'marker-shield', 'marker-flag', 'marker-treasure', 'marker-x', 'marker-campfire', 'marker-quest', 'marker-unknown'],
      },
      {
        id: 'fortifications',
        label: 'Fortifications',
        kinds: ['castle', 'bastion', 'tower', 'stone-watchtower', 'castle-monochrome', 'bastion-monochrome', 'tower-monochrome', 'stone-watchtower-monochrome', 'iso-tower-monochrome', 'iso-bastion-monochrome', 'iso-tower', 'iso-bastion'],
      },
      {
        id: 'landmarks',
        label: 'Landmarks',
        kinds: ['ruins', 'temple', 'cave', 'mine', 'volcano', 'bridge', 'oasis', 'crater', 'iso-ruins', 'iso-temple', 'iso-cave', 'iso-cave-outlined', 'iso-mine', 'iso-mine-outlined', 'iso-bridge', 'iso-oasis'],
      },
      { id: 'sea', label: 'Sea', kinds: ['ship', 'sailing-ship', 'pirate-ship', 'big-fish', 'whirlpool', 'iso-ship', 'iso-sailing-ship'] },
      { id: 'weather', label: 'Weather', kinds: ['fog', 'cloud', 'storm-cloud', 'tornado', 'sea-waves', 'iso-cloud'] },
      { id: 'creatures', label: 'Creatures', kinds: ['deer', 'wolf', 'brown-bear', 'polar-bear', 'camel', 'horse', 'horse-herd', 'sheep', 'cow', 'beaver', 'flying-dragon', 'griffin', 'eagle', 'sea-serpent', 'sea-snake'] },
      { id: 'people', label: 'People', kinds: ['person-farmer-man', 'person-farmer-woman', 'person-farmer-child', 'person-warrior-man', 'person-warrior-woman', 'person-shield-warrior-man', 'person-shield-warrior-woman', 'person-archer-man', 'person-archer-woman', 'person-lord', 'person-lady', 'siege-engine'] },
      { id: 'beastfolk', label: 'Beastfolk', kinds: ['beast-farmer-man', 'beast-farmer-woman', 'beast-farmer-child', 'beast-warrior-man', 'beast-warrior-woman', 'beast-shield-warrior-man', 'beast-shield-warrior-woman', 'beast-archer-man', 'beast-archer-woman', 'beast-chief', 'beast-chieftess'] },
    ]);
    const members = categories!.flatMap((category) =>
      Array.from(category.kinds),
    );
    expect(new Set(categories!.map((category) => category.id)).size).toBe(
      categories!.length,
    );
    expect(new Set(members).size).toBe(members.length);
    // The Resources and Crests layers' kinds are in no category (their tools have their own pickers).
    expect(members.slice().sort()).toEqual(
      SYMBOL_CATALOG.map((entry) => entry.kind).filter((kind) => !kind.startsWith('resource-') && !kind.startsWith('crest-')).sort(),
    );
  });
});
