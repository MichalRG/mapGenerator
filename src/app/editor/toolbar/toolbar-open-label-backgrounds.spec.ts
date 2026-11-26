import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import { EditorStore } from '../editor-store';
import { Toolbar } from './toolbar';

describe('K1 Background validation through Open', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [EditorStore],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    fixture = TestBed.createComponent(Toolbar);
    fixture.detectChanges();
    await fixture.whenStable();
  });
  afterEach(() => {
    fixture.destroy();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('K1 Open rejects invalid background values and curved banners at the offending label without replacing the map', async () => {
    store.setMapTitle('Unsaved active map');
    const active = store.project;
    const before = serializeProject(active);
    const revision = store.documentRevision();
    const valid = {
      text: 'Bay',
      x: 20,
      y: 20,
      size: 20,
      font: 'serif',
      bold: false,
      italic: false,
      color: 'ink',
      halo: true,
      letterSpacing: 0,
    };
    const invalid = [
      ...[null, false, 1, {}, [], '', 'Ribbon', 'unknown', '__proto__'].map(
        (background) => ({ background }),
      ),
      ...['ribbon', 'scroll', 'plaque'].flatMap((background) =>
        [-45, 45, -0.1, 0.1].map((curve) => ({ background, curve })),
      ),
    ];
    for (const fields of invalid) {
      const incoming = JSON.parse(
        serializeProject(createMapProject({ width: 64, height: 48 })),
      );
      incoming.labels = [valid, { ...valid, ...fields }];
      const text = JSON.stringify(incoming);
      const file = new Blob([text], { type: 'application/json' });
      Object.defineProperty(file, 'text', { value: async () => text });
      await fixture.componentInstance.openFile(file);
      fixture.detectChanges();
      await fixture.whenStable();
      const alert = (fixture.nativeElement as HTMLElement).querySelector(
        '[role="alert"]',
      );
      expect(alert, 'Open explains rejection').not.toBeNull();
      expect(alert!.textContent).toContain('labels[1]');
      expect(alert!.textContent).toMatch(/background|banner/i);
      expect(store.project).toBe(active);
      expect(serializeProject(active)).toBe(before);
      expect(store.documentRevision()).toBe(revision);
    }
  });
});
