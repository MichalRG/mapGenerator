/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { parseProjectFile, serializeProject } from '../../map/project-file';
import { SYMBOL_CATALOG } from '../../map/symbols';
import { symbolThumbnail } from '../../map/symbol-render';
import { EditorStore } from '../editor-store';
import { SYMBOL_TOOLS, TOOLS, WILDS_TOOLS } from '../tools';
import { Toolbar } from './toolbar';

/**
 * Toolbar-only fixture. TestBed mounts Toolbar on a plain div host, so nothing here asserts an
 * app-toolbar ancestor. The range input is only given valid in-range values, because jsdom
 * sanitizes invalid range strings to the midpoint; rejected values go through the number box.
 */

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

describe('Toolbar symbol tools, palette and scale (Toolbar mounted alone)', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let root: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [EditorStore],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    store = TestBed.inject(EditorStore);
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  });

  const all = <T extends Element = HTMLElement>(selector: string, scope: ParentNode = root): T[] =>
    Array.from(scope.querySelectorAll<T>(selector));
  const text = (el: Element | null | undefined): string => el?.textContent?.trim() ?? '';
  const toolsStrip = (): HTMLElement => {
    const found = all('aside.tools[aria-label="Tools"]');
    expect(found.length, 'one Tools strip').toBe(1);
    return found[0];
  };
  const properties = (): HTMLElement => {
    const found = all('aside.properties[aria-label="Properties"]');
    expect(found.length, 'one Properties panel').toBe(1);
    return found[0];
  };
  const symbolsGroup = (): HTMLElement => {
    const found = all('[role="group"][aria-label="Symbols"]', toolsStrip());
    expect(found.length, 'one Symbols group in the Tools strip').toBe(1);
    return found[0];
  };
  const scaleRange = (): HTMLInputElement | null => properties().querySelector<HTMLInputElement>('#symbol-scale');
  const scaleBox = (): HTMLInputElement | null =>
    properties().querySelector<HTMLInputElement>('input[aria-label="Symbol scale value"]');
  const palette = (): HTMLElement | null =>
    properties().querySelector<HTMLElement>('[role="group"][aria-label="Symbol palette"]');
  const radios = (): HTMLButtonElement[] => all<HTMLButtonElement>('[role="radio"]', palette() ?? properties());
  const vectorRadios = () => radios().filter((button) => button.querySelector('svg'));
  const categories = [
    { label: 'Mountains', kinds: ['mountain', 'mountain-range', 'mountain-trio', 'snowy-peak', 'ice-mountains', 'rock-mountains', 'hill', 'blended-peak', 'blended-range', 'foothills', 'shaded-peak', 'sketched-peak', 'sketched-range', 'sketched-ridge', 'hill-pair', 'hill-range', 'desert-hill', 'dune', 'dune-pair', 'dune-field', 'mountain-hills', 'mountain-dunes', 'iso-peak', 'iso-peak-outlined', 'iso-snowy-peak', 'iso-snowy-peak-outlined', 'iso-range', 'iso-range-outlined', 'iso-hill', 'iso-hill-outlined', 'iso-foothills', 'iso-foothills-outlined'] },
    { label: 'Trees', kinds: ['conifer', 'deciduous', 'conifer-group', 'deciduous-group', 'dead-tree', 'jungle-tree', 'palm-tree', 'bush', 'desert-bush', 'fruit-tree', 'fruit-trees', 'flat-conifer', 'flat-conifer-group', 'flat-deciduous', 'flat-deciduous-group', 'iso-deciduous', 'iso-deciduous-group', 'iso-conifer', 'iso-conifer-group'] },
    { label: 'Settlements', kinds: ['city', 'village', 'camp', 'port', 'hamlet', 'town', 'walled-town', 'castle-town', 'cathedral-city', 'market-town', 'manor', 'harbour-town', 'stone-cottages', 'round-walled-town', 'city-monochrome', 'village-monochrome', 'camp-monochrome', 'port-monochrome', 'hamlet-monochrome', 'town-monochrome', 'walled-town-monochrome', 'castle-town-monochrome', 'cathedral-city-monochrome', 'market-town-monochrome', 'manor-monochrome', 'harbour-town-monochrome', 'stone-cottages-monochrome', 'round-walled-town-monochrome', 'iso-hamlet-monochrome', 'iso-village-monochrome', 'iso-town-monochrome', 'iso-city-monochrome', 'iso-castle-monochrome', 'iso-port-monochrome', 'iso-hamlet', 'iso-village', 'iso-town', 'iso-city', 'iso-castle', 'iso-port'] },
    { label: 'Markers', kinds: ['dot', 'big-dot', 'ringed-dot', 'double-ring', 'star-circle', 'square-dot', 'marker-battle', 'marker-skull', 'marker-pickaxe', 'marker-axe', 'marker-scythe', 'marker-hammer', 'marker-bow', 'marker-shield', 'marker-flag', 'marker-treasure', 'marker-x', 'marker-campfire', 'marker-quest', 'marker-unknown'] },
    { label: 'Fortifications', kinds: ['castle', 'bastion', 'tower', 'stone-watchtower', 'castle-monochrome', 'bastion-monochrome', 'tower-monochrome', 'stone-watchtower-monochrome', 'iso-tower-monochrome', 'iso-bastion-monochrome', 'iso-tower', 'iso-bastion'] },
    { label: 'Landmarks', kinds: ['ruins', 'temple', 'cave', 'mine', 'volcano', 'bridge', 'oasis', 'crater', 'iso-ruins', 'iso-temple', 'iso-cave', 'iso-cave-outlined', 'iso-mine', 'iso-mine-outlined', 'iso-bridge', 'iso-oasis'] },
    { label: 'Sea', kinds: ['ship', 'sailing-ship', 'pirate-ship', 'big-fish', 'whirlpool', 'iso-ship', 'iso-sailing-ship'] },
    { label: 'Weather', kinds: ['fog', 'cloud', 'storm-cloud', 'tornado', 'sea-waves', 'iso-cloud'] },
    { label: 'Creatures', kinds: ['deer', 'wolf', 'brown-bear', 'polar-bear', 'camel', 'horse', 'horse-herd', 'sheep', 'cow', 'beaver', 'flying-dragon', 'griffin', 'eagle', 'sea-serpent', 'sea-snake'] },
    { label: 'People', kinds: ['person-farmer-man', 'person-farmer-woman', 'person-farmer-child', 'person-warrior-man', 'person-warrior-woman', 'person-shield-warrior-man', 'person-shield-warrior-woman', 'person-archer-man', 'person-archer-woman', 'person-lord', 'person-lady', 'siege-engine'] },
    { label: 'Beastfolk', kinds: ['beast-farmer-man', 'beast-farmer-woman', 'beast-farmer-child', 'beast-warrior-man', 'beast-warrior-woman', 'beast-shield-warrior-man', 'beast-shield-warrior-woman', 'beast-archer-man', 'beast-archer-woman', 'beast-chief', 'beast-chieftess'] },
  ];
  async function openCategory(label: string): Promise<void> {
    const group = palette();
    expect(group, 'named category-first Symbol palette').not.toBeNull();
    const button = all<HTMLButtonElement>('button', group!).find(
      (b) => (b.getAttribute('aria-label') ?? text(b)) === label,
    );
    expect(button, label).toBeDefined();
    button!.click();
    await settle(fixture);
  }
  async function back(): Promise<void> {
    const group = palette();
    expect(group, 'named category-first Symbol palette').not.toBeNull();
    const button = all<HTMLButtonElement>('button', group!).find(
      (b) => /back|categories/i.test(b.getAttribute('aria-label') ?? text(b)),
    );
    expect(button, 'Back to categories').toBeDefined();
    button!.click();
    await settle(fixture);
  }

  async function useTool(id: Parameters<EditorStore['selectTool']>[0]): Promise<void> {
    store.selectTool(id);
    await settle(fixture);
  }

  async function changeBox(value: string): Promise<void> {
    const box = scaleBox();
    if (!box) throw new Error('no Symbol scale value box');
    box.value = value;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(fixture);
  }

  async function inputRange(value: string): Promise<void> {
    const range = scaleRange();
    if (!range) throw new Error('no #symbol-scale');
    range.value = value;
    range.dispatchEvent(new Event('input', { bubbles: true }));
    await settle(fixture);
  }

  describe('Symbols group in the Tools strip', () => {
    it('has one Symbols group holding the three symbol tool buttons in order', () => {
      const buttons = all<HTMLButtonElement>('button', symbolsGroup());
      expect(buttons.map(text)).toEqual(SYMBOL_TOOLS.map((t) => t.label));
      expect(buttons.map(text)).toEqual(['Place symbol', 'Select symbol', 'Erase symbol']);
      for (const b of buttons) {
        expect(b.getAttribute('type')).toBe('button');
        expect(b.hasAttribute('aria-pressed')).toBe(true);
      }
    });

    it('puts the Symbols group after View, Terrain and Biomes inside the Tools strip', () => {
      const labels = all('[role="group"]', toolsStrip()).map((g) => g.getAttribute('aria-label'));
      expect(labels.slice(0, 4)).toEqual(['View', 'Terrain', 'Biomes', 'Symbols']);
    });

    it('marks only the active symbol tool with aria-pressed true and is-active', async () => {
      for (const tool of SYMBOL_TOOLS) {
        await useTool(tool.id);
        for (const b of all<HTMLButtonElement>('button', symbolsGroup())) {
          const active = text(b) === tool.label;
          expect(b.getAttribute('aria-pressed'), `${tool.label} / ${text(b)}`).toBe(String(active));
          expect(b.classList.contains('is-active'), `${tool.label} / ${text(b)}`).toBe(active);
        }
      }
    });

    it('shows every symbol tool as not pressed while a terrain tool is active', () => {
      for (const b of all<HTMLButtonElement>('button', symbolsGroup())) {
        expect(b.getAttribute('aria-pressed')).toBe('false');
        expect(b.classList.contains('is-active')).toBe(false);
      }
    });

    it('selects the tool when its button is clicked', async () => {
      for (const tool of SYMBOL_TOOLS) {
        const button = all<HTMLButtonElement>('button', symbolsGroup()).find((b) => text(b) === tool.label);
        button?.click();
        await settle(fixture);
        expect(store.activeToolId()).toBe(tool.id);
        expect(button?.getAttribute('aria-pressed')).toBe('true');
      }
    });

    it('starts the aria-pressed buttons with the TOOLS then SYMBOL_TOOLS labels, all in the Tools strip', () => {
      const pressed = all<HTMLButtonElement>('button[aria-pressed]', toolsStrip());
      const leading = [...TOOLS, ...WILDS_TOOLS, ...SYMBOL_TOOLS].map((t) => t.label);
      expect(pressed.map(text).slice(0, leading.length)).toEqual(leading);
      const strip = toolsStrip();
      for (const b of pressed) expect(strip.contains(b), text(b)).toBe(true);
    });
  });

  describe('Properties panel content per tool', () => {
    it('shows only Brush size while the default Land tool is active', () => {
      const panel = properties();
      expect(all('#brush-size', panel).length).toBe(1);
      expect(scaleRange()).toBeNull();
      expect(scaleBox()).toBeNull();
      expect(palette()).toBeNull();
      expect(all('button', panel).filter((b) => !b.matches('fieldset.coast button.coast-color-reset'))).toEqual([]);
    });

    it('shows only Brush size for every terrain and biome tool', async () => {
      for (const tool of TOOLS.filter((t) => t.group !== 'view')) {
        await useTool(tool.id);
        const panel = properties();
        expect(all('#brush-size', panel).length, tool.id).toBe(1);
        expect(scaleRange(), tool.id).toBeNull();
        expect(scaleBox(), tool.id).toBeNull();
        expect(palette(), tool.id).toBeNull();
        if (tool.group === 'terrain') expect(all('button', panel).filter((b) => !b.matches('fieldset.coast button.coast-color-reset, app-water-texture-properties button.water-color-reset')), tool.id).toEqual([]);
      }
    });

    it('shows neither Brush size nor symbol controls with the Pan tool', async () => {
      await useTool('pan');
      expect(all('#brush-size', properties()).length).toBe(0);
      expect(scaleRange()).toBeNull();
      expect(scaleBox()).toBeNull();
      expect(palette()).toBeNull();
    });

    it('shows neither Brush size nor symbol controls with Select symbol', async () => {
      await useTool('select-symbol');
      expect(all('#brush-size', properties()).length).toBe(0);
      expect(scaleRange()).toBeNull();
      expect(scaleBox()).toBeNull();
      expect(palette()).toBeNull();
    });

    it('shows neither Brush size nor symbol controls with Erase symbol', async () => {
      await useTool('erase-symbol');
      expect(all('#brush-size', properties()).length).toBe(0);
      expect(scaleRange()).toBeNull();
      expect(scaleBox()).toBeNull();
      expect(palette()).toBeNull();
    });

    it('shows the Symbol scale controls and the palette, and no Brush size, with Place symbol', async () => {
      await useTool('place-symbol');
      const panel = properties();
      expect(all('#brush-size', panel).length).toBe(0);
      expect(scaleRange()).not.toBeNull();
      expect(scaleBox()).not.toBeNull();
      expect(palette()).not.toBeNull();
    });

    it('removes the Place symbol controls again when another tool is selected', async () => {
      await useTool('place-symbol');
      await useTool('land');
      expect(scaleRange()).toBeNull();
      expect(scaleBox()).toBeNull();
      expect(palette()).toBeNull();
      expect(all('#brush-size', properties()).length).toBe(1);
    });

    it('labels the range input Symbol scale and gives both inputs the same bounds', async () => {
      await useTool('place-symbol');
      const range = scaleRange()!;
      const box = scaleBox()!;
      const label = all<HTMLLabelElement>('label', properties()).filter((l) => l.getAttribute('for') === 'symbol-scale');
      expect(label.length).toBe(1);
      expect(text(label[0])).toBe('Symbol scale');
      expect(range.getAttribute('type')).toBe('range');
      expect(box.getAttribute('type')).toBe('number');
      for (const input of [range, box]) {
        expect(input.getAttribute('min')).toBe('0.25');
        expect(input.getAttribute('max')).toBe('4');
        expect(input.getAttribute('step')).toBe('0.05');
      }
    });

    it('shows the current scale in both inputs', async () => {
      await useTool('place-symbol');
      expect(scaleRange()!.value).toBe('1');
      expect(scaleBox()!.value).toBe('1');
      store.setSymbolScale(2.5);
      await settle(fixture);
      expect(scaleRange()!.value).toBe('2.5');
      expect(scaleBox()!.value).toBe('2.5');
    });
  });

  describe('Symbol palette', () => {
    beforeEach(async () => {
      await useTool('place-symbol');
    });

    it('S1 replaces the flat palette with ordered category buttons and named variant radiogroups', async () => {
      const group = palette();
      expect(group).not.toBeNull();
      expect(all<HTMLButtonElement>('button', group!).map((b) => b.getAttribute('aria-label') ?? text(b)))
        .toEqual(categories.map((category) => category.label));
      expect(radios()).toEqual([]);
      for (const category of categories) {
        await openCategory(category.label);
        const radioGroup = all('[role="radiogroup"]', palette()!);
        expect(radioGroup.length).toBe(1);
        expect(radioGroup[0].getAttribute('aria-label') || radioGroup[0].getAttribute('aria-labelledby')).toBeTruthy();
        const entries = category.kinds.map((kind) => SYMBOL_CATALOG.find((entry) => entry.kind === kind)!);
        expect(entries.every((entry) => entry !== undefined), 'every palette variant is registered').toBe(true);
        expect(vectorRadios().map((b) => b.getAttribute('aria-label'))).toEqual(entries.map((entry) => entry.label));
        radios().forEach((b) => {
          expect(b.tagName).toBe('BUTTON');
          expect(b.getAttribute('type')).toBe('button');
          expect(b.getAttribute('role')).toBe('radio');
        });
        await back();
      }
    });

    it('checks only the active kind and carries no aria-pressed', async () => {
      await openCategory('Mountains');
      const items = radios();
      items.forEach((b, i) => {
        expect(b.getAttribute('aria-checked'), SYMBOL_CATALOG[i].kind).toBe(String(i === 0));
        expect(b.hasAttribute('aria-pressed')).toBe(false);
      });
    });

    it('checks the button of a kind chosen through the store', async () => {
      store.selectSymbolKind('port');
      await settle(fixture);
      await openCategory('Settlements');
      const entries = categories[2].kinds;
      radios().forEach((b, i) => {
        expect(b.getAttribute('aria-checked'), entries[i]).toBe(String(entries[i] === 'port'));
      });
    });

    it('holds an aria-hidden 64-unit SVG in every vector symbol button', async () => {
      for (const category of categories) {
        await openCategory(category.label);
        expect(vectorRadios().length).toBe(category.kinds.length);
        for (const b of vectorRadios()) {
          const svgs = all<SVGSVGElement>('svg', b);
          expect(svgs.length, b.getAttribute('aria-label') ?? '').toBe(1);
          expect(svgs[0].getAttribute('viewBox')).toBe('0 0 64 64');
          expect(svgs[0].getAttribute('aria-hidden')).toBe('true');
        }
        await back();
      }
    });

    it('renders the thumbnail paths of symbolThumbnail for every entry', async () => {
      for (const category of categories) {
        await openCategory(category.label);
        const entries = category.kinds.map((kind) => SYMBOL_CATALOG.find((entry) => entry.kind === kind)!);
        expect(vectorRadios().length).toBe(entries.length);
        vectorRadios().forEach((b, i) => {
          const expected = symbolThumbnail(entries[i]);
          const paths = all<SVGPathElement>('svg path', b);
          expect(paths.length, entries[i].kind).toBe(expected.length);
          paths.forEach((p, j) => {
            expect(p.getAttribute('d'), `${entries[i].kind} #${j} d`).toBe(expected[j].d);
            const fill = p.getAttribute('fill');
            const id = /^url\(#([^)]+)\)$/.exec(fill ?? '')?.[1];
            if (id) {
              const definition = all<SVGElement>('svg linearGradient, svg radialGradient', b).find((gradient) => gradient.id === id)!;
              expect(definition, 'thumbnail gradient resolves inside its preview').toBeDefined();
              const stops = all<SVGStopElement>('stop', definition);
              const paints = stops.map((stop) => {
                const colour = stop.getAttribute('stop-color')!;
                const rgba = /^rgba?\(([^)]+)\)$/.exec(colour)?.[1].split(',').map(Number);
                return {
                  colour: rgba ? '#' + rgba.slice(0, 3).map((channel) => channel.toString(16).padStart(2, '0')).join('') : colour,
                  alpha: (rgba?.[3] ?? 1) * Number(stop.getAttribute('stop-opacity') ?? 1),
                };
              });
              if (definition.localName === 'radialGradient') {
                expect(entries[i].kind, 'only Fog adds radial preview paint').toBe('fog');
                expect(paints.length).toBeGreaterThan(1);
                expect(paints.every((paint) => paint.colour === expected[j].fill)).toBe(true);
                expect(paints[0].alpha).toBeGreaterThan(0);
                expect(paints.at(-1)!.alpha).toBe(0);
                expect(['cx', 'cy', 'r'].map((key) => Number(definition.getAttribute(key)))).toEqual([0.5, 0.5, 0.5]);
                const feather = (expected[j] as typeof expected[number] & {
                  feather?: { x: number; y: number; width: number; height: number };
                }).feather;
                expect(feather).toBeDefined();
                const transform = p.getAttribute('transform');
                expect(transform, 'unit-box mist is placed in its design-space bank').toBeTruthy();
                const values = transform!.match(/[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi)!.map(Number);
                const wanted = /matrix/.test(transform!)
                  ? [feather!.width, 0, 0, feather!.height, feather!.x, feather!.y]
                  : [feather!.x, feather!.y, feather!.width, feather!.height];
                expect(values).toEqual(wanted);
              } else {
                expect(paints.map((paint) => paint.colour)).toEqual([expected[j].fill, expected[j].fill]);
                expect(stops.map((stop) => parseFloat(stop.getAttribute('offset')!) /
                  (stop.getAttribute('offset')!.endsWith('%') ? 100 : 1))).toEqual([0, 1]);
                expect(paints.map((paint) => paint.alpha)).toEqual([1, 0]);
                const fade = (expected[j] as typeof expected[number] & { fade?: { from: number; to: number } }).fade;
                expect(fade).toBeDefined();
                expect(['y1', 'y2'].map((key) => Number(definition.getAttribute(key))))
                  .toEqual([fade!.from, fade!.to]);
                expect(Number(definition.getAttribute('x1'))).toBe(Number(definition.getAttribute('x2')));
              }
            } else expect(fill, `${entries[i].kind} #${j} fill`).toBe(expected[j].fill);
            expect(p.getAttribute('stroke'), `${entries[i].kind} #${j} stroke`).toBe(expected[j].stroke);
            expect(p.getAttribute('stroke-width'), `${entries[i].kind} #${j} stroke-width`).toBe(
              String(expected[j].width),
            );
          });
        });
        await back();
      }
    });

    it('selects the kind when a palette button is clicked and shows its label in the status text', async () => {
      await openCategory('Fortifications');
      const target = categories.find((category) => category.label === 'Fortifications')!.kinds.indexOf('castle');
      radios()[target].click();
      await settle(fixture);
      expect(store.activeSymbolKind()).toBe('castle');
      expect(store.statusText()).toBe('Place symbol: Castle · Scale 1');
      radios().forEach((b, i) => {
        expect(b.getAttribute('aria-checked')).toBe(String(i === target));
      });
    });

    it('selects every catalog kind in turn by clicking', async () => {
      for (const category of categories) {
        await openCategory(category.label);
        const entries = category.kinds.map((kind) => SYMBOL_CATALOG.find((entry) => entry.kind === kind)!);
        expect(vectorRadios().length).toBe(entries.length);
        for (let i = 0; i < entries.length; i++) {
          vectorRadios()[i].click();
          await settle(fixture);
          expect(store.activeSymbolKind()).toBe(entries[i].kind);
          expect(vectorRadios()[i].getAttribute('aria-checked')).toBe('true');
          expect(store.statusText()).toBe(`Place symbol: ${entries[i].label} · Scale 1`);
        }
        await back();
      }
    });

    it('shows all three illustrated creatures on a blank map and embeds placed artwork for Save and Open', async () => {
      const load = vi.fn(async (url: URL) => {
        const bytes = Uint8Array.from(readFileSync(`public${url.pathname}`));
        return new Response(bytes.buffer);
      });
      vi.stubGlobal('fetch', load);
      try {
        await openCategory('Creatures');
        const creatures = radios().slice(0, 3);
        expect(creatures.map((button) => button.getAttribute('aria-label'))).toEqual([
          'Kraken', 'Leviathan', 'Dragon',
        ]);
        for (const [index, control] of creatures.entries()) {
          expect(control.querySelector('img')?.getAttribute('src')).toMatch(/^atlas\/.+\.png$/);
          control.click();
          await vi.waitFor(() => expect(store.icons()).toHaveLength(index + 1));
          await settle(fixture);
          expect(control.getAttribute('aria-checked')).toBe('true');
          store.placeSymbol({ x: 80 + index * 64, y: 80 });
          expect(store.project.symbols[index].asset).toBe(store.activeIconId());
        }
        creatures[0].click();
        await settle(fixture);
        expect(store.icons()).toHaveLength(3);
        expect(load).toHaveBeenCalledTimes(3);
        const saved = parseProjectFile(serializeProject(store.project));
        expect(saved.ok && saved.project.assets?.map(({ name }) => name)).toEqual([
          'Kraken', 'Leviathan', 'Perched Dragon',
        ]);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('swaps all dragon thumbnails and embeds the chosen artwork on the next stamp', async () => {
      vi.stubGlobal('fetch', vi.fn(async (url: URL) => {
        const bytes = Uint8Array.from(readFileSync(`public${url.pathname}`));
        return new Response(bytes.buffer);
      }));
      try {
        await openCategory('Creatures');
        const dragon = radios().find((button) => button.getAttribute('aria-label') === 'Dragon')!;
        dragon.click();
        await settle(fixture);
        const poses = all<HTMLButtonElement>('[aria-label="Dragon pose"] [role="radio"]');
        const previews = () => poses.map((pose) => pose.querySelector('img')?.getAttribute('src'));
        const colours = all<HTMLButtonElement>('[aria-label="Dragon colour"] [role="radio"]');
        expect(previews()).toEqual([
          'atlas/perched-dragon.png', 'atlas/flying-dragon.png', 'atlas/fire-dragon.png',
        ]);
        colours[1].click();
        await settle(fixture);
        expect(previews()).toEqual([
          'atlas/perched-dragon-forest-green.png', 'atlas/flying-dragon-forest-green.png', 'atlas/fire-dragon-forest-green.png',
        ]);
        expect(poses[2].textContent).toContain('Acid breath');
        poses[2].click();
        colours[2].click();
        await vi.waitFor(() => expect(store.icons().find((icon) => icon.id === store.activeIconId())?.name)
          .toBe('Frost-breathing Dragon (Ice Blue)'));
        await settle(fixture);
        expect(previews()).toEqual([
          'atlas/perched-dragon-ice-blue.png', 'atlas/flying-dragon-ice-blue.png', 'atlas/fire-dragon-ice-blue.png',
        ]);
        expect(poses[2].getAttribute('aria-checked')).toBe('true');
        expect(colours[2].getAttribute('aria-checked')).toBe('true');
        expect(dragon.querySelector('img')?.getAttribute('src')).toBe('atlas/fire-dragon-ice-blue.png');
        store.placeSymbol({ x: 80, y: 80 });
        const saved = parseProjectFile(serializeProject(store.project));
        const asset = saved.ok && saved.project.assets?.find(({ id }) => id === saved.project.symbols[0].asset);
        expect(asset && asset.name).toBe('Frost-breathing Dragon (Ice Blue)');
        expect(asset && asset.data === `data:image/png;base64,${readFileSync('public/atlas/fire-dragon-ice-blue.png').toString('base64')}`).toBe(true);
        store.setTheme('monochrome');
        await settle(fixture);
        expect(dragon.querySelector('img')?.getAttribute('src')).toBe('atlas/fire-dragon-ice-blue-monochrome.png');
        expect(previews()).toEqual([
          'atlas/perched-dragon-ice-blue.png', 'atlas/flying-dragon-ice-blue.png', 'atlas/fire-dragon-ice-blue.png',
        ]);
        expect(root.querySelector('.dragon-ink-note')?.textContent).toContain('Monochrome artwork');
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('changes nothing in the history or the symbols when a button is clicked', async () => {
      await openCategory('Trees');
      radios()[1].click();
      await settle(fixture);
      expect(store.canUndo()).toBe(false);
      expect(store.project.symbols).toEqual([]);
    });
  });

  describe('Symbol scale inputs', () => {
    beforeEach(async () => {
      await useTool('place-symbol');
    });

    it('applies an input event on the range with a valid value and updates both inputs', async () => {
      await inputRange('3');
      expect(store.symbolScale()).toBe(3);
      expect(scaleRange()!.value).toBe('3');
      expect(scaleBox()!.value).toBe('3');
      await inputRange('0.5');
      expect(store.symbolScale()).toBe(0.5);
      expect(scaleBox()!.value).toBe('0.5');
    });

    it('applies a change event on the number box and updates both inputs', async () => {
      await changeBox('2.5');
      expect(store.symbolScale()).toBe(2.5);
      expect(scaleBox()!.value).toBe('2.5');
      expect(scaleRange()!.value).toBe('2.5');
    });

    it('shows the snapped value for an off-step value in the number box', async () => {
      await changeBox('1.37');
      expect(store.symbolScale()).toBe(1.35);
      expect(scaleBox()!.value).toBe('1.35');
      expect(scaleRange()!.value).toBe('1.35');
    });

    it('shows the clamped value for out-of-range values in the number box', async () => {
      await changeBox('9');
      expect(store.symbolScale()).toBe(4);
      expect(scaleBox()!.value).toBe('4');
      expect(scaleRange()!.value).toBe('4');
      await changeBox('0.1');
      expect(store.symbolScale()).toBe(0.25);
      expect(scaleBox()!.value).toBe('0.25');
      expect(scaleRange()!.value).toBe('0.25');
    });

    it('keeps the previous scale and rewrites the number box for an empty value', async () => {
      await changeBox('2');
      await changeBox('');
      expect(store.symbolScale()).toBe(2);
      expect(scaleBox()!.value).toBe('2');
      expect(scaleRange()!.value).toBe('2');
    });

    it('keeps the previous scale and rewrites the number box for text that jsdom sanitizes away', async () => {
      await changeBox('2');
      await changeBox('abc');
      expect(store.symbolScale()).toBe(2);
      expect(scaleBox()!.value).toBe('2');
      expect(scaleRange()!.value).toBe('2');
    });

    it('shows the new scale in the status text', async () => {
      await changeBox('1.5');
      expect(store.statusText()).toBe('Place symbol: Mountain · Scale 1.5');
    });

    it('creates no history entry and places nothing when the scale changes', async () => {
      await changeBox('2');
      await inputRange('3');
      expect(store.canUndo()).toBe(false);
      expect(store.project.symbols).toEqual([]);
    });

    it('keeps the chosen scale and kind when Place symbol is selected again later', async () => {
      await changeBox('2.5');
      await openCategory('Trees');
      radios()[0].click();
      await settle(fixture);
      await useTool('pan');
      await useTool('place-symbol');
      expect(scaleBox()!.value).toBe('2.5');
      expect(scaleRange()!.value).toBe('2.5');
      expect(radios()).toEqual([]);
      await openCategory('Trees');
      expect(radios()[0].getAttribute('aria-checked')).toBe('true');
    });
  });
});
