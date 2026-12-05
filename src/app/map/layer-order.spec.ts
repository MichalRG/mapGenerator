import { MAP_LAYERS } from './layers';
import {
  compactLayerOrder,
  DEFAULT_LAYER_ORDER,
  ITEM_LAYERS,
  isLayerOrder,
  layerListOrder,
  moveLayerInOrder,
  itemDrawSteps,
  normalizeLayerOrder,
  projectLayerOrder,
  setProjectLayerOrder,
} from './layer-order';
import { createMapProject, type MapProject } from './map-project';
import { setProjectLayerHidden, setProjectLayerLocked } from './layers';
import { setProjectBorderFrame, setProjectCompassRose } from './map-decorations';
import { setProjectTheme } from './themes';

/**
 * The pure item-layer order of P1 LAYERS L3 (AC1 to AC7): the six movable layers Labels, Crests,
 * Resources, Symbols, Paths and Regions listed top first, the project setting settings.layerOrder, the swap helper, the rows of the
 * Layers list and the one shared bottom-to-top drawing sequence of the canvas and Export PNG. Values
 * of the new module are read through casts to local types, so only the missing module fails at base.
 */

type Id = string;
type Order = Id[];

const isOrder = isLayerOrder as unknown as (value: unknown) => boolean;
const getOrder = projectLayerOrder as unknown as (project: unknown) => Id[];
const setOrder = setProjectLayerOrder as unknown as (project: unknown, order: unknown) => void;
const moveIn = moveLayerInOrder as unknown as (order: unknown, layer: unknown, direction: unknown) => Id[] | null;
const rows = layerListOrder as unknown as (order: unknown) => Id[];
const steps = itemDrawSteps as unknown as (order: unknown) => Id[];

const DEFAULT: Order = ['labels', 'crests', 'resources', 'symbols', 'paths', 'regions'];

/**
 * A legacy order as it is read: Regions appended when missing, Resources directly above Symbols and
 * Crests directly above Resources (the Resources and Crests layers came after these orders).
 */
function full(order: readonly Id[]): Order {
  const next = order.includes('regions') ? [...order] : [...order, 'regions'];
  if (!next.includes('resources')) next.splice(next.indexOf('symbols'), 0, 'resources');
  if (!next.includes('crests')) next.splice(next.indexOf('resources'), 0, 'crests');
  return next;
}

/**
 * The stored form of an order: Crests is left out while it sits directly above Resources, and Resources
 * while it sits directly above Symbols.
 */
function compact(order: readonly Id[]): Order {
  const next = full(order);
  const dropCrests = next[next.indexOf('crests') + 1] === 'resources';
  const dropResources = next[next.indexOf('resources') + 1] === 'symbols';
  return next.filter((id) => !(id === 'crests' && dropCrests) && !(id === 'resources' && dropResources));
}

const LEGACY_PERMUTATIONS: Order[] = [
  ['labels', 'symbols', 'paths', 'regions'],
  ['labels', 'paths', 'symbols', 'regions'],
  ['symbols', 'labels', 'paths', 'regions'],
  ['symbols', 'paths', 'labels', 'regions'],
  ['paths', 'labels', 'symbols', 'regions'],
  ['paths', 'symbols', 'labels', 'regions'],
  ['labels', 'symbols', 'regions', 'paths'],
  ['labels', 'paths', 'regions', 'symbols'],
  ['labels', 'regions', 'symbols', 'paths'],
  ['labels', 'regions', 'paths', 'symbols'],
  ['symbols', 'labels', 'regions', 'paths'],
  ['symbols', 'paths', 'regions', 'labels'],
  ['symbols', 'regions', 'labels', 'paths'],
  ['symbols', 'regions', 'paths', 'labels'],
  ['paths', 'labels', 'regions', 'symbols'],
  ['paths', 'symbols', 'regions', 'labels'],
  ['paths', 'regions', 'labels', 'symbols'],
  ['paths', 'regions', 'symbols', 'labels'],
  ['regions', 'labels', 'symbols', 'paths'],
  ['regions', 'labels', 'paths', 'symbols'],
  ['regions', 'symbols', 'labels', 'paths'],
  ['regions', 'symbols', 'paths', 'labels'],
  ['regions', 'paths', 'labels', 'symbols'],
  ['regions', 'paths', 'symbols', 'labels'],
];

/** The 24 orders of the four earlier layers, each with Resources directly above Symbols. */
const PERMUTATIONS: Order[] = LEGACY_PERMUTATIONS.map(full);

const NON_DEFAULT: Order[] = PERMUTATIONS.slice(1);

/** An independent swap of the layer with its neighbour; null when there is no such neighbour. */
function swapped(order: Order, layer: Id, direction: 'up' | 'down'): Order | null {
  const index = order.indexOf(layer);
  const other = direction === 'up' ? index - 1 : index + 1;
  if (index < 0 || other < 0 || other >= order.length) return null;
  const next = [...order];
  next[index] = order[other];
  next[other] = order[index];
  return next;
}

/** All legal single moves of one order, as [layer, direction, result]. */
function legalMovesOf(order: Order): Array<[Id, 'up' | 'down', Order]> {
  const result: Array<[Id, 'up' | 'down', Order]> = [];
  for (const layer of order) {
    for (const direction of ['up', 'down'] as const) {
      const next = swapped(order, layer, direction);
      if (next) result.push([layer, direction, next]);
    }
  }
  return result;
}

function projectWith(raw: unknown): MapProject {
  const project = createMapProject({ width: 20, height: 8 });
  (project.settings as unknown as Record<string, unknown>)['layerOrder'] = raw;
  return project;
}

describe('the item layers and the default order', () => {
  it('lists Labels, Crests, Resources, Symbols, Paths and Regions, top first, as the default order equal to the first six canonical layers', () => {
    expect([...ITEM_LAYERS].sort()).toEqual(['crests', 'labels', 'paths', 'regions', 'resources', 'symbols']);
    expect([...DEFAULT_LAYER_ORDER]).toEqual(DEFAULT);
    expect([...DEFAULT_LAYER_ORDER]).toEqual(MAP_LAYERS.slice(0, 6));
  });

  it('freezes the default order', () => {
    expect(Object.isFrozen(DEFAULT_LAYER_ORDER)).toBe(true);
    expect(DEFAULT_LAYER_ORDER.length).toBe(6);
  });
});

describe('isLayerOrder', () => {
  it('accepts each of the 24 permutations of the four item layers and the six legacy orders', () => {
    for (const order of PERMUTATIONS) expect(isOrder(order), order.join()).toBe(true);
    for (const order of LEGACY_PERMUTATIONS) expect(isOrder(order), order.join()).toBe(true);
    for (const order of LEGACY_PERMUTATIONS.slice(0, 6)) expect(isOrder(order.slice(0, 3)), order.join()).toBe(true);
    expect(isOrder([...DEFAULT_LAYER_ORDER])).toBe(true);
  });

  it('rejects values that are not arrays', () => {
    // Anchor: a real order is accepted by the same predicate.
    expect(isOrder(['paths', 'labels', 'symbols'])).toBe(true);
    const values: unknown[] = [undefined, null, 'labels,symbols,paths', 'labels', 3, true, {}, { 0: 'labels', 1: 'symbols', 2: 'paths', length: 3 }, () => DEFAULT];
    for (const value of values) expect(isOrder(value), String(value)).toBe(false);
  });

  it('rejects arrays of the wrong length', () => {
    expect(isOrder(['paths', 'labels', 'symbols'])).toBe(true);
    expect(isOrder([])).toBe(false);
    expect(isOrder(['labels'])).toBe(false);
    expect(isOrder(['labels', 'symbols'])).toBe(false);
    expect(isOrder(['labels', 'symbols', 'paths', 'labels'])).toBe(false);
    expect(isOrder(['labels', 'symbols', 'paths', 'land', 'water'])).toBe(false);
  });

  it('rejects duplicates, Land, Water, unknown ids and non-string entries', () => {
    expect(isOrder(['paths', 'labels', 'symbols'])).toBe(true);
    const bad: unknown[][] = [
      ['labels', 'labels', 'paths'],
      ['paths', 'paths', 'paths'],
      ['labels', 'symbols', 'land'],
      ['labels', 'symbols', 'water'],
      ['land', 'water', 'labels'],
      ['labels', 'symbols', 'Paths'],
      ['labels', 'symbols', '__proto__'],
      ['labels', 'symbols', 'toString'],
      ['labels', 'symbols', 3],
      ['labels', 'symbols', null],
      ['labels', 'symbols', undefined],
      ['labels', 'symbols', ['paths']],
      new Array<unknown>(3),
    ];
    for (const value of bad) expect(isOrder(value), JSON.stringify(value)).toBe(false);
  });
});

describe('projectLayerOrder', () => {
  it('gives a fresh default for a project that never reordered', () => {
    const project = createMapProject({ width: 20, height: 8 });
    const order = getOrder(project);
    expect(order).toEqual(DEFAULT);
    order.reverse();
    expect(getOrder(project)).toEqual(DEFAULT);
    expect(getOrder(project)).not.toBe(getOrder(project));
    // Anchor: the same getter reads a stored order.
    setOrder(project, ['paths', 'labels', 'symbols']);
    expect(getOrder(project)).toEqual(full(['paths', 'labels', 'symbols', 'regions']));
  });

  it('reads each valid stored order and returns a fresh copy that cannot change the project', () => {
    for (const stored of NON_DEFAULT) {
      const project = projectWith([...stored]);
      const order = getOrder(project);
      expect(order, stored.join()).toEqual(stored);
      expect(order).not.toBe((project.settings as unknown as Record<string, unknown>)['layerOrder']);
      order.reverse();
      order.push('land');
      expect(getOrder(project), stored.join()).toEqual(stored);
    }
  });

  it('gives the default for a missing, null or non-object settings and for a null or undefined project', () => {
    expect(getOrder(null)).toEqual(DEFAULT);
    expect(getOrder(undefined)).toEqual(DEFAULT);
    expect(getOrder({})).toEqual(DEFAULT);
    expect(getOrder({ settings: null })).toEqual(DEFAULT);
    expect(getOrder({ settings: 'paths' })).toEqual(DEFAULT);
    expect(getOrder({ settings: 5 })).toEqual(DEFAULT);
    // Anchor: the same helper does read an order from a well-formed settings object.
    expect(getOrder({ settings: { layerOrder: ['paths', 'labels', 'symbols'] } })).toEqual(full(['paths', 'labels', 'symbols', 'regions']));
  });

  it('gives the default for a malformed stored order', () => {
    const malformed: unknown[] = [
      'paths,labels,symbols',
      null,
      {},
      [],
      ['paths'],
      ['paths', 'labels'],
      ['paths', 'labels', 'labels'],
      ['paths', 'labels', 'land'],
      ['paths', 'labels', 'symbols', 'land'],
      ['paths', 'labels', 3],
      { 0: 'paths', 1: 'labels', 2: 'symbols', length: 3 },
    ];
    for (const raw of malformed) expect(getOrder(projectWith(raw)), JSON.stringify(raw)).toEqual(DEFAULT);
    // Anchor: a valid order in the same position is read.
    expect(getOrder(projectWith(['paths', 'labels', 'symbols']))).toEqual(full(['paths', 'labels', 'symbols', 'regions']));
  });

  it('ignores an order that settings only inherits', () => {
    const settings = Object.create({ layerOrder: ['paths', 'labels', 'symbols'] }) as Record<string, unknown>;
    settings['name'] = 'x';
    expect(getOrder({ settings })).toEqual(DEFAULT);
    const own = Object.create({ layerOrder: ['paths', 'labels', 'symbols'] }) as Record<string, unknown>;
    own['layerOrder'] = ['symbols', 'paths', 'labels'];
    expect(getOrder({ settings: own })).toEqual(full(['symbols', 'paths', 'labels', 'regions']));
  });
});

describe('setProjectLayerOrder', () => {
  it('stores a fresh copy of a valid non-default order under settings.layerOrder', () => {
    for (const next of NON_DEFAULT) {
      const project = createMapProject({ width: 20, height: 8 });
      const input = [...next];
      setOrder(project, input);
      const stored = (project.settings as unknown as Record<string, unknown>)['layerOrder'];
      expect(stored, next.join()).toEqual(compact(next));
      expect(stored).not.toBe(input);
      input.reverse();
      expect(getOrder(project), next.join()).toEqual(next);
    }
  });

  it('deletes the key when the order equals the default', () => {
    const project = createMapProject({ width: 20, height: 8 });
    setOrder(project, ['paths', 'labels', 'symbols']);
    expect(Object.prototype.hasOwnProperty.call(project.settings, 'layerOrder')).toBe(true);
    setOrder(project, [...DEFAULT]);
    expect(Object.prototype.hasOwnProperty.call(project.settings, 'layerOrder')).toBe(false);
    expect(getOrder(project)).toEqual(DEFAULT);
    // The default on a project that never had the key leaves it absent.
    setOrder(project, [...DEFAULT]);
    expect(Object.prototype.hasOwnProperty.call(project.settings, 'layerOrder')).toBe(false);
  });

  it('leaves the project untouched for invalid input, with and without a stored order', () => {
    const invalid: unknown[] = [null, undefined, 'paths', {}, [], ['paths'], ['paths', 'labels'], ['paths', 'paths', 'labels'], ['paths', 'labels', 'land'], ['paths', 'labels', 3]];
    for (const value of invalid) {
      const fresh = createMapProject({ width: 20, height: 8 });
      setOrder(fresh, value);
      expect(Object.prototype.hasOwnProperty.call(fresh.settings, 'layerOrder'), JSON.stringify(value)).toBe(false);

      const stored = createMapProject({ width: 20, height: 8 });
      setOrder(stored, ['symbols', 'paths', 'labels']);
      setOrder(stored, value);
      expect(getOrder(stored), JSON.stringify(value)).toEqual(full(['symbols', 'paths', 'labels', 'regions']));
    }
    // Anchor: the same call stores a valid order.
    const ok = createMapProject({ width: 20, height: 8 });
    setOrder(ok, ['symbols', 'paths', 'labels']);
    expect(getOrder(ok)).toEqual(full(['symbols', 'paths', 'labels', 'regions']));
  });

  it('touches no other setting or project field', () => {
    const project = createMapProject({ width: 20, height: 8 });
    project.settings.name = 'Order';
    setProjectTheme(project, 'parchment');
    setProjectBorderFrame(project, true);
    setProjectCompassRose(project, true);
    setProjectLayerHidden(project, 'symbols', true);
    setProjectLayerLocked(project, 'water', true);
    const others = (): string => {
      const { layerOrder: _ignored, ...rest } = project.settings as unknown as Record<string, unknown>;
      return JSON.stringify({ ...project, settings: rest });
    };
    const before = others();
    setOrder(project, ['paths', 'symbols', 'labels']);
    expect((project.settings as unknown as Record<string, unknown>)['layerOrder']).toEqual(['paths', 'symbols', 'labels', 'regions']);
    expect(others()).toBe(before);
    setOrder(project, [...DEFAULT]);
    expect(others()).toBe(before);
  });
});

describe('moveLayerInOrder', () => {
  // The six former orders keep Regions last; the full permutation table covers all positions.
  it('swaps every legal move of the order Labels, Symbols, Paths', () => {
    const order = [...PERMUTATIONS[0]];
    const legal = legalMovesOf(order);
    expect(legal.length).toBe(10);
    for (const [layer, direction, expected] of legal) {
      expect(moveIn([...order], layer, direction), `${layer} ${direction}`).toEqual(expected);
    }
  });

  it('swaps every legal move of the order Labels, Paths, Symbols', () => {
    const order = [...PERMUTATIONS[1]];
    for (const [layer, direction, expected] of legalMovesOf(order)) {
      expect(moveIn([...order], layer, direction), `${layer} ${direction}`).toEqual(expected);
    }
    expect(moveIn(order, 'paths', 'up')).toEqual(full(['paths', 'labels', 'symbols', 'regions']));
  });

  it('swaps every legal move of the order Symbols, Labels, Paths', () => {
    const order = [...PERMUTATIONS[2]];
    for (const [layer, direction, expected] of legalMovesOf(order)) {
      expect(moveIn([...order], layer, direction), `${layer} ${direction}`).toEqual(expected);
    }
    expect(moveIn(order, 'labels', 'down')).toEqual(full(['symbols', 'paths', 'labels', 'regions']));
  });

  it('swaps every legal move of the order Symbols, Paths, Labels', () => {
    const order = [...PERMUTATIONS[3]];
    for (const [layer, direction, expected] of legalMovesOf(order)) {
      expect(moveIn([...order], layer, direction), `${layer} ${direction}`).toEqual(expected);
    }
    expect(moveIn(order, 'symbols', 'down')).toEqual(['crests', 'resources', 'paths', 'symbols', 'labels', 'regions']);
  });

  it('swaps every legal move of the order Paths, Labels, Symbols', () => {
    const order = [...PERMUTATIONS[4]];
    for (const [layer, direction, expected] of legalMovesOf(order)) {
      expect(moveIn([...order], layer, direction), `${layer} ${direction}`).toEqual(expected);
    }
    expect(moveIn(order, 'symbols', 'up')).toEqual(['paths', 'labels', 'crests', 'symbols', 'resources', 'regions']);
  });

  it('swaps every legal move of the order Paths, Symbols, Labels', () => {
    const order = [...PERMUTATIONS[5]];
    for (const [layer, direction, expected] of legalMovesOf(order)) {
      expect(moveIn([...order], layer, direction), `${layer} ${direction}`).toEqual(expected);
    }
    expect(moveIn(order, 'labels', 'up')).toEqual(['paths', 'crests', 'resources', 'labels', 'symbols', 'regions']);
  });

  it('returns a fresh array and never changes the input order', () => {
    const order = ['labels', 'symbols', 'paths'];
    const result = moveIn(order, 'symbols', 'up');
    expect(result).toEqual(['labels', 'crests', 'symbols', 'resources', 'paths', 'regions']);
    expect(result).not.toBe(order);
    expect(order).toEqual(['labels', 'symbols', 'paths']);
    const frozen = Object.freeze(['labels', 'symbols', 'paths']);
    expect(() => moveIn(frozen, 'paths', 'up')).not.toThrow();
    expect(moveIn(frozen, 'paths', 'up')).toEqual(['labels', 'crests', 'resources', 'paths', 'symbols', 'regions']);
  });

  it('gives null for up at the top and down at the bottom, in every order', () => {
    for (const order of PERMUTATIONS) {
      for (const [layer, direction, expected] of legalMovesOf(order)) {
        expect(moveIn([...order], layer, direction), `${order.join()} ${layer} ${direction}`).toEqual(expected);
      }
      expect(moveIn([...order], order[0], 'up'), `${order.join()} top up`).toBeNull();
      expect(moveIn([...order], order[order.length - 1], 'down'), `${order.join()} bottom down`).toBeNull();
      // Anchor: the opposite directions at the same ends are legal.
      expect(moveIn([...order], order[0], 'down'), `${order.join()} top down`).not.toBeNull();
      expect(moveIn([...order], order[order.length - 1], 'up'), `${order.join()} bottom up`).not.toBeNull();
    }
  });

  it('gives null for Land, Water, unknown layers, unknown directions and invalid orders', () => {
    const order = ['labels', 'symbols', 'paths'];
    expect(moveIn(order, 'symbols', 'up')).not.toBeNull();
    for (const layer of ['land', 'water', 'moon', '', '__proto__', 'Symbols', 3, null, undefined, {}, ['symbols']]) {
      for (const direction of ['up', 'down']) expect(moveIn(order, layer, direction), `${String(layer)} ${direction}`).toBeNull();
    }
    for (const direction of ['sideways', 'UP', 'Down', '', 0, 1, true, null, undefined, {}]) {
      expect(moveIn(order, 'symbols', direction), String(direction)).toBeNull();
    }
    for (const bad of [null, undefined, [], ['labels', 'symbols'], ['labels', 'labels', 'paths'], ['labels', 'symbols', 'land'], 'labels,symbols,paths']) {
      expect(moveIn(bad, 'symbols', 'up'), JSON.stringify(bad)).toBeNull();
    }
  });
});

describe('layerListOrder', () => {
  it('gives exactly the canonical layers for the default order', () => {
    // Anchor: another order gives another list.
    expect(rows(['paths', 'labels', 'symbols'])).toEqual([...full(['paths', 'labels', 'symbols']), 'land', 'water']);
    expect(rows([...DEFAULT])).toEqual([...MAP_LAYERS]);
    expect(rows([...DEFAULT_LAYER_ORDER])).toEqual(['labels', 'crests', 'resources', 'symbols', 'paths', 'regions', 'land', 'water']);
  });

  it('gives the item order followed by Land and then Water for every other order', () => {
    for (const order of NON_DEFAULT) {
      expect(rows([...order]), order.join()).toEqual([...order, 'land', 'water']);
    }
    expect(rows(['paths', 'symbols', 'labels'])).toEqual([...full(['paths', 'symbols', 'labels']), 'land', 'water']);
  });

  it('returns a fresh array', () => {
    expect(rows(['paths', 'labels', 'symbols'])).toEqual([...full(['paths', 'labels', 'symbols']), 'land', 'water']);
    const a = rows([...DEFAULT]);
    a.reverse();
    expect(rows([...DEFAULT])).toEqual(['labels', 'crests', 'resources', 'symbols', 'paths', 'regions', 'land', 'water']);
  });
});

describe('itemDrawSteps', () => {
  it('draws paths, symbols, compass, margin, labels for the order Labels, Symbols, Paths (the T3 default)', () => {
    expect(steps(['labels', 'symbols', 'paths'])).toEqual(['regions', 'paths', 'symbols', 'resources', 'crests', 'compass', 'margin', 'labels']);
    // Anchor: another order gives another sequence.
    expect(steps(['paths', 'symbols', 'labels'])).not.toEqual(['regions', 'paths', 'symbols', 'resources', 'crests', 'compass', 'margin', 'labels']);
  });

  it('draws symbols, paths, compass, margin, labels for the order Labels, Paths, Symbols', () => {
    expect(steps(['labels', 'paths', 'symbols'])).toEqual(['regions', 'symbols', 'resources', 'crests', 'paths', 'compass', 'margin', 'labels']);
  });

  it('draws paths, margin, labels, compass, symbols for the order Symbols, Labels, Paths', () => {
    expect(steps(['symbols', 'labels', 'paths'])).toEqual(['regions', 'paths', 'margin', 'labels', 'compass', 'symbols', 'resources', 'crests']);
  });

  it('draws margin, labels, paths, compass, symbols for the order Symbols, Paths, Labels', () => {
    expect(steps(['symbols', 'paths', 'labels'])).toEqual(['regions', 'margin', 'labels', 'paths', 'compass', 'symbols', 'resources', 'crests']);
  });

  it('draws symbols, margin, labels, compass, paths for the order Paths, Labels, Symbols', () => {
    expect(steps(['paths', 'labels', 'symbols'])).toEqual(['regions', 'symbols', 'resources', 'crests', 'margin', 'labels', 'compass', 'paths']);
  });

  it('draws margin, labels, symbols, compass, paths for the order Paths, Symbols, Labels', () => {
    expect(steps(['paths', 'symbols', 'labels'])).toEqual(['regions', 'margin', 'labels', 'symbols', 'resources', 'crests', 'compass', 'paths']);
  });

  it('gives the default sequence for an invalid order', () => {
    const defaultSteps = ['regions', 'paths', 'symbols', 'resources', 'crests', 'compass', 'margin', 'labels'];
    // Anchor: the default order itself gives that sequence, a custom order does not.
    expect(steps([...DEFAULT])).toEqual(defaultSteps);
    expect(steps(['paths', 'labels', 'symbols'])).not.toEqual(defaultSteps);
    for (const bad of [null, undefined, [], ['paths'], ['paths', 'paths', 'labels'], ['paths', 'labels', 'land'], 'paths,labels,symbols', {}]) {
      expect(steps(bad), JSON.stringify(bad)).toEqual(defaultSteps);
    }
  });

  it('returns a fresh array of the eight steps, each once, for every order', () => {
    expect(steps(['paths', 'labels', 'symbols'])).toEqual(['regions', 'symbols', 'resources', 'crests', 'margin', 'labels', 'compass', 'paths']);
    for (const order of PERMUTATIONS) {
      const result = steps([...order]);
      expect(result.length, order.join()).toBe(8);
      expect([...result].sort(), order.join()).toEqual(['compass', 'crests', 'labels', 'margin', 'paths', 'regions', 'resources', 'symbols']);
      // The compass sits under the topmost layer other than Resources and Crests, which are drawn above
      // their lower neighbours.
      const others = order.filter((layer) => layer !== 'resources' && layer !== 'crests');
      const compassLayer = others[0];
      const expectedSteps = [...others].reverse().flatMap((layer) => [
        ...(layer === compassLayer ? ['compass'] : []),
        ...(layer === 'labels' ? ['margin'] : []),
        layer,
      ]);
      const below = order[order.indexOf('resources') + 1];
      expectedSteps.splice(below === undefined ? 0 : expectedSteps.indexOf(below) + 1, 0, 'resources');
      expectedSteps.splice(expectedSteps.indexOf('resources') + 1, 0, 'crests');
      expect(result, order.join()).toEqual(expectedSteps);
      result.reverse();
      expect(steps([...order]).length).toBe(8);
      expect(steps([...order])).not.toBe(result);
    }
  });
});

describe('the Resources layer in legacy orders', () => {
  it('accepts orders without Resources only in their legacy lengths, and puts Resources directly above Symbols', () => {
    expect(isOrder(['labels', 'resources', 'symbols', 'paths'])).toBe(false);
    expect(isOrder(['resources', 'labels', 'symbols'])).toBe(false);
    expect(isOrder(['labels', 'paths', 'regions', 'symbols'])).toBe(true);
    expect(getOrder(projectWith(['labels', 'paths', 'regions', 'symbols']))).toEqual(['labels', 'paths', 'regions', 'crests', 'resources', 'symbols']);
  });

  it('stores an order without Resources while Resources sits directly above Symbols', () => {
    expect(compactLayerOrder(['paths', 'resources', 'symbols', 'labels', 'regions'])).toEqual(['paths', 'symbols', 'labels', 'regions']);
    expect(compactLayerOrder(['paths', 'symbols', 'resources', 'labels', 'regions'])).toEqual(['paths', 'symbols', 'resources', 'labels', 'regions']);
    expect(compactLayerOrder(['resources', 'labels', 'symbols', 'paths', 'regions'])).toEqual(['resources', 'labels', 'symbols', 'paths', 'regions']);
  });

  it('accepts all 720 orders of the six item layers, draws them by the rule and stores them losslessly', () => {
    const permutations = (items: readonly Id[]): Id[][] => items.length <= 1 ? [[...items]]
      : items.flatMap((item, i) => permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]));
    const all = permutations(['labels', 'crests', 'resources', 'symbols', 'paths', 'regions']);
    expect(all.length).toBe(720);
    for (const order of all) {
      expect(isOrder(order), order.join()).toBe(true);
      const floating = (layer: Id): boolean => layer === 'resources' || layer === 'crests';
      const others = order.filter((layer) => !floating(layer));
      const expected = [...others].reverse().flatMap((layer) => [
        ...(layer === others[0] ? ['compass'] : []),
        ...(layer === 'labels' ? ['margin'] : []),
        layer,
      ]);
      // Bottom up: each floating layer directly above the layer under it.
      for (let i = order.length - 1; i >= 0; i--) {
        if (!floating(order[i])) continue;
        const below = order[i + 1];
        expected.splice(below === undefined ? 0 : expected.indexOf(below) + 1, 0, order[i]);
      }
      expect(steps(order), order.join()).toEqual(expected);
      const compact = compactLayerOrder(order as unknown as Parameters<typeof compactLayerOrder>[0]);
      expect(normalizeLayerOrder(compact), order.join()).toEqual(order);
      expect(isOrder(compact), order.join()).toBe(true);
    }
  });
});

describe('the Crests layer in legacy orders', () => {
  it('puts Crests directly above Resources in an order without it, wherever Resources sits', () => {
    expect(normalizeLayerOrder(['labels', 'symbols', 'paths'])).toEqual(DEFAULT);
    expect(normalizeLayerOrder(['paths', 'resources', 'labels', 'symbols', 'regions'])).toEqual(['paths', 'crests', 'resources', 'labels', 'symbols', 'regions']);
    expect(normalizeLayerOrder(['labels', 'symbols', 'crests', 'paths', 'regions'])).toEqual(['labels', 'resources', 'symbols', 'crests', 'paths', 'regions']);
  });

  it('accepts Crests only together with Regions, and only valid item IDs', () => {
    expect(isOrder(['labels', 'crests', 'symbols', 'paths'])).toBe(false);
    expect(isOrder(['crests', 'labels', 'symbols'])).toBe(false);
    expect(isOrder(['crests', 'labels', 'symbols', 'paths', 'regions'])).toBe(true);
    expect(isOrder(['crests', 'labels', 'symbols', 'regions'])).toBe(false);
  });

  it('stores an order without Crests while Crests sits directly above Resources, so older orders stay byte-identical', () => {
    expect(compactLayerOrder(['crests', 'resources', 'paths', 'symbols', 'labels', 'regions'])).toEqual(['resources', 'paths', 'symbols', 'labels', 'regions']);
    expect(compactLayerOrder(['paths', 'crests', 'resources', 'symbols', 'labels', 'regions'])).toEqual(['paths', 'symbols', 'labels', 'regions']);
    expect(compactLayerOrder(['crests', 'labels', 'resources', 'symbols', 'paths', 'regions'])).toEqual(['crests', 'labels', 'symbols', 'paths', 'regions']);
    expect(compactLayerOrder(['labels', 'resources', 'crests', 'symbols', 'paths', 'regions'])).toEqual(['labels', 'resources', 'crests', 'symbols', 'paths', 'regions']);
    const project = createMapProject({ width: 20, height: 8 });
    setOrder(project, ['crests', 'labels', 'resources', 'symbols', 'paths', 'regions']);
    expect((project.settings as unknown as Record<string, unknown>)['layerOrder']).toEqual(['crests', 'labels', 'symbols', 'paths', 'regions']);
    expect(getOrder(project)).toEqual(['crests', 'labels', 'resources', 'symbols', 'paths', 'regions']);
  });
});
