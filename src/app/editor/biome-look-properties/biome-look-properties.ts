import { Component, DestroyRef, computed, inject, input } from '@angular/core';
import { type BiomeLook, type PaintableBiomeCode } from '../../map/biome-looks';
import type { MapProject } from '../../map/map-project';
import { importedTextureReferences } from '../../map/textures';
import { mapThemePalette } from '../../map/themes';
import { EditorStore } from '../editor-store';
import { TextureImages } from '../texture-images';
import { TextureImporter } from '../texture-import';
import { TEXTURE_MESSAGE_SINK } from '../texture-message';

@Component({
  selector: 'app-biome-look-properties',
  templateUrl: './biome-look-properties.html',
  styleUrl: './biome-look-properties.scss',
  providers: [TextureImporter],
})
export class BiomeLookProperties {
  readonly biome = input<PaintableBiomeCode | null>(null);
  readonly store = inject(EditorStore);
  readonly look = computed<BiomeLook>(() => {
    const biome = this.biome();
    return biome === null
      ? { mode: 'built-in' }
      : (this.store.biomeLooks()[biome] ?? { mode: 'built-in' });
  });
  readonly color = computed(() => {
    const look = this.look();
    return look.mode === 'manual'
      ? look.color
      : mapThemePalette(this.store.theme()).biomeColors[this.biome() ?? 0];
  });
  readonly builtinColor = computed(
    () => mapThemePalette(this.store.theme()).biomeColors[this.biome() ?? 0],
  );
  private readonly importer = inject(TextureImporter);
  private readonly images = inject(TextureImages);
  private readonly sink = inject(TEXTURE_MESSAGE_SINK);
  private picker: { project: MapProject; biome: PaintableBiomeCode } | null =
    null;
  private fileInput: HTMLInputElement | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      if (this.fileInput) this.fileInput.onchange = null;
      this.picker = null;
    });
  }

  select(mode: BiomeLook['mode']): void {
    const biome = this.biome();
    if (biome !== null)
      this.store.setBiomeLook(this.store.project, biome, {
        type: 'select',
        mode,
      });
  }

  commitColor(event: Event): void {
    const biome = this.biome();
    if (biome !== null)
      this.store.setBiomeLook(this.store.project, biome, {
        type: 'color',
        color: (event.target as HTMLInputElement).value,
      });
  }

  openPicker(): void {
    const biome = this.biome();
    if (biome === null) return;
    this.picker = { project: this.store.project, biome };
    if (!this.fileInput) {
      this.fileInput = document.createElement('input');
      this.fileInput.type = 'file';
      this.fileInput.accept = '.png,image/png';
      this.fileInput.onchange = (event) => void this.onFile(event);
    }
    this.fileInput.click();
  }

  async onFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0],
      target = this.picker;
    this.picker = null;
    input.value = '';
    if (!file || !target) return;
    try {
      const report = await this.importer.importBiomeFile(
        target.project,
        target.biome,
        file,
      );
      if (report.applied || report.message)
        this.sink.showTextureMessage(report.message);
    } catch {
      this.sink.showTextureMessage(
        'Could not import texture: the image could not be prepared.',
      );
    }
  }

  remove(): void {
    const biome = this.biome();
    if (
      biome === null ||
      !this.store.setBiomeLook(this.store.project, biome, {
        type: 'remove-png',
      })
    )
      return;
    this.images.retain(importedTextureReferences(this.store.project));
    this.sink.showTextureMessage(null);
  }
}
