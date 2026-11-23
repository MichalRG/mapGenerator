import { Injectable, type Signal } from '@angular/core';

export type DesktopFileRef = string;
export type DesktopWriteResult = { status: 'saved'; file?: DesktopFileRef } | { status: 'cancelled' };
export type DesktopMenuCommand = 'new' | 'open' | 'save' | 'save-as' | 'export' | 'undo' | 'redo';
export interface DesktopDocumentState {
  readonly documentRevision: Signal<number>;
  readonly documentDirty: Signal<boolean>;
  markDocumentSaved(revision: number): boolean;
}
export interface DesktopApi {
  openProject(): Promise<{ status: 'opened'; file: DesktopFileRef; bytes: ArrayBuffer } | { status: 'cancelled' }>;
  writeProject(bytes: ArrayBuffer, suggestedName: string, currentFile?: DesktopFileRef): Promise<DesktopWriteResult>;
  writeExport(bytes: ArrayBuffer, suggestedName: string): Promise<DesktopWriteResult>;
  releaseFile(file: DesktopFileRef): void;
  onMenuCommand(listener: (command: DesktopMenuCommand) => void): () => void;
  onCloseRequest(listener: (id: string) => void): () => void;
  editText(action: 'undo' | 'redo'): void;
  setDocumentState(state: { title: string; dirty: boolean }): void;
  ready(): void;
  requestCloseDecision(id: string, dirty: boolean): Promise<'save' | 'discard' | 'cancel'>;
  completeClose(id: string, allow: boolean): void;
}
declare global {
  interface Window { mapGeneratorDesktop?: DesktopApi }
}

@Injectable({ providedIn: 'root' })
export class DesktopBridge {
  private readonly api = window.mapGeneratorDesktop;
  readonly available = !!this.api;

  async openProject() {
    return (await loadDesktopSession()).openProject(this.required());
  }

  async writeProject(blob: Blob, name: string, file?: DesktopFileRef): Promise<DesktopWriteResult> {
    return (await loadDesktopSession()).writeFile(this.required(), blob, name, file, true);
  }

  async writeExport(blob: Blob, name: string): Promise<DesktopWriteResult> {
    return (await loadDesktopSession()).writeFile(this.required(), blob, name, undefined, false);
  }

  releaseFile(file: DesktopFileRef): void { this.api?.releaseFile(file); }
  onMenuCommand(listener: (command: DesktopMenuCommand) => void): () => void {
    return this.api?.onMenuCommand(listener) ?? (() => {});
  }
  onCloseRequest(listener: (id: string) => void): () => void {
    return this.api?.onCloseRequest(listener) ?? (() => {});
  }
  editText(action: 'undo' | 'redo'): void { this.api?.editText(action); }
  setDocumentState(state: { title: string; dirty: boolean }): void { this.api?.setDocumentState(state); }
  ready(): void { this.api?.ready(); }
  requestCloseDecision(id: string, dirty: boolean): Promise<'save' | 'discard' | 'cancel'> {
    return this.required().requestCloseDecision(id, dirty);
  }
  completeClose(id: string, allow: boolean): void { this.api?.completeClose(id, allow); }
  private required(): DesktopApi {
    if (!this.api) throw new Error('desktop unavailable');
    return this.api;
  }
}

export function loadDesktopSession() {
  return import('./desktop-session');
}
