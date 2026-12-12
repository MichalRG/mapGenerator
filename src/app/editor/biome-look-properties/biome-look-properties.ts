import {
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  linkedSignal,
} from '@angular/core';
import {
  MAX_BIOME_SHADE,
  MIN_BIOME_SHADE,
  isPaintableBiome,
  type BiomeLook,
  type BiomeLookEdit,
  type BiomeTextureVariant,
  type PaintableBiomeCode,
} from '../../map/biome-looks';
import { BiomeCode, TerrainCode } from '../../map/catalog';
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
  readonly biome = input<BiomeCode | null>(null);
  readonly variants = [1, 2, 3] as const;
  readonly paintable = computed(() => isPaintableBiome(this.biome()));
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
  readonly builtinColor = computed(() =>
    this.biome() === BiomeCode.None
      ? mapThemePalette(this.store.theme()).terrainColors[TerrainCode.Land]
      : mapThemePalette(this.store.theme()).biomeColors[this.biome() ?? 0],
  );
  readonly textureColor = computed(() => this.look().textureColor ?? this.builtinColor());
  readonly minShadePercent = Math.round(MIN_BIOME_SHADE * 100);
  readonly maxShadePercent = Math.round(MAX_BIOME_SHADE * 100);
  readonly storedShadePercent = computed(() => {
    const look = this.look();
    return look.mode === 'built-in' ? Math.round((look.shade ?? 0) * 100) : 0;
  });
  // The value shown while the Shade slider is dragged; the store changes only on release.
  private readonly dragShade = linkedSignal<
    readonly [BiomeCode | null, number],
    number | null
  >({
    source: () => [this.biome(), this.storedShadePercent()],
    computation: () => null,
  });
  readonly shadePercent = computed(
    () => this.dragShade() ?? this.storedShadePercent(),
  );
  readonly shadeText = computed(() => {
    const percent = this.shadePercent();
    return `${percent < 0 ? '\u2212' : percent > 0 ? '+' : ''}${Math.abs(percent)} %`;
  });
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

  /** The map-wide Biome textures switch; a rejected change puts the box back on the store's value. */
  toggleBiomeTextures(event: Event): void {
    const box = event.target as HTMLInputElement;
    if (!this.store.setBiomeTextures(box.checked)) box.checked = this.store.biomeTextures();
  }

  select(mode: BiomeLook['mode'], event?: Event): void {
    this.commitSelection({ type: 'select', mode }, event);
  }

  selectBuiltIn(variant: BiomeTextureVariant, event: Event): void {
    this.commitSelection({ type: 'select-built-in', variant }, event);
  }

  randomise(event: Event): void {
    const biome = this.biome();
    if (biome !== null)
      this.store.setBiomeLook(this.store.project, biome, {
        type: 'randomise',
        enabled: (event.target as HTMLInputElement).checked,
      });
    (event.target as HTMLInputElement).checked = !!this.look().randomiseTexture;
  }

  onShadeInput(event: Event): void {
    const percent = Number((event.target as HTMLInputElement).value);
    if (Number.isFinite(percent)) this.dragShade.set(percent);
  }

  /** Releasing at the stored value fires no change, so the drag ends here. */
  onShadeRelease(event: Event): void {
    if (
      Number((event.target as HTMLInputElement).value) ===
      this.storedShadePercent()
    )
      this.dragShade.set(null);
  }

  onShadeBlur(event: Event): void {
    this.cancelShadeDrag(event);
  }

  cancelShadeDrag(event: Event): void {
    this.dragShade.set(null);
    (event.target as HTMLInputElement).value = String(
      this.storedShadePercent(),
    );
  }

  commitShade(event: Event): void {
    const slider = event.target as HTMLInputElement;
    this.dragShade.set(null);
    this.setShade(Math.round(Number(slider.value)) / 100);
    slider.value = String(this.shadePercent());
  }

  resetShade(): void {
    this.dragShade.set(null);
    this.setShade(0);
  }

  private setShade(shade: number): void {
    const biome = this.biome();
    if (biome !== null && Number.isFinite(shade))
      this.store.setBiomeLook(this.store.project, biome, {
        type: 'shade',
        shade,
      });
  }

  private commitSelection(edit: BiomeLookEdit, event?: Event): void {
    const biome = this.biome();
    if (
      biome !== null &&
      this.store.setBiomeLook(this.store.project, biome, edit)
    )
      return;
    const input = event?.target as HTMLInputElement | undefined;
    const look = this.look();
    const value =
      look.mode === 'built-in' ? String(look.builtInVariant ?? 1) : look.mode;
    for (const radio of input
      ?.closest('fieldset')
      ?.querySelectorAll<HTMLInputElement>('input[type=radio]') ?? [])
      radio.checked = radio.value === value;
  }

  commitColor(event: Event): void {
    const biome = this.biome();
    if (biome !== null)
      this.store.setBiomeLook(this.store.project, biome, {
        type: 'color',
        color: (event.target as HTMLInputElement).value,
      });
  }

  commitTextureColor(event: Event): void {
    const color = (event.target as HTMLInputElement).value;
    if (event.type === 'change' || color !== this.textureColor()) this.setTextureColor(color);
  }

  setTextureColor(color: string | null): void {
    const biome = this.biome();
    if (biome !== null) this.store.setBiomeLook(this.store.project, biome, { type: 'texture-color', color });
  }

  openPicker(): void {
    const biome = this.biome();
    if (!isPaintableBiome(biome)) return;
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
