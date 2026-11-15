import { Component, inject } from '@angular/core';
import type { Brush } from '../../map/brush';
import { EditorStore } from '../editor-store';
import { TOOLS, brushCatalogEntry, type ToolDef } from '../tools';

interface ToolButton extends ToolDef {
  color: string | null;
}

function swatch(brush: Brush | null): string | null {
  return (brush && brushCatalogEntry(brush)?.color) ?? null;
}

function group(label: string, kind: ToolDef['group']): { label: string; tools: ToolButton[] } {
  return {
    label,
    tools: TOOLS.filter((t) => t.group === kind).map((t) => ({ ...t, color: swatch(t.brush) })),
  };
}

@Component({
  selector: 'app-toolbar',
  templateUrl: './toolbar.html',
  styleUrl: './toolbar.scss'
})
export class Toolbar {
  readonly store = inject(EditorStore);
  readonly groups = [group('View', 'view'), group('Terrain', 'terrain'), group('Biomes', 'biome')];

  onBrushSize(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.store.setBrushRadius(input.value);
    // A rejected value leaves the signal unchanged, so Angular would not rewrite the DOM itself.
    input.value = String(this.store.brushRadius());
  }
}
