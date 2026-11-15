import { Injectable } from '@angular/core';
import type { MapProject } from '../map/map-project';
import { renderMapImage } from '../map/raster-renderer';

/** Encodes the map as a PNG at 1 pixel per map unit. Every failure becomes a rejected promise. */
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
