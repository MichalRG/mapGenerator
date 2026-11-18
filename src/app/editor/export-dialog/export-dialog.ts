import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  output,
  untracked,
  viewChild,
} from '@angular/core';
import {
  EXPORT_QUALITY_STEP,
  EXPORT_SCALES,
  MAX_EXPORT_QUALITY,
  MIN_EXPORT_QUALITY,
  exportSize,
  formatExportSize,
} from '../../map/export-options';
import type { ExportDialogFormat } from '../../map/export-format-choices';
import {
  EXPORT_TILE_SIZES,
  TILED_EXPORT_SCALES,
  formatTileGrid,
  singleScaleRefusal,
  tileGrid,
  type ExportLayout,
  type ExportTileSize,
  type TiledExportScale,
} from '../../map/export-tiles';
import { EditorStore } from '../editor-store';
import { MapImageExporter } from '../map-image-export';

const FOCUSABLE = 'button, input, select, textarea, [href], [tabindex]';

interface FormatChoice {
  id: ExportDialogFormat;
  label: string;
}

const FORMAT_CHOICES: readonly FormatChoice[] = [
  { id: 'png', label: 'PNG' },
  { id: 'jpeg', label: 'JPEG' },
  { id: 'svg', label: 'SVG' },
];

const LAYOUT_CHOICES: readonly { id: ExportLayout; label: string }[] = [
  { id: 'single', label: 'Single image' },
  { id: 'tiles', label: 'Tiles' },
];

/** One Scale radio: its value, whether the size rule allows it for the current map, and the refusal reason. */
interface ScaleChoice {
  scale: TiledExportScale;
  label: string;
  allowed: boolean;
  reason: string;
}

/**
 * The modal Export map dialog (P1 EXPORT X1), built like the Generate dialog. The Toolbar renders it
 * only while the store's exportDialogOpen flag is set, behind @defer, so it and the export runner load
 * lazily. Format, quality and scale live in the store and are remembered while the editor is open; the
 * run state and the last outcome live in the store too, so closing the dialog never loses an export.
 */
@Component({
  selector: 'app-export-dialog',
  templateUrl: './export-dialog.html',
  styleUrl: './export-dialog.scss',
  host: {
    '(document:keydown)': 'onKeydown($event)',
  },
})
export class ExportDialog {
  readonly store = inject(EditorStore);
  private readonly exporter = inject(MapImageExporter);
  private readonly injector = inject(Injector);

  /** Emits after Close or Escape closed the dialog in the store, so the opener can take the focus back. */
  readonly closed = output<void>();

  readonly formats = FORMAT_CHOICES;
  readonly layouts = LAYOUT_CHOICES;
  readonly tileSizes = EXPORT_TILE_SIZES;
  /** X3: SVG is one file at the map size; scale, layout, tile size and quality do not apply. */
  readonly svg = computed(() => this.store.exportFormat() === 'svg');
  readonly tiled = computed(() => !this.svg() && this.store.exportLayout() === 'tiles');
  readonly minQuality = MIN_EXPORT_QUALITY;
  readonly maxQuality = MAX_EXPORT_QUALITY;
  readonly qualityStep = EXPORT_QUALITY_STEP;

  /** The map size; the project is a signal in the store, so New and Open update it. */
  private readonly mapSize = computed(() => {
    const project = this.store.project;
    return { width: project.width, height: project.height };
  });

  readonly scales = computed<ScaleChoice[]>(() => {
    const { width, height } = this.mapSize();
    if (this.tiled()) {
      // X2: in Tiles the tiled rule decides, at the chosen tile size.
      const tileSize = this.store.exportTileSize();
      return TILED_EXPORT_SCALES.map((scale) => {
        const result = tileGrid(width, height, scale, tileSize);
        return { scale, label: `${scale}x`, allowed: result.ok, reason: result.ok ? '' : result.reason };
      });
    }
    return EXPORT_SCALES.map((scale) => {
      const result = exportSize(width, height, scale);
      return { scale, label: `${scale}x`, allowed: result.ok, reason: result.ok ? '' : result.reason };
    });
  });

  /** The size rule for the remembered scale on the current map. */
  private readonly chosenSize = computed(() => {
    const { width, height } = this.mapSize();
    if (this.svg()) return { ok: true as const };
    const scale = this.store.exportScale();
    if (this.tiled()) return tileGrid(width, height, scale, this.store.exportTileSize());
    const tiledOnly = singleScaleRefusal(scale);
    if (tiledOnly) return { ok: false as const, reason: tiledOnly };
    return exportSize(width, height, scale as Parameters<typeof exportSize>[2]);
  });

  /** The grid line of the chosen scale and tile size in Tiles, '' otherwise or when refused. */
  readonly gridText = computed(() => {
    if (!this.tiled()) return '';
    const { width, height } = this.mapSize();
    const tileSize = this.store.exportTileSize();
    const grid = tileGrid(width, height, this.store.exportScale(), tileSize);
    return grid.ok ? formatTileGrid(grid.columns, grid.rows, tileSize) : '';
  });

  /** Cancel is offered only while a tiled export runs. */
  readonly cancellable = computed(() => this.store.exporting() && this.store.exportTiled());

  readonly sizeText = computed(() => {
    const { width, height } = this.mapSize();
    const scale = this.svg() ? 1 : this.store.exportScale();
    return formatExportSize(width * scale, height * scale);
  });

  readonly refusal = computed(() => {
    const size = this.chosenSize();
    return size.ok ? '' : size.reason;
  });

  /** The option controls are disabled while an export runs. */
  readonly locked = computed(() => this.store.exporting());
  readonly canExport = computed(() => !this.store.exporting() && this.refusal() === '');

  readonly statusText = computed(() => {
    if (this.store.exporting()) return this.store.exportStatus();
    return this.refusal() || this.store.exportStatus();
  });

  private readonly section = viewChild.required<ElementRef<HTMLElement>>('section');
  private readonly qualityBox = viewChild<ElementRef<HTMLInputElement>>('qualityBox');
  private readonly qualitySlider = viewChild<ElementRef<HTMLInputElement>>('qualitySlider');
  private readonly exportButton = viewChild.required<ElementRef<HTMLButtonElement>>('exportButton');
  private readonly closeButton = viewChild.required<ElementRef<HTMLButtonElement>>('closeButton');

  constructor() {
    afterNextRender(() => this.focusInitial());

    // An export disables the focused Export button, so the focus moves to Close; when it ends while the
    // dialog is open, the focus comes back into the dialog if it was lost.
    let wasExporting = untracked(() => this.store.exporting());
    effect(() => {
      const now = this.store.exporting();
      if (now !== wasExporting) {
        const restore = now ? () => this.keepFocusWhileRunning() : () => this.restoreFocus();
        untracked(() => afterNextRender(restore, { injector: this.injector }));
      }
      wasExporting = now;
    });
  }

  onFormat(id: ExportDialogFormat): void {
    if (this.locked()) return;
    this.store.setExportFormat(id);
  }

  onScale(scale: TiledExportScale): void {
    if (this.locked()) return;
    this.store.setExportScale(scale);
  }

  onLayout(id: ExportLayout): void {
    if (this.locked()) return;
    this.store.setExportLayout(id);
  }

  onTileSize(size: ExportTileSize): void {
    if (this.locked()) return;
    this.store.setExportTileSize(size);
  }

  cancel(): void {
    if (!this.store.requestExportCancel()) return;
    // The pressed Cancel becomes disabled, so the focus moves to Close.
    afterNextRender(() => this.keepFocusWhileRunning(), { injector: this.injector });
  }

  onQuality(event: Event): void {
    this.commitQuality((event.target as HTMLInputElement).value);
  }

  export(): void {
    if (!this.canExport()) return;
    // A value typed into the number box without a change event is committed at the press.
    const box = this.qualityBox();
    if (box) this.commitQuality(box.nativeElement.value);
    void this.exporter.run(this.store);
  }

  close(): void {
    this.store.closeExportDialog();
    this.closed.emit();
  }

  onKeydown(e: KeyboardEvent): void {
    if (!this.store.exportDialogOpen()) return;
    // Leave keys alone that end an IME composition, carry Ctrl, Meta or Alt, or were already handled.
    if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      this.close();
      return;
    }
    if (e.key === 'Tab') this.trapTab(e);
  }

  private commitQuality(value: string): void {
    this.store.setExportQuality(value);
    // A rejected or unchanged value would otherwise stay in the DOM, as for Land amount.
    const text = String(this.store.exportQuality());
    const box = this.qualityBox();
    const slider = this.qualitySlider();
    if (box) box.nativeElement.value = text;
    if (slider) slider.nativeElement.value = text;
  }

  private trapTab(e: KeyboardEvent): void {
    const items = this.focusables();
    if (items.length === 0) {
      e.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const index = items.indexOf(document.activeElement as HTMLElement);
    if (index === -1) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    } else if (e.shiftKey && index === 0) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && index === items.length - 1) {
      e.preventDefault();
      first.focus();
    }
  }

  /** The enabled, keyboard-focusable elements of the dialog, in document order. */
  private focusables(): HTMLElement[] {
    return Array.from(this.section().nativeElement.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (el) => !(el as HTMLButtonElement).disabled && el.getAttribute('tabindex') !== '-1',
    );
  }

  private focusInitial(): void {
    this.focusables()[0]?.focus();
  }

  private keepFocusWhileRunning(): void {
    const active = document.activeElement as HTMLElement | null;
    if (active && this.focusables().includes(active)) return;
    this.closeButton().nativeElement.focus();
  }

  private restoreFocus(): void {
    const active = document.activeElement as HTMLElement | null;
    if (active && this.focusables().includes(active)) return;
    const button = this.exportButton().nativeElement;
    if (!button.disabled) {
      button.focus();
      return;
    }
    this.focusables()[0]?.focus();
  }
}
