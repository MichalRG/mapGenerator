import { TestBed } from '@angular/core/testing';
import { MAP_GENERATOR_VERSION } from '../map/generation-provenance';
import { GENERATION_PRESETS_KEY, GenerationPresets } from './generation-presets';

const ISLES = { seed: 42, style: 'islands', landAmount: 0.5, decorate: true };

function stored(): unknown {
  return JSON.parse(localStorage.getItem(GENERATION_PRESETS_KEY) ?? 'null');
}

function service(): GenerationPresets {
  TestBed.resetTestingModule();
  return TestBed.inject(GenerationPresets);
}

describe('GenerationPresets', () => {
  beforeEach(() => localStorage.removeItem(GENERATION_PRESETS_KEY));
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.removeItem(GENERATION_PRESETS_KEY);
  });

  it('saves a trimmed name with the options and the generator version, and reloads it', () => {
    expect(service().save('  Isles  ', ISLES)).toBe('saved');
    const expected = [{ name: 'Isles', generatorVersion: MAP_GENERATOR_VERSION, options: ISLES }];
    expect(stored()).toEqual(expected);
    expect(service().presets()).toEqual(expected);
  });

  it('replaces a preset saved again under the same name, in place', () => {
    const presets = service();
    presets.save('A', ISLES);
    presets.save('B', ISLES);
    presets.save('A', { ...ISLES, seed: 9 });
    expect(presets.presets().map((p) => [p.name, p.options.seed])).toEqual([['A', 9], ['B', 42]]);
  });

  it.each([[''], ['   '], ['x'.repeat(41)], [7]])('rejects the name %j', (name) => {
    expect(service().save(name, ISLES)).toBe('invalid');
    expect(stored()).toBeNull();
  });

  it('rejects invalid options', () => {
    expect(service().save('Bad', { ...ISLES, seed: -1 })).toBe('invalid');
  });

  it('keeps at most 20 presets but still replaces an existing one when full', () => {
    const presets = service();
    for (let i = 0; i < 20; i++) expect(presets.save(`P${i}`, { ...ISLES, seed: i })).toBe('saved');
    expect(presets.isFull()).toBe(true);
    expect(presets.save('P20', ISLES)).toBe('full');
    expect(presets.save('P3', { ...ISLES, seed: 99 })).toBe('saved');
    expect(presets.presets()).toHaveLength(20);
    expect(presets.find('P3')?.options.seed).toBe(99);
  });

  it('keeps presets saved by another tab when saving or deleting', () => {
    const presets = service();
    presets.save('Mine', ISLES);
    const other = [...(stored() as object[]), { name: 'Theirs', generatorVersion: 1, options: ISLES }];
    localStorage.setItem(GENERATION_PRESETS_KEY, JSON.stringify(other));
    presets.save('Second', ISLES);
    expect(presets.presets().map((p) => p.name)).toEqual(['Mine', 'Theirs', 'Second']);
    expect((stored() as { name: string }[]).map((p) => p.name)).toEqual(['Mine', 'Theirs', 'Second']);
    localStorage.setItem(GENERATION_PRESETS_KEY,
      JSON.stringify([...(stored() as object[]), { name: 'Later', generatorVersion: 1, options: ISLES }]));
    presets.remove('Mine');
    expect((stored() as { name: string }[]).map((p) => p.name)).toEqual(['Theirs', 'Second', 'Later']);
  });

  it('deletes a preset', () => {
    const presets = service();
    presets.save('A', ISLES);
    expect(presets.remove('A')).toBe('saved');
    expect(presets.remove('A')).toBe('invalid');
    expect(stored()).toEqual([]);
  });

  it('ignores malformed JSON', () => {
    localStorage.setItem(GENERATION_PRESETS_KEY, '{not json');
    expect(service().presets()).toEqual([]);
  });

  it('skips invalid entries and loads the others', () => {
    const good = { name: 'Good', generatorVersion: 1, options: ISLES };
    localStorage.setItem(GENERATION_PRESETS_KEY, JSON.stringify([
      { name: 'Bad seed', generatorVersion: 1, options: { ...ISLES, seed: -1 } },
      { name: ' Untrimmed', generatorVersion: 1, options: ISLES },
      { name: 'No version', options: ISLES },
      { name: 'Extra', generatorVersion: 1, options: ISLES, more: true },
      5, null, good, { ...good, options: { ...ISLES, seed: 1 } },
    ]));
    expect(service().presets()).toEqual([good]);
  });

  it('keeps a preset for the session when storage cannot be written', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    const presets = service();
    expect(presets.save('Isles', ISLES)).toBe('session-only');
    expect(presets.presets().map((p) => p.name)).toEqual(['Isles']);
  });

  it('starts empty when storage cannot be read', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    expect(service().presets()).toEqual([]);
  });
});
