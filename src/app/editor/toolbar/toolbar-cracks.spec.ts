import { TestBed } from '@angular/core/testing';
import { TerrainCode } from '../../map/catalog';
import { createMapProject, type MapProject } from '../../map/map-project';
import { EditorStore } from '../editor-store';
import { Toolbar } from './toolbar';

it('Wilds Effect is accessible in Add and Erase and preserves independent effects', async () => {
  await TestBed.configureTestingModule({ imports: [Toolbar], providers: [EditorStore] }).compileComponents();
  const fixture = TestBed.createComponent(Toolbar), s = TestBed.inject(EditorStore);
  const root = fixture.nativeElement as HTMLElement;
  const settle = async () => { fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges(); };
  try {
    const p = createMapProject({ width: 32, height: 32 }); p.terrain.fill(TerrainCode.Land);
    s.loadProject(p); s.selectTool('wilds'); s.setBrushRadius(256); await settle();
    const state = s as unknown as { wildsEffect(): string; setWildsEffect(v: unknown): void };
    expect(typeof state.wildsEffect).toBe('function'); expect(state.wildsEffect()).toBe('wilds');
    const effect = [...root.querySelectorAll('fieldset,[role="radiogroup"]')]
      .find(e => (e.querySelector('legend')?.textContent?.trim() ?? e.getAttribute('aria-label') ?? root.querySelector(`[id="${e.getAttribute('aria-labelledby')}"]`)?.textContent?.trim()) === 'Effect');
    expect(effect, 'named independent Effect choice').toBeDefined();
    const crack = [...effect!.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
      .find(e => /cracks/i.test(e.labels?.[0]?.textContent ?? e.getAttribute('aria-label') ?? ''));
    expect(crack, 'Cracks choice').toBeDefined();
    const stroke = () => { s.beginStroke({ x: 16, y: 16 }); s.endStroke(); };
    stroke(); expect(s.project.wilds?.[0]).toBe(1);
    crack!.click(); await settle(); state.setWildsEffect('invalid'); expect(state.wildsEffect()).toBe('cracks'); stroke();
    const painted = s.project as MapProject & { cracks?: Uint8Array };
    expect(painted.cracks?.[0]).toBe(1); expect(painted.wilds?.[0]).toBe(1);
    root.querySelector<HTMLInputElement>('.wilds-mode-erase')!.click(); await settle();
    expect(crack!.disabled).toBe(false);
    for (const input of root.querySelectorAll<HTMLInputElement>('[class*="wilds-style-"]')) expect(input.disabled).toBe(true);
    stroke(); expect(painted.cracks?.[0] ?? 0).toBe(0); expect(painted.wilds?.[0]).toBe(1);
    s.undo(); state.setWildsEffect('wilds'); await settle(); stroke();
    expect(painted.cracks?.[0]).toBe(1); expect(painted.wilds?.[0] ?? 0).toBe(0);
    state.setWildsEffect('invalid'); expect(state.wildsEffect()).toBe('wilds');
  } finally { fixture.destroy(); TestBed.resetTestingModule(); }
});
