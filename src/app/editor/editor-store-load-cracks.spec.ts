import { TestBed } from '@angular/core/testing';
import { createMapProject } from '../map/map-project';
import { serializeProject } from '../map/project-file';
import { EditorStore } from './editor-store';
import { Toolbar } from './toolbar/toolbar';

it('Open rejects malformed crack projects atomically and preserves selection dirty state and both history directions', async () => {
  await TestBed.configureTestingModule({ imports: [Toolbar], providers: [EditorStore] }).compileComponents();
  const fixture = TestBed.createComponent(Toolbar), s = TestBed.inject(EditorStore);
  try {
    s.loadProject(createMapProject({ width: 128, height: 128 }));
    s.selectTool('place-symbol'); s.placeSymbol({ x: 32, y: 32 }); s.placeSymbol({ x: 96, y: 96 }); s.undo();
    s.selectTool('select-symbol'); s.selectSymbolAt({ x: 32, y: 32 }); s.endSymbolDrag();
    const active = s.project, before = serializeProject(active);
    const checkpoint = () => [s.documentRevision(), s.documentDirty(), s.canUndo(), s.canRedo(), s.selectedSymbolIndex()];
    const state = checkpoint(); expect(s.canUndo() && s.canRedo()).toBe(true);
    for (const cracks of ['!', btoa('x'), null]) {
      const file = JSON.stringify({ ...JSON.parse(before), cracks });
      const blob = new Blob([file], { type: 'application/json' }); Object.defineProperty(blob, 'text', { value: async () => file });
      await fixture.componentInstance.openFile(blob); fixture.detectChanges(); await fixture.whenStable();
      const alert = (fixture.nativeElement as HTMLElement).querySelector('[role="alert"]');
      expect(alert).not.toBeNull(); expect(alert!.textContent?.toLowerCase()).toContain('cracks');
      expect(s.project).toBe(active); expect(serializeProject(active)).toBe(before); expect(checkpoint()).toEqual(state);
    }
    s.redo(); expect(s.project.symbols.length).toBe(2); s.undo(); expect(serializeProject(s.project)).toBe(before);
  } finally { fixture.destroy(); TestBed.resetTestingModule(); }
});

it('Open rejects malformed Sea waves and Crater records without replacing the active document or history', async () => {
  await TestBed.configureTestingModule({ imports: [Toolbar], providers: [EditorStore] }).compileComponents();
  const fixture = TestBed.createComponent(Toolbar), s = TestBed.inject(EditorStore);
  try {
    s.loadProject(createMapProject({ width: 128, height: 128 }));
    s.selectTool('place-symbol'); s.placeSymbol({ x: 32, y: 32 }); s.placeSymbol({ x: 96, y: 96 }); s.undo();
    const active = s.project, before = serializeProject(active);
    const checkpoint = () => [s.documentRevision(), s.documentDirty(), s.canUndo(), s.canRedo(), s.selectedSymbolIndex()];
    const state = checkpoint();
    for (const kind of ['sea-waves', 'crater']) {
      for (const patch of [{ rotation: 181 }, { mirror: 1 }, { scale: 0 }, { artwork: [] }]) {
        const file = JSON.stringify({ ...JSON.parse(before), symbols: [{ kind, x: 32, y: 32, scale: 1, ...patch }] });
        const blob = new Blob([file]); Object.defineProperty(blob, 'text', { value: async () => file });
        await fixture.componentInstance.openFile(blob); fixture.detectChanges(); await fixture.whenStable();
        const alert = (fixture.nativeElement as HTMLElement).querySelector('[role="alert"]');
        expect(alert).not.toBeNull(); expect(alert!.textContent).toContain('symbols[0]');
        // Require the malformed attribute to be diagnosed, rather than rejecting a valid new kind.
        expect(alert!.textContent).toContain(Object.keys(patch)[0]);
        expect(s.project).toBe(active); expect(serializeProject(active)).toBe(before); expect(checkpoint()).toEqual(state);
      }
    }
  } finally { fixture.destroy(); TestBed.resetTestingModule(); }
});
