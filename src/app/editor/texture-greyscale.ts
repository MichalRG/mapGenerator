import { Injectable } from '@angular/core';
import { greyscalePixels, type TextureDrawable } from '../map/textures';

/**
 * Makes the Monochrome grey copy of a decoded texture (A2): the image is drawn on a fresh canvas of its
 * size and its pixels are turned into the luminance grey of greyscaleColor, alpha kept. Gives null
 * without a 2D context or on any failure, and never changes the source drawable.
 */
@Injectable({ providedIn: 'root' })
export class TextureGreyscale {
  convert(drawable: TextureDrawable): TextureDrawable | null {
    try {
      const { width, height } = drawable;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(drawable.image, 0, 0);
      const pixels = ctx.getImageData(0, 0, width, height);
      greyscalePixels(pixels.data);
      ctx.putImageData(pixels, 0, 0);
      return { image: canvas, width, height };
    } catch {
      return null;
    }
  }
}
