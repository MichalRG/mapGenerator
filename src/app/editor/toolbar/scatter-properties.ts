import { Component, inject } from '@angular/core';
import { EditorStore } from '../editor-store';

@Component({
  selector: 'app-scatter-properties',
  template: `
    <div>
      <label for="scatter-radius">Scatter radius</label>
      <input
        id="scatter-radius"
        type="number"
        min="4"
        max="256"
        step="1"
        [value]="store.scatterRadius()"
        (change)="onRadius($event)"
      />
    </div>
    <div>
      <label for="scatter-density">Density</label>
      <input
        id="scatter-density"
        type="number"
        min="1"
        max="16"
        step="1"
        [value]="store.scatterDensity()"
        (change)="onDensity($event)"
      />
      <span>symbols per 4,096 square map units</span>
    </div>
    <div>
      <label
        ><input
          type="checkbox"
          [checked]="store.scatterOnlyOnLand()"
          (change)="onOnlyOnLand($event)"
        />
        Only on land</label
      >
    </div>
  `,
  styles: `
    @use '../properties-fields' as fields;
    @include fields.field-controls;

    div {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem;
      margin-bottom: 0.5rem;
    }
    label {
      width: 100%;
    }
    input[type='checkbox'] {
      width: auto;
    }
  `,
})
export class ScatterProperties {
  readonly store = inject(EditorStore);

  onRadius(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.store.setScatterRadius(input.value);
    input.value = String(this.store.scatterRadius());
  }

  onDensity(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.store.setScatterDensity(input.value);
    input.value = String(this.store.scatterDensity());
  }

  onOnlyOnLand(event: Event): void {
    this.store.setScatterOnlyOnLand((event.target as HTMLInputElement).checked);
  }
}
