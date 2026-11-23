import { Component, ElementRef, computed, effect, input, signal, viewChild } from '@angular/core';
import { parseMapSize, type MapSize, type MapSizeResult } from '../../map/map-size';

@Component({
  selector: 'app-map-size-picker',
  templateUrl: './map-size-picker.html',
  styleUrl: './map-size-picker.scss',
})
export class MapSizePicker {
  readonly initialSize = input.required<MapSize>();
  readonly disabled = input(false);
  readonly presets: readonly MapSize[] = [
    { width: 1024, height: 1024 }, { width: 2048, height: 2048 },
    { width: 4096, height: 4096 }, { width: 4096, height: 2048 },
  ];
  readonly width = signal('');
  readonly height = signal('');
  readonly errors = signal<{ width?: string; height?: string }>({});
  readonly draftSize = computed(() => parseMapSize(this.width(), this.height()));
  private readonly widthInput = viewChild.required<ElementRef<HTMLInputElement>>('widthInput');
  private readonly heightInput = viewChild.required<ElementRef<HTMLInputElement>>('heightInput');

  constructor() {
    effect(() => this.selectSize(this.initialSize()));
  }

  selectSize(size: MapSize): void {
    this.width.set(String(size.width));
    this.height.set(String(size.height));
    this.errors.set({});
  }

  readSize(): MapSizeResult {
    const width = this.widthInput().nativeElement.value;
    const height = this.heightInput().nativeElement.value;
    this.width.set(width);
    this.height.set(height);
    const result = parseMapSize(width, height);
    this.errors.set(result.ok ? {} : result.errors);
    return result;
  }

  onInput(field: 'width' | 'height', event: Event): void {
    this[field].set((event.target as HTMLInputElement).value);
    this.errors.set({});
  }
}
