import { Component, ElementRef, afterNextRender, computed, inject, output, signal, viewChild, OnDestroy } from '@angular/core';
import { detailName, fitDetailArea, validateDetailOptions, visibleDetailArea } from '../../map/detail-options';
import type { DetailArea } from '../../map/detail-provenance';
import type { MapProject } from '../../map/map-project';
import { MAX_PROJECT_FILE_BYTES, projectFileName } from '../../map/project-file';
import { EditorStore } from '../editor-store';
import { FileDownload } from '../file-download';
import { DesktopBridge, type DesktopFileRef } from '../desktop-bridge';
import { SeedSource } from '../seed-source';
import { IconImages } from '../icon-images';
import { TextureImages } from '../texture-images';
import { projectAssets } from '../../map/assets';
import { projectTextures } from '../../map/textures';
import { projectTheme } from '../../map/themes';
import { messageReason } from '../error-text';
import { prepareDetailRender } from '../detail-render-data';
import { DETAIL_BUILD_CLIENT } from './detail-build-client';
import { createDetailBuildClient } from './detail-build-worker-factory';

@Component({
  selector: 'app-detail-map-dialog',
  templateUrl: './detail-map-dialog.html',
  styleUrl: './detail-map-dialog.scss',
  host: { '(document:keydown)': 'onKeydown($event)' },
})
export class DetailMapDialog implements OnDestroy {
  readonly closed = output<void>();
  readonly installed = output<void>();
  readonly desktopInstalled = output<DesktopFileRef>();
  readonly saveFirst = output<void>();
  readonly store = inject(EditorStore);
  readonly fields = ['x', 'y', 'width', 'height'] as const;
  readonly area = signal<Record<keyof DetailArea, string>>({ x: '', y: '', width: '', height: '' });
  readonly scale = signal('2');
  readonly name = signal(detailName(this.store.project.settings.name));
  readonly roughness = signal(true);
  readonly openNow = signal(true);
  readonly busy = signal(false);
  readonly message = signal('');
  readonly size = computed(() => `${Number(this.area().width) * Number(this.scale())} × ${Number(this.area().height) * Number(this.scale())}`);
  private readonly downloader = inject(FileDownload);
  private readonly desktop = inject(DesktopBridge);
  private readonly seedSource = inject(SeedSource);
  private readonly images = inject(IconImages);
  private readonly textureImages = inject(TextureImages);
  private readonly client = inject(DETAIL_BUILD_CLIENT, { optional: true }) ?? createDetailBuildClient();
  private readonly section = viewChild.required<ElementRef<HTMLElement>>('section');
  private destroyed = false;

  constructor() {
    const area = visibleDetailArea(this.store.view(), this.store.detailViewport(), this.store.project);
    if (area) this.setArea(area);
    else this.message.set('area must be entered because the visible canvas is outside the world');
    afterNextRender(() => this.focusables()[0]?.focus());
  }

  field(event: Event, field: keyof DetailArea): void {
    this.area.update((value) => ({ ...value, [field]: (event.target as HTMLInputElement).value }));
  }

  fit(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    if (value === '') return;
    const region = this.store.project.regions[Number(value)];
    if (!region) return;
    const area = fitDetailArea(region, this.store.project);
    if (area) { this.setArea(area); this.message.set(''); }
    else this.message.set('area must be inside the world');
  }

  async create(): Promise<void> {
    if (this.busy()) return;
    const raw = this.area();
    const result = validateDetailOptions({ area: Object.fromEntries(this.fields.map((key) =>
      [key, raw[key].trim() === '' ? NaN : Number(raw[key])])), scale: Number(this.scale()), name: this.name(),
      addCoastlineDetail: this.roughness(), ...(this.roughness() ? { seed: this.seedSource.next() } : {}) }, this.store.project);
    if (!result.ok) { this.message.set(result.reason); return; }
    const source = this.store.project, openNow = this.openNow();
    const revision = this.store.documentRevision();
    let savedFile: DesktopFileRef | undefined;
    let preparedProject: MapProject | undefined;
    this.busy.set(true);
    this.message.set('Creating detail map…');
    try {
      const detail = await this.client.build({ source, options: result.options, openNow });
      preparedProject = detail.project;
      if (this.destroyed || this.store.project !== source) {
        if (!this.destroyed) this.message.set('Detail not created: the world was replaced.');
        return;
      }
      if (detail.blob.size > MAX_PROJECT_FILE_BYTES) throw new Error('the file is larger than 16 MiB');
      if (openNow && !detail.project) throw new Error('the detail worker returned no project');
      if (openNow) {
        for (const asset of projectAssets(detail.project!)) await this.images.load(asset);
        const textures = projectTextures(detail.project!);
        for (const texture of [textures.land, textures.sea]) if (texture) await this.textureImages.load(texture, projectTheme(detail.project!));
      }
      if (this.destroyed || this.store.project !== source) return;
      const delivery = this.downloader.download(detail.blob, projectFileName(result.options.name, 'json'));
      if (delivery) {
        const written = await delivery;
        if (written.status === 'cancelled') {
          this.message.set('Detail creation cancelled.');
          return;
        }
        savedFile = written.file;
        if (this.destroyed || this.store.project !== source || this.store.documentRevision() !== revision) {
          if (!this.destroyed) this.message.set('Detail not opened: the world changed.');
          return;
        }
      }
      if (openNow) {
        if (detail.render) prepareDetailRender(detail.project!, detail.render);
        this.installed.emit();
        this.store.loadProject(detail.project!);
        if (savedFile) {
          this.desktopInstalled.emit(savedFile);
          savedFile = undefined;
        }
      }
      this.store.closeDetailDialog();
      this.closed.emit();
    } catch (error) {
      if (!this.destroyed) this.message.set(`Could not create detail map: ${messageReason(error)}`);
    } finally {
      if (savedFile) this.desktop.releaseFile(savedFile);
      if (preparedProject && this.store.project !== preparedProject) {
        for (const asset of projectAssets(preparedProject)) this.images.evict(asset.data, projectAssets(this.store.project));
        const textures = projectTextures(preparedProject);
        for (const texture of [textures.land, textures.sea]) if (texture) this.textureImages.evict(texture.data, projectTextures(this.store.project));
      }
      if (!this.destroyed) this.busy.set(false);
    }
  }

  close(): void {
    if (this.busy()) return;
    this.store.closeDetailDialog();
    this.closed.emit();
  }

  onKeydown(event: KeyboardEvent): void {
    if (!this.store.detailDialogOpen() || event.isComposing || event.defaultPrevented) return;
    if (event.key === 'Escape') { event.preventDefault(); this.close(); return; }
    if (event.key !== 'Tab') return;
    const items = this.focusables(), index = items.indexOf(document.activeElement as HTMLElement);
    if (index === -1 || (event.shiftKey && index === 0) || (!event.shiftKey && index === items.length - 1)) {
      event.preventDefault();
      (event.shiftKey ? items.at(-1) : items[0])?.focus();
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.client.dispose();
  }

  private setArea(area: DetailArea): void {
    this.area.set({ x: String(area.x), y: String(area.y), width: String(area.width), height: String(area.height) });
  }

  private focusables(): HTMLElement[] {
    return Array.from(this.section().nativeElement.querySelectorAll<HTMLElement>('input, select, button'))
      .filter((element) => !element.hasAttribute('disabled') && element.tabIndex >= 0);
  }
}
