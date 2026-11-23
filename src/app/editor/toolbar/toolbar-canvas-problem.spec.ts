import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EditorStore, type CanvasProblemReport } from '../editor-store';
import { Toolbar } from './toolbar';

/**
 * P1 DEBT D2 (AC17, AC18): a problem that the canvas reports through the store (a hidden-terrain mask
 * that could not be allocated) appears as the text of the one role=alert element in the menu bar. The
 * Toolbar is mounted alone on a plain <div> host, so nothing here asserts an app-toolbar ancestor. New
 * members come through the exported CanvasProblemReport interface.
 */

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

const MASK_MESSAGE = 'Could not show the hidden Land layer: no memory.';

describe('Toolbar alert for a canvas problem (Toolbar mounted alone)', () => {
  let fixture: ComponentFixture<Toolbar>;
  let toolbar: Toolbar;
  let store: EditorStore;
  let report: CanvasProblemReport;
  let root: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [Toolbar], providers: [EditorStore] }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    toolbar = fixture.componentInstance;
    store = TestBed.inject(EditorStore);
    report = store as unknown as CanvasProblemReport;
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  });

  const alerts = (): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>('nav.menu-bar [role="alert"]'));
  const text = (el: Element | null | undefined): string => el?.textContent?.trim() ?? '';

  it('shows a reported canvas problem as the text of the single menu-bar alert', async () => {
    report.reportCanvasProblem(MASK_MESSAGE);
    await settle(fixture);
    expect(alerts().length).toBe(1);
    expect(text(alerts()[0])).toBe(MASK_MESSAGE);
    expect(root.querySelectorAll('[role="alert"]').length).toBe(1);
  });

  it('keeps one alert when the same problem is reported again or another one follows', async () => {
    report.reportCanvasProblem(MASK_MESSAGE);
    await settle(fixture);
    report.reportCanvasProblem(MASK_MESSAGE);
    await settle(fixture);
    expect(alerts().length).toBe(1);
    expect(text(alerts()[0])).toBe(MASK_MESSAGE);
    report.reportCanvasProblem('Could not show the hidden Water layer: no memory.');
    await settle(fixture);
    expect(alerts().length).toBe(1);
    expect(text(alerts()[0])).toBe('Could not show the hidden Water layer: no memory.');
  });

  it('replaces an earlier menu-bar message with the reported problem', async () => {
    toolbar.message.set('Could not save file: disk full.');
    await settle(fixture);
    expect(text(alerts()[0])).toBe('Could not save file: disk full.');
    report.reportCanvasProblem(MASK_MESSAGE);
    await settle(fixture);
    expect(alerts().length).toBe(1);
    expect(text(alerts()[0])).toBe(MASK_MESSAGE);
  });

  it('removes the alert when a new map is started from the menu bar', async () => {
    report.reportCanvasProblem(MASK_MESSAGE);
    await settle(fixture);
    expect(alerts().length).toBe(1);
    const newButton = Array.from(root.querySelectorAll<HTMLButtonElement>('nav.menu-bar button')).find(
      (b) => text(b) === 'New',
    );
    expect(newButton).toBeDefined();
    newButton?.click();
    await settle(fixture);
    const dialog = root.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog, 'New size picker').not.toBeNull();
    const create = Array.from(dialog!.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => /^(?:Create|New)(?: (?:new )?map)?$/i.test(text(b)));
    expect(create).toBeDefined();
    create!.click();
    await settle(fixture);
    expect(alerts()).toEqual([]);
    expect(report.canvasMessage()).toBe('');
  });
});
