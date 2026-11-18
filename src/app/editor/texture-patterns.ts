import { Injectable } from '@angular/core';
import type { TextureFill } from '../map/texture-render';
import type { TextureDrawable } from '../map/textures';

/**
 * Builds the repeating CanvasPattern of a decoded texture for the canvas (A2). MapCanvas calls create
 * once per texture or theme change, never per frame. Gives null without a 2D context or on failure.
 */
@Injectable({ providedIn: 'root' })
export class TexturePatterns {
  private scratch: CanvasRenderingContext2D | null | undefined;

  create(drawable: TextureDrawable): CanvasPattern | null {
    try {
      if (this.scratch === undefined) this.scratch = document.createElement('canvas').getContext('2d');
      return this.scratch ? this.scratch.createPattern(drawable.image, 'repeat') : null;
    } catch {
      return null;
    }
  }
}

/**
 * A fill that paints the whole map with a repeating pattern, tiled from the map origin (1 px = 1 map
 * unit). Shared by the texture fills (canvas and Export PNG) and the canvas grain pattern.
 */
export function texturePatternFill(
  ctx: Pick<CanvasRenderingContext2D, 'save' | 'restore' | 'fillStyle' | 'fillRect'>,
  pattern: CanvasPattern,
  width: number,
  height: number,
): TextureFill {
  return (): void => {
    ctx.save();
    try {
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, width, height);
    } finally {
      ctx.restore();
    }
  };
}
