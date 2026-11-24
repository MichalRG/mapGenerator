import { Component, inject } from '@angular/core';
import { PATH_CATALOG } from '../../map/paths';
import { EditorStore } from '../editor-store';

@Component({
  selector: 'app-path-properties',
  template: `
    @if (store.activeToolId() === 'draw-path') {
      <div>
        <label for="path-drawing">Drawing</label>
        <select
          id="path-drawing"
          [value]="store.freehandEnabled() ? 'freehand' : 'click'"
          (change)="onDrawing($event)"
        >
          <option value="click">Click points</option>
          <option value="freehand">Freehand</option>
        </select>
      </div>
      @if (store.freehandEnabled()) {
        <div>
          <label for="path-wobble">Wobble</label>
          <select
            id="path-wobble"
            [value]="store.pathWobble()"
            (change)="onWobble($event)"
          >
            <option value="off">Off</option>
            <option value="low">Low</option>
            <option value="high">High</option>
          </select>
        </div>
      }
    }
    <div>
      <label for="path-kind">Path kind</label>
      <select
        id="path-kind"
        [value]="store.activePathKind()"
        (change)="onKind($event)"
      >
        @for (kind of kinds; track kind.kind) {
          <option [value]="kind.kind">{{ kind.label }}</option>
        }
      </select>
    </div>
    <div>
      <label for="path-width">Path width</label>
      <input
        id="path-width"
        type="number"
        min="1"
        max="32"
        step="1"
        [value]="store.pathWidth()"
        (change)="onWidth($event)"
      />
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
  `,
})
export class PathProperties {
  readonly store = inject(EditorStore);
  readonly kinds = PATH_CATALOG;

  onDrawing(event: Event): void {
    this.store.setFreehandEnabled(
      (event.target as HTMLSelectElement).value === 'freehand',
    );
  }

  onWobble(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.store.setPathWobble(select.value);
    select.value = this.store.pathWobble();
  }

  onKind(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.store.selectPathKind(select.value);
    select.value = this.store.activePathKind();
  }

  onWidth(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.store.setPathWidth(input.value);
    input.value = String(this.store.pathWidth());
  }
}
