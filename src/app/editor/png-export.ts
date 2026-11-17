import { Injectable } from '@angular/core';
import { buildCoastline } from '../map/coastline';
import { drawCoastline } from '../map/coastline-render';
import { drawLabels } from '../map/label-render';
import type { MapProject } from '../map/map-project';
import { drawPaths } from '../map/path-render';
import { renderMapImage } from '../map/raster-renderer';
import { drawSymbols } from '../map/symbol-render';

/** Encodes the map, its coastline, its paths, its symbols and its labels as a PNG at 1 pixel per map unit. Every failure becomes a rejected promise. */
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
    // The order is raster, coastline, paths, symbols, labels, all at 1 px per map unit in array
    // order. The coastline (smoothed fills and ink outline) is drawn over the blocky raster, which
    // stays untouched; a map without a Land/non-Land boundary draws no coastline. A map without a
    // coastline, paths, symbols or labels touches no context member besides createImageData and
    // putImageData.
    try {
      drawCoastline(ctx, buildCoastline(project));
    } catch {
      throw new Error('the coastline could not be drawn');
    }
    if (project.paths.length > 0) {
      try {
        drawPaths(ctx, project.paths);
      } catch {
        throw new Error('the paths could not be drawn');
      }
    }
    if (project.symbols.length > 0) {
      try {
        drawSymbols(ctx, project.symbols);
      } catch {
        throw new Error('the symbols could not be drawn');
      }
    }
    if (project.labels.length > 0) {
      try {
        drawLabels(ctx, project.labels);
      } catch {
        throw new Error('the labels could not be drawn');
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
