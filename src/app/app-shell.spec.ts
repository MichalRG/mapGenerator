import { TestBed } from '@angular/core/testing';
import { App } from './app';

describe('App shell with the map editor', () => {
  it('embeds the editor in place of the placeholder and keeps the heading', async () => {
    await TestBed.configureTestingModule({ imports: [App] }).compileComponents();
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('h1')?.textContent).toContain('Fantasy Map Generator');
    expect(root.querySelector('app-map-editor')).toBeTruthy();
    expect(root.querySelector('app-toolbar')).toBeTruthy();
    expect(root.querySelector('app-map-canvas')).toBeTruthy();
    expect(root.textContent).not.toContain('coming soon');
    expect(root.querySelector('[data-testid="status"]')?.textContent?.trim()).toBe(
      'Terrain brush: Land · Size 32',
    );
  });
});
