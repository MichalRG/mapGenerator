import { Injectable } from '@angular/core';
import type { MapProject } from '../map/map-project';
import { renderMapImage } from '../map/raster-renderer';
import { drawSymbols } from '../map/symbol-render';

/** Encodes the map and its symbols as a PNG at 1 pixel per map unit. Every failure becomes a rejected promise. */
@Injectable({ providedIn: 'root' })
export class PngEncoder {
  async encode(project: MapProject): Promise<Blob> {
    const { width, height } = project;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('this browser cannot draw the image');

    let image: ImageData;
    try {
      image = ctx.createImageData(width, height);
    } catch {
      throw new Error('the map is too large to draw');
    }
    renderMapImage(project, image);
    ctx.putImageData(image, 0, 0);
    // Symbols go on top of the terrain at 1 px per map unit, in placement order. A symbol-free map
    // touches no context member besides createImageData and putImageData.
    if (project.symbols.length > 0) {
      try {
        drawSymbols(ctx, project.symbols);
      } catch {
        throw new Error('the symbols could not be drawn');
      }
    }

    return new Promise<Blob>((resolve, reject) => {
      const failed = () => reject(new Error('the map is too large to encode'));
      try {
        canvas.toBlob((blob) => (blob ? resolve(blob) : failed()), 'image/png');
      } catch {
        failed();
      }
    });
  }
}
