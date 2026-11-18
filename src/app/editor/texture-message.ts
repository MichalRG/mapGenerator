import { InjectionToken } from '@angular/core';

/**
 * A long-lived receiver for Textures messages (P1 ASSET A2). The Textures controls are rendered only
 * while their section is open in a paper theme, so an import that finishes after they are gone could
 * not report through their output any more; it reports here instead. The Toolbar provides it and shows
 * the message in the menu-bar alert. Kept in its own module so the token does not pull the lazy
 * Textures component into the initial bundle.
 */
export interface TextureMessageSink {
  /** null clears the alert; a string replaces it. */
  showTextureMessage(message: string | null): void;
}

export const TEXTURE_MESSAGE_SINK = new InjectionToken<TextureMessageSink>('TextureMessageSink');
