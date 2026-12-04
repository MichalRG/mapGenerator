import { Component, inject } from '@angular/core';
import { PATH_CATALOG, PATH_LINE_STYLE_CATALOG, pathKindHasLineStyle } from '../../map/paths';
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
    @if (store.activeToolId() !== 'erase-path') {
      @if (store.activePathKind() === 'cliff') {
        <fieldset>
          <legend>Drop side</legend>
          @for (side of cliffSides; track side.side) {
            <label>
              <input
                type="radio"
                name="path-cliff-side"
                [value]="side.side"
                [checked]="store.pathCliffSide() === side.side"
                (change)="onCliffSide($event)"
              />
              {{ side.label }}
            </label>
          }
        </fieldset>
      } @else if (hasLineStyle(store.activePathKind())) {
        <div>
          <label for="path-line-style">Line style</label>
          <select
            id="path-line-style"
            [value]="store.pathLineStyle()"
            (change)="onLineStyle($event)"
          >
            @for (entry of lineStyles; track entry.style) {
              <option
                [value]="entry.style"
                [selected]="store.pathLineStyle() === entry.style"
              >
                {{ entry.label }}
              </option>
            }
          </select>
        </div>
      }
      <div>
        <label for="path-colour-mode">Colour</label>
        <select
          id="path-colour-mode"
          [value]="store.pathColorMode()"
          (change)="onColorMode($event)"
        >
          <option value="theme">Theme colour</option>
          <option value="custom">Custom</option>
        </select>
      </div>
      @if (store.pathColorMode() === 'custom') {
        <div>
          <label for="path-custom-colour">Custom colour</label>
          <input
            id="path-custom-colour"
            type="color"
            [value]="store.pathColorValue()"
            (change)="onColor($event)"
          />
        </div>
      }
    }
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
    fieldset {
      border: 0;
      margin: 0 0 0.5rem;
      padding: 0;
    }
    fieldset label {
      display: inline-flex;
      align-items: center;
      gap: 0.25rem;
      width: auto;
      margin-right: 0.75rem;
    }
    fieldset input {
      width: auto;
    }
  `,
})
export class PathProperties {
  readonly store = inject(EditorStore);
  readonly kinds = PATH_CATALOG;
  readonly lineStyles = PATH_LINE_STYLE_CATALOG;
  readonly hasLineStyle = pathKindHasLineStyle;
  readonly cliffSides = [
    { side: 'right', label: 'Right' },
    { side: 'left', label: 'Left' },
  ] as const;

  onCliffSide(event: Event): void {
    this.store.setPathCliffSide((event.target as HTMLInputElement).value);
  }

  onLineStyle(event: Event): void {
    this.store.setPathLineStyle((event.target as HTMLSelectElement).value);
  }

  onColorMode(event: Event): void {
    this.store.setPathColorMode((event.target as HTMLSelectElement).value);
  }

  onColor(event: Event): void {
    this.store.setPathColor((event.target as HTMLInputElement).value);
  }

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
