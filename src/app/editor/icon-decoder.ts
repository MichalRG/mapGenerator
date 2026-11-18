import { Injectable } from '@angular/core';
import type { SymbolIcon } from '../map/symbol-render';

/**
 * Decodes an icon data URL into a drawable image (A1). The only module that names Image. The data is
 * only ever decoded as an image, never inserted into the page as markup. Specs replace this service
 * with a fake, because jsdom decodes no images.
 */
@Injectable({ providedIn: 'root' })
export class IconDecoder {
  decode(dataUrl: string): Promise<SymbolIcon> {
    return new Promise<SymbolIcon>((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        image.onload = null;
        image.onerror = null;
        resolve({ image, width: image.naturalWidth, height: image.naturalHeight });
      };
      image.onerror = () => {
        image.onload = null;
        image.onerror = null;
        reject(new Error('the image could not be decoded'));
      };
      image.decoding = 'async';
      image.src = dataUrl;
    });
  }
}
