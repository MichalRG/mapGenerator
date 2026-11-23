import { Injectable, inject } from '@angular/core';
import { DesktopBridge, type DesktopWriteResult } from './desktop-bridge';

/**
 * Delay before an object URL is revoked. click() resolves the blob URL while it runs, so revoking on
 * a later task is enough per the HTML/File API specs; not yet confirmed in Firefox or Safari (AC25e).
 */
const REVOKE_DELAY_MS = 0;

/** Saves a Blob through a temporary download link. Throws an Error when the browser cannot. */
@Injectable({ providedIn: 'root' })
export class FileDownload {
  private readonly desktop = inject(DesktopBridge);

  download(blob: Blob, fileName: string): void | Promise<DesktopWriteResult> {
    if (this.desktop.available) {
      return fileName.endsWith('.json')
        ? this.desktop.writeProject(blob, fileName)
        : this.desktop.writeExport(blob, fileName);
    }
    if (typeof URL.createObjectURL !== 'function') {
      throw new Error('this browser cannot download files');
    }
    const url = URL.createObjectURL(blob);
    // Capture the revoker now, so a deferred revoke always targets the API that created this URL.
    const revoke = typeof URL.revokeObjectURL === 'function' ? URL.revokeObjectURL.bind(URL) : null;
    try {
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      try {
        anchor.click();
      } finally {
        anchor.remove();
      }
    } finally {
      // Some browsers start fetching the blob only after click() returns, so revoking straight
      // away can break the download. Release the URL on a later task instead.
      if (revoke) setTimeout(() => revoke(url), REVOKE_DELAY_MS);
    }
  }
}
