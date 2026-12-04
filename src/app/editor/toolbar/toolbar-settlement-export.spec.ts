import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { App } from '../../app';
import { createMapProject } from '../../map/map-project';
import { buildSettlementExport } from '../../map/settlement-export';
import { DesktopBridge } from '../desktop-bridge';
import { EditorStore } from '../editor-store';
import { FileDownload } from '../file-download';
import { Toolbar } from './toolbar';

/** The Export settlements menu button, through the whole App with a download double. */

const BUTTON = 'Export settlements';

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

const tick = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('Export settlements menu button', () => {
  let fixture: ComponentFixture<App>;
  let root: HTMLElement;
  let store: EditorStore;
  let download: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    download = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [{ provide: FileDownload, useValue: { download } }],
    }).compileComponents();
    fixture = TestBed.createComponent(App);
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
    store = fixture.debugElement.query(By.css('app-map-editor')).injector.get(EditorStore);
  });

  afterEach(() => vi.restoreAllMocks());

  const text = (el: Element): string => (el.textContent ?? '').trim();
  const bannerText = (): string => text(root.querySelector('app-message-banner') ?? document.createElement('i'));

  async function clickExport(): Promise<void> {
    const button = Array.from(root.querySelectorAll<HTMLButtonElement>('nav.menu-bar .menu-actions button'))
      .find((b) => text(b) === BUTTON);
    expect(button, BUTTON).toBeDefined();
    button!.click();
    await settle(fixture);
    await tick();
    await settle(fixture);
  }

  it('downloads <map name>-settlements.json with the indented, byte-identical export', async () => {
    const project = createMapProject({ width: 512, height: 512 });
    project.settings.name = 'North Reach';
    project.symbols.push({ kind: 'city', x: 100, y: 100, scale: 1, name: 'Varn' });
    store.loadProject(project);
    await settle(fixture);

    await clickExport();
    await clickExport();

    expect(download).toHaveBeenCalledTimes(2);
    const [blob, name] = download.mock.calls[0] as [Blob, string];
    expect(name).toBe('north-reach-settlements.json');
    expect(blob.type).toBe('application/json');
    const first = await blob.text();
    expect(first).toBe(JSON.stringify(buildSettlementExport(store.project), null, 2));
    expect(JSON.parse(first).settlements[0].name).toBe('Varn');
    expect(await (download.mock.calls[1][0] as Blob).text()).toBe(first);
    expect(bannerText()).not.toContain('No settlements');
  });

  it('still downloads an empty list and says so when the map has no settlements', async () => {
    store.loadProject(createMapProject({ width: 512, height: 512 }));
    await settle(fixture);
    await clickExport();
    expect(download).toHaveBeenCalledTimes(1);
    const [blob, name] = download.mock.calls[0] as [Blob, string];
    expect(name).toBe('untitled-map-settlements.json');
    expect(JSON.parse(await blob.text()).settlements).toEqual([]);
    expect(bannerText()).toContain('No settlements on this map');
  });

  it('shows the failure in the message banner when the download throws', async () => {
    download.mockImplementation(() => { throw new Error('disk full'); });
    await clickExport();
    expect(bannerText()).toContain('Could not export settlements: disk full.');
  });

  it('releases the desktop file reference of a saved export', async () => {
    const release = vi.spyOn(fixture.debugElement.injector.get(DesktopBridge), 'releaseFile').mockImplementation(() => {});
    download.mockImplementation(() => Promise.resolve({ status: 'saved', file: 'ref-1' }));
    await clickExport();
    expect(release).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledWith('ref-1');
  });

  it('leaves the message alone when the desktop dialog is cancelled', async () => {
    download.mockImplementation(() => Promise.resolve({ status: 'cancelled' }));
    store.loadProject(createMapProject({ width: 512, height: 512 }));
    await settle(fixture);
    await clickExport();
    expect(bannerText()).not.toContain('No settlements');
  });

  it('keeps an unrelated banner after a successful export with settlements', async () => {
    const project = createMapProject({ width: 512, height: 512 });
    project.symbols.push({ kind: 'town', x: 50, y: 50, scale: 1 });
    store.loadProject(project);
    await settle(fixture);
    fixture.debugElement.query(By.directive(Toolbar)).componentInstance.message.set('Earlier problem.');
    await settle(fixture);
    await clickExport();
    expect(download).toHaveBeenCalledTimes(1);
    expect(bannerText()).toContain('Earlier problem.');
  });

  it('shows the failure when the desktop delivery rejects', async () => {
    download.mockImplementation(() => Promise.reject(new Error('write denied')));
    await clickExport();
    expect(bannerText()).toContain('Could not export settlements: write denied.');
  });
});
