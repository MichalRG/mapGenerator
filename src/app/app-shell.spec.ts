import { TestBed } from '@angular/core/testing';
import { App } from './app';

describe('App shell with the map editor', () => {
  it('shows the heading, the editor and its initial status', async () => {
    await TestBed.configureTestingModule({ imports: [App] }).compileComponents();
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('h1')?.textContent).toContain('Fantasy Map Generator');
    const support = root.querySelector<HTMLAnchorElement>('header a[aria-label="Buy me a coffee on Ko-fi"]');
    expect(support?.href).toBe('https://ko-fi.com/michalrg');
    expect(support?.target).toBe('_blank');
    expect(support?.relList.contains('noopener')).toBe(true);
    expect(root.querySelector('app-map-editor')).toBeTruthy();
    expect(root.querySelector('app-toolbar')).toBeTruthy();
    expect(root.querySelector('app-map-canvas')).toBeTruthy();
    expect(root.querySelector('[data-testid="status"]')?.textContent?.trim()).toBe(
      'Terrain brush: Land · Size 32',
    );
  });
});
