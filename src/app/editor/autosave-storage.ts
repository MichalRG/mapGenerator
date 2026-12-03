import { InjectionToken } from '@angular/core';

/** The one autosaved copy of an unsaved document: the map name, an ISO save time and serializeProject text. */
export interface AutosaveSnapshot {
  readonly name: string;
  readonly savedAt: string;
  readonly text: string;
}

/** The single autosave slot. Implementations may reject; the Autosave service swallows every failure. */
export interface AutosaveStorage {
  read(): Promise<AutosaveSnapshot | null>;
  write(snapshot: AutosaveSnapshot): Promise<void>;
  clear(): Promise<void>;
}

const DB_NAME = 'fmg-autosave';
const STORE_NAME = 'snapshots';
const KEY = 'current';

export function isAutosaveSnapshot(value: unknown): value is AutosaveSnapshot {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v['name'] === 'string' && typeof v['savedAt'] === 'string' && typeof v['text'] === 'string';
}

/** One slot per browser profile (or desktop app) in IndexedDB; the last writer wins across tabs. */
export class IndexedDbAutosaveStorage implements AutosaveStorage {
  private database: Promise<IDBDatabase> | null = null;
  private readonly factory: IDBFactory | null;

  constructor(factory: IDBFactory | null) {
    this.factory = factory;
  }

  async read(): Promise<AutosaveSnapshot | null> {
    const value = await this.request('readonly', (store) => store.get(KEY));
    return isAutosaveSnapshot(value) ? { name: value.name, savedAt: value.savedAt, text: value.text } : null;
  }

  async write(snapshot: AutosaveSnapshot): Promise<void> {
    await this.request('readwrite', (store) => store.put({ name: snapshot.name, savedAt: snapshot.savedAt, text: snapshot.text }, KEY));
  }

  async clear(): Promise<void> {
    await this.request('readwrite', (store) => store.delete(KEY));
  }

  private open(): Promise<IDBDatabase> {
    if (!this.database) {
      const factory = this.factory;
      this.database = new Promise<IDBDatabase>((resolve, reject) => {
        if (!factory) throw new Error('IndexedDB is not available');
        const request = factory.open(DB_NAME, 1);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME);
        };
        request.onsuccess = () => {
          const db = request.result;
          // Another tab upgrading the database must not be blocked by this connection.
          db.onversionchange = () => {
            db.close();
            this.database = null;
          };
          db.onclose = () => {
            this.database = null;
          };
          resolve(db);
        };
        request.onerror = () => reject(request.error ?? new Error('IndexedDB could not be opened'));
        request.onblocked = () => reject(new Error('IndexedDB is blocked'));
      });
      // A failed open is retried by the next request.
      this.database.catch(() => (this.database = null));
    }
    return this.database;
  }

  private async request(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest): Promise<unknown> {
    const db = await this.open();
    return new Promise<unknown>((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, mode);
      const request = run(transaction.objectStore(STORE_NAME));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB request failed'));
      transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB request was aborted'));
    });
  }
}

function defaultFactory(): IDBFactory | null {
  try {
    return typeof indexedDB === 'undefined' ? null : indexedDB;
  } catch {
    return null;
  }
}

export const AUTOSAVE_STORAGE = new InjectionToken<AutosaveStorage>('AUTOSAVE_STORAGE', {
  providedIn: 'root',
  factory: () => new IndexedDbAutosaveStorage(defaultFactory()),
});
