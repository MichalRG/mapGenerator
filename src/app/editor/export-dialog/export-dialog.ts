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
  type ExportFormat,
  type ExportScale,
} from '../../map/export-options';
import { EditorStore } from '../editor-store';
import { MapImageExporter } from '../map-image-export';

const FOCUSABLE = 'button, input, select, textarea, [href], [tabindex]';

interface FormatChoice {
  id: ExportFormat;
  label: string;
}

const FORMAT_CHOICES: readonly FormatChoice[] = [
  { id: 'png', label: 'PNG' },
  { id: 'jpeg', label: 'JPEG' },
];

/** One Scale radio: its value, whether the size rule allows it for the current map, and the refusal reason. */
interface ScaleChoice {
  scale: ExportScale;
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
    return EXPORT_SCALES.map((scale) => {
      const result = exportSize(width, height, scale);
      return { scale, label: `${scale}x`, allowed: result.ok, reason: result.ok ? '' : result.reason };
    });
  });

  /** The size rule for the remembered scale on the current map. */
  private readonly chosenSize = computed(() => {
    const { width, height } = this.mapSize();
    return exportSize(width, height, this.store.exportScale());
  });

  readonly sizeText = computed(() => {
    const { width, height } = this.mapSize();
    const scale = this.store.exportScale();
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

  onFormat(id: ExportFormat): void {
    if (this.locked()) return;
    this.store.setExportFormat(id);
  }

  onScale(scale: ExportScale): void {
    if (this.locked()) return;
    this.store.setExportScale(scale);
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
