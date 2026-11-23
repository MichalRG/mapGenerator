import type { MapProject } from '../map/map-project';
import type { DesktopApi, DesktopBridge, DesktopFileRef, DesktopWriteResult } from './desktop-bridge';
import type { EditorStore } from './editor-store';
import { messageReason, messageSentence } from './error-text';
import { isTypingTarget } from './shortcuts';
import type { Toolbar } from './toolbar/toolbar';

export type DesktopSaveOutcome = 'saved' | 'cancelled' | 'failed' | 'stale';
export interface DesktopSaveSnapshot {
  blob: Blob;
  name: string;
  revision: number;
  current(): boolean;
}

export function createDesktopControls(toolbar: Toolbar, desktop: DesktopBridge) {
  const store = toolbar.store;
  let closing = false, disposed = false;
  function menu(command: import('./desktop-bridge').DesktopMenuCommand): void {
    if (disposed) return;
    if (command === 'undo' || command === 'redo') {
      if (isTypingTarget(document.activeElement)) desktop.editText(command);
      else if (!store.modalDialogOpen()) store[command]();
    } else if (command === 'new') toolbar.newMap();
    else if (command === 'open') toolbar.openPicker();
    else if (command === 'export') store.openExportDialog();
    else void toolbar.saveDesktop(command === 'save-as');
  }

  async function close(id: string): Promise<void> {
    if (closing) { desktop.completeClose(id, false); return; }
    closing = true;
    let allow = false;
    try {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      const revision = store.documentRevision();
      const choice = await desktop.requestCloseDecision(id, store.documentDirty());
      if (choice === 'discard') allow = store.documentRevision() === revision;
      else if (choice === 'save' && store.documentRevision() === revision) {
        allow = (await toolbar.saveDesktop()) === 'saved' && !store.documentDirty();
      }
    } catch (error) {
      toolbar.message.set(`Could not close window: ${messageSentence(messageReason(error))}`);
    } finally {
      desktop.completeClose(id, allow && !disposed);
      closing = false;
    }
  }

  return { menu, close, destroy: () => { disposed = true; } };
}

export async function openProject(api: DesktopApi) {
  const result = await api.openProject();
  if (result.status === 'cancelled') return result;
  if (result.bytes.byteLength > 16 * 1024 * 1024) {
    api.releaseFile(result.file);
    throw new Error('the file is larger than 16 MiB');
  }
  return { status: 'opened' as const, file: result.file, blob: new Blob([result.bytes]) };
}

export async function writeFile(
  api: DesktopApi, blob: Blob, name: string, file: DesktopFileRef | undefined, project: boolean,
): Promise<DesktopWriteResult> {
  const mib = project ? 16 : 128;
  if (blob.size > mib * 1024 * 1024) throw new Error(`the desktop file limit is ${mib} MiB`);
  const bytes = await blob.arrayBuffer();
  return project ? api.writeProject(bytes, name, file) : api.writeExport(bytes, name);
}

export class DesktopFiles {
  private file?: DesktopFileRef;
  private alive = true;
  private readonly replaced;

  constructor(private readonly store: EditorStore, private readonly bridge: DesktopBridge) {
    this.replaced = store.projectReplaced.subscribe(() => this.clear());
  }

  adopt(file: DesktopFileRef): void {
    if (this.file !== file) this.clear();
    this.file = file;
  }

  async open(current: () => boolean, install: (blob: Blob) => Promise<MapProject | null>): Promise<void> {
    if (!this.alive || !current()) return;
    let file: DesktopFileRef | undefined;
    try {
      const opened = await this.bridge.openProject();
      if (opened.status === 'cancelled') return;
      file = opened.file;
      if (!this.alive || !current()) return;
      const installed = await install(opened.blob);
      if (installed && this.alive && this.store.project === installed) {
        this.adopt(file);
        file = undefined;
      }
    } finally {
      if (file && file !== this.file) this.bridge.releaseFile(file);
    }
  }

  async save(snapshot: DesktopSaveSnapshot, saveAs: boolean): Promise<DesktopSaveOutcome> {
    if (!this.alive || !snapshot.current()) return 'stale';
    const { blob, name, revision } = snapshot;
    const result = await this.bridge.writeProject(blob, name,
      saveAs ? undefined : this.file);
    if (result.status === 'cancelled') return 'cancelled';
    if (!this.alive || !snapshot.current()) {
      if (result.file && result.file !== this.file) this.bridge.releaseFile(result.file);
      return 'stale';
    }
    if (!result.file) throw new Error('missing project reference');
    this.adopt(result.file);
    return this.store.markDocumentSaved(revision) ? 'saved' : 'stale';
  }

  destroy(): void {
    this.alive = false;
    this.replaced.unsubscribe();
    this.clear();
  }

  private clear(): void {
    if (this.file) this.bridge.releaseFile(this.file);
    this.file = undefined;
  }
}
