import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, Injector, effect, inject, signal, untracked, type EffectRef } from '@angular/core';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { AUTOSAVE_STORAGE, isAutosaveSnapshot, type AutosaveSnapshot } from './autosave-storage';
import { EditorStore } from './editor-store';
import { messageReason, messageSentence } from './error-text';

export const AUTOSAVE_DEBOUNCE_MS = 3_000;
export const AUTOSAVE_MAX_WAIT_MS = 30_000;
export const RESTORE_FAILED_PREFIX = 'The recovered map could not be restored: ';

/**
 * Keeps one autosave snapshot of the unsaved document (provided by MapEditor). start() first offers a
 * stored snapshot in the recovery dialog and only watches the document once the user has chosen, so
 * nothing is written or deleted while the dialog is open. Storage failures are swallowed.
 */
@Injectable()
export class Autosave {
  private readonly store = inject(EditorStore);
  private readonly storage = inject(AUTOSAVE_STORAGE);
  private readonly injector = inject(Injector);
  private readonly document = inject(DOCUMENT);
  private readonly snapshotState = signal<AutosaveSnapshot | null>(null);
  /** The snapshot offered in the recovery dialog, or null. */
  readonly snapshot = this.snapshotState.asReadonly();
  private started = false;
  private destroyed = false;
  private watcher: EffectRef | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private maxWaitTimer: ReturnType<typeof setTimeout> | null = null;
  private lastRevision: number | null = null;
  private lastDirty = false;
  // Storage operations run one after another, so a clear never overtakes an earlier write.
  private queue: Promise<void> = Promise.resolve();
  // A pending write is flushed at once when the page is hidden or unloaded (tab closed, app quit).
  private readonly onVisibilityChange = (): void => {
    if (this.document.visibilityState === 'hidden') this.flushPending();
  };
  private readonly onPageHide = (): void => this.flushPending();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.destroy());
  }

  async start(): Promise<void> {
    if (this.started || this.destroyed) return;
    this.started = true;
    let found: AutosaveSnapshot | null = null;
    try {
      const value = await this.storage.read();
      if (isAutosaveSnapshot(value)) found = value;
    } catch {
      found = null;
    }
    if (this.destroyed) return;
    if (found && this.store.openRecoveryDialog()) {
      this.snapshotState.set(found);
      return;
    }
    this.watch();
  }

  /** Loads the offered snapshot as an unsaved document; a failure is reported and deletes the snapshot. */
  restore(): void {
    const snapshot = this.snapshotState();
    if (!snapshot) return;
    this.close();
    const result = parseProjectFile(snapshot.text);
    let error: string | null = null;
    if (result.ok) {
      try {
        this.store.restoreProject(result.project);
        // The restored document equals the stored snapshot, so nothing is written until the next edit.
        this.lastRevision = this.store.documentRevision();
        this.lastDirty = this.store.documentDirty();
      } catch (e) {
        error = messageReason(e);
      }
    } else {
      error = result.error;
    }
    if (error !== null) {
      this.store.reportCanvasProblem(RESTORE_FAILED_PREFIX + messageSentence(error));
      this.enqueue(() => this.storage.clear());
    }
    this.watch();
  }

  /** Deletes the offered snapshot and leaves the current map unchanged. */
  discard(): void {
    if (!this.snapshotState()) return;
    this.close();
    this.enqueue(() => this.storage.clear());
    this.watch();
  }

  destroy(): void {
    this.destroyed = true;
    this.cancelTimers();
    this.watcher?.destroy();
    this.watcher = null;
    this.document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.document.defaultView?.removeEventListener('pagehide', this.onPageHide);
  }

  private close(): void {
    this.snapshotState.set(null);
    this.store.closeRecoveryDialog();
  }

  private watch(): void {
    if (this.watcher || this.destroyed) return;
    this.document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.document.defaultView?.addEventListener('pagehide', this.onPageHide);
    this.watcher = effect(() => {
      const revision = this.store.documentRevision();
      const dirty = this.store.documentDirty();
      untracked(() => this.onDocument(revision, dirty));
    }, { injector: this.injector });
  }

  private onDocument(revision: number, dirty: boolean): void {
    if (this.destroyed) return;
    if (!dirty) {
      this.cancelTimers();
      if (this.lastDirty) this.enqueue(() => this.storage.clear());
    } else if (revision !== this.lastRevision || !this.lastDirty) {
      if (this.debounceTimer !== null) clearTimeout(this.debounceTimer);
      this.debounceTimer = setTimeout(() => this.flush(), AUTOSAVE_DEBOUNCE_MS);
      this.maxWaitTimer ??= setTimeout(() => this.flush(), AUTOSAVE_MAX_WAIT_MS);
    }
    this.lastRevision = revision;
    this.lastDirty = dirty;
  }

  private flushPending(): void {
    if (this.debounceTimer !== null || this.maxWaitTimer !== null) this.flush();
  }

  private flush(): void {
    this.cancelTimers();
    if (this.destroyed || !this.store.documentDirty()) return;
    let snapshot: AutosaveSnapshot;
    try {
      const project = this.store.project;
      snapshot = { name: project.settings.name, savedAt: new Date().toISOString(), text: serializeProject(project) };
    } catch {
      return;
    }
    this.enqueue(() => this.storage.write(snapshot));
  }

  private cancelTimers(): void {
    if (this.debounceTimer !== null) clearTimeout(this.debounceTimer);
    if (this.maxWaitTimer !== null) clearTimeout(this.maxWaitTimer);
    this.debounceTimer = null;
    this.maxWaitTimer = null;
  }

  private enqueue(operation: () => Promise<void>): void {
    this.queue = this.queue.then(operation).catch(() => undefined);
  }
}
