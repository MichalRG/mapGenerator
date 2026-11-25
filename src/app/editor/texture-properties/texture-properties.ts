import { Component, DestroyRef, inject, output } from '@angular/core';
import { TEXTURE_AREA_CATALOG, importedTextureReferences, type TextureArea } from '../../map/textures';
import { EditorStore } from '../editor-store';
import { TextureImages } from '../texture-images';
import { TextureImporter, type TextureFile } from '../texture-import';
import { TEXTURE_MESSAGE_SINK } from '../texture-message';

/**
 * The Textures controls of the Properties panel (P1 ASSET A2): per area the state (the texture name or
 * 'No texture'), an import button that opens a hidden single-file PNG input, and a remove button that
 * is disabled without a texture. Importing and removing are not undo steps. The Toolbar renders this
 * lazily (@defer) inside the Textures disclosure, only in Parchment and Monochrome.
 */
@Component({
  selector: 'app-texture-properties',
  templateUrl: './texture-properties.html',
  styleUrl: './texture-properties.scss',
  // EditorStore is scoped to the map editor, so the importer that uses it is provided here.
  providers: [TextureImporter],
})
export class TextureProperties {
  readonly store = inject(EditorStore);
  private readonly importer = inject(TextureImporter);
  private readonly images = inject(TextureImages);
  readonly areas = TEXTURE_AREA_CATALOG.map((entry) => ({
    id: entry.id,
    group: `${entry.label} texture`,
    importLabel: `Import ${entry.label.toLowerCase()} texture…`,
    removeLabel: `Remove ${entry.label.toLowerCase()} texture`,
  }));
  /** null after an applied import or a removal, else the rejection text for the menu-bar alert. */
  readonly message = output<string | null>();
  private readonly sink = inject(TEXTURE_MESSAGE_SINK, { optional: true });
  private destroyed = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
    });
  }

  textureName(area: TextureArea): string | null {
    return this.store.textures()[area]?.name ?? null;
  }

  openPicker(input: HTMLInputElement): void {
    input.click();
  }

  async onFileChosen(area: TextureArea, event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file: TextureFile | undefined = input.files?.[0];
    // Cleared so that choosing the same file again fires another change event.
    input.value = '';
    if (!file) return;
    const report = await this.importer.importFile(area, file);
    if (report.message !== null) this.report(report.message);
    else if (report.applied) this.report(null);
  }

  remove(area: TextureArea): void {
    if (!this.store.removeTexture(area)) return;
    this.images.retain(importedTextureReferences(this.store.project));
    this.report(null);
  }

  /**
   * Through the output while the controls exist; after they are destroyed (the section was closed or
   * the theme became Coloured while an import was pending) through the host's long-lived sink, so a
   * rejection still reaches the menu-bar alert instead of being dropped on a destroyed output.
   */
  private report(message: string | null): void {
    if (!this.destroyed) {
      this.message.emit(message);
      return;
    }
    this.sink?.showTextureMessage(message);
  }
}
