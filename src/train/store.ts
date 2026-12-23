// Keeps training runs in the visitor's own browser. Nothing is ever sent anywhere.
// The brain, its log rows and its tested checkpoint are saved together or not at all.
import type { ExportedCheckpoint } from './exported.ts';
import type { Row, Snapshot } from './learner.ts';

export interface Store {
  /** False if progress is lost when the page closes. */
  readonly permanent: boolean;
  load(id: string): Promise<{ snapshot: Snapshot | null; rows: Row[] }>;
  save(id: string, snapshot: Snapshot, rows: readonly Row[], checkpoint: ExportedCheckpoint | null): Promise<void>;
  checkpoint(id: string, generation: number): Promise<ExportedCheckpoint | undefined>;
  checkpoints(id: string): Promise<ExportedCheckpoint[]>;
  clear(id: string): Promise<void>;
}

const NAMES = ['runs', 'rows', 'checkpoints'] as const;
type Name = (typeof NAMES)[number];
/** Every key that starts with this run. An empty array sorts after all numbers and strings. */
const ofRun = (id: string): IDBKeyRange => IDBKeyRange.bound([id], [id, []]);

const result = <T>(r: IDBRequest<T>): Promise<T> =>
  new Promise((done, fail) => {
    r.onsuccess = () => done(r.result);
    r.onerror = () => fail(r.error);
  });

class BrowserStore implements Store {
  readonly permanent = true;
  private readonly db: IDBDatabase;
  constructor(db: IDBDatabase) {
    this.db = db;
  }

  private read<T>(name: Name, ask: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    return result(ask(this.db.transaction(name).objectStore(name)));
  }
  private write(change: (store: (name: Name) => IDBObjectStore) => void): Promise<void> {
    return new Promise((done, fail) => {
      const t = this.db.transaction(NAMES, 'readwrite');
      t.oncomplete = () => done();
      t.onabort = () => fail(t.error);
      change((name) => t.objectStore(name));
    });
  }

  async load(id: string): Promise<{ snapshot: Snapshot | null; rows: Row[] }> {
    const snapshot = await this.read<Snapshot | undefined>('runs', (s) => s.get(id));
    const rows = await this.read<Row[]>('rows', (s) => s.getAll(ofRun(id)));
    return { snapshot: snapshot ?? null, rows };
  }
  save(id: string, snapshot: Snapshot, rows: readonly Row[], checkpoint: ExportedCheckpoint | null): Promise<void> {
    return this.write((store) => {
      store('runs').put(snapshot, id);
      for (const row of rows) store('rows').put(row, [id, row.generation, row.type]);
      if (checkpoint) store('checkpoints').put(checkpoint, [id, checkpoint.generation]);
    });
  }
  checkpoint(id: string, generation: number): Promise<ExportedCheckpoint | undefined> {
    return this.read<ExportedCheckpoint | undefined>('checkpoints', (s) => s.get([id, generation]));
  }
  checkpoints(id: string): Promise<ExportedCheckpoint[]> {
    return this.read<ExportedCheckpoint[]>('checkpoints', (s) => s.getAll(ofRun(id)));
  }
  clear(id: string): Promise<void> {
    return this.write((store) => {
      store('runs').delete(id);
      store('rows').delete(ofRun(id));
      store('checkpoints').delete(ofRun(id));
    });
  }
}

/** For browsers that refuse to store anything, such as some private windows. The page says so. */
export class MemoryStore implements Store {
  readonly permanent = false;
  private snapshot: Snapshot | null = null;
  private rows: Row[] = [];
  private brains = new Map<number, ExportedCheckpoint>();

  async load(): Promise<{ snapshot: Snapshot | null; rows: Row[] }> {
    return { snapshot: this.snapshot, rows: [...this.rows] };
  }
  async save(_id: string, snapshot: Snapshot, rows: readonly Row[], checkpoint: ExportedCheckpoint | null): Promise<void> {
    this.snapshot = snapshot;
    this.rows.push(...rows);
    if (checkpoint) this.brains.set(checkpoint.generation, checkpoint);
  }
  async checkpoint(_id: string, generation: number): Promise<ExportedCheckpoint | undefined> {
    return this.brains.get(generation);
  }
  async checkpoints(): Promise<ExportedCheckpoint[]> {
    return [...this.brains.values()];
  }
  async clear(): Promise<void> {
    this.snapshot = null;
    this.rows = [];
    this.brains.clear();
  }
}

export async function openStore(): Promise<Store> {
  try {
    const request = indexedDB.open('ai-sports-day', 1);
    request.onupgradeneeded = () => NAMES.forEach((n) => request.result.createObjectStore(n));
    return new BrowserStore(await result(request));
  } catch {
    return new MemoryStore();
  }
}
