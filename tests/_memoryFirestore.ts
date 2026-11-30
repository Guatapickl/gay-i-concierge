/**
 * In-memory stand-in for the Firestore Admin SDK surface the date picking
 * code uses, with the one property the simultaneous-save tests need:
 * transactions are optimistic. Every document a transaction reads is
 * versioned; if another transaction commits a change to any of them first,
 * the callback runs again against the new data, as Firestore does. A query
 * read is guarded by a collection version, so a new matching document also
 * forces a retry.
 *
 * Real Firestore behavior is covered separately by
 * tests/date-picking.emulator.test.ts.
 */
export type Row = Record<string, unknown>;
type DocRef = { kind: 'doc'; collection: string; id: string; path: string };
type QueryRef = { kind: 'query'; collection: string; filters: [string, unknown][] };

export class MemoryFirestore {
  private rows = new Map<string, Row>();
  private versions = new Map<string, number>();
  /** Callback runs, including retries. */
  attempts = 0;
  commits = 0;
  /** Awaited after a transaction's reads, so a test can hold two transactions between read and write. */
  afterReads: (() => Promise<void>) | null = null;

  constructor(initial: Record<string, Row> = {}) {
    for (const [path, row] of Object.entries(initial)) this.write(path, row);
  }

  get(path: string): Row | undefined { return this.rows.get(path); }
  paths(collection: string): string[] { return [...this.rows.keys()].filter(p => p.startsWith(`${collection}/`)).sort(); }
  put(path: string, row: Row) { this.write(path, row); }

  private bump(key: string) { this.versions.set(key, (this.versions.get(key) ?? 0) + 1); }
  private write(path: string, row: Row) {
    this.rows.set(path, { ...row });
    this.bump(path);
    this.bump(`#${path.split('/')[0]}`);
  }
  private snapshot(ref: DocRef) {
    const row = this.rows.get(ref.path);
    return { id: ref.id, exists: row !== undefined, data: () => (row ? { ...row } : undefined), ref };
  }
  private matches(ref: QueryRef) {
    return this.paths(ref.collection)
      .filter(path => ref.filters.every(([field, value]) => this.rows.get(path)![field] === value))
      .map(path => this.snapshot({ kind: 'doc', collection: ref.collection, id: path.slice(ref.collection.length + 1), path }));
  }

  collection(name: string) {
    const query = (filters: [string, unknown][]) => ({
      kind: 'query' as const, collection: name, filters,
      where: (field: string, _op: string, value: unknown) => query([...filters, [field, value]]),
      get: async () => { const docs = this.matches({ kind: 'query', collection: name, filters }); return { empty: !docs.length, docs }; },
    });
    return {
      ...query([]),
      doc: (id: string) => {
        const ref: DocRef = { kind: 'doc', collection: name, id, path: `${name}/${id}` };
        return {
          ...ref,
          get: async () => this.snapshot(ref),
          set: async (row: Row, options?: { merge?: boolean }) => { this.write(ref.path, options?.merge ? { ...this.rows.get(ref.path), ...row } : row); },
          update: async (row: Row) => {
            if (!this.rows.has(ref.path)) throw new Error(`missing: ${ref.path}`);
            this.write(ref.path, { ...this.rows.get(ref.path), ...row });
          },
        };
      },
    };
  }

  async runTransaction<T>(callback: (tx: unknown) => Promise<T>): Promise<T> {
    for (let attempt = 0; attempt < 10; attempt++) {
      this.attempts++;
      const read = new Map<string, number>();
      const writes: { path: string; row: Row; mode: 'set' | 'merge' | 'update' | 'create' | 'delete' }[] = [];
      const note = (key: string) => { if (!read.has(key)) read.set(key, this.versions.get(key) ?? 0); };
      let held = false;
      const tx = {
        get: async (ref: DocRef | QueryRef) => {
          if (ref.kind === 'doc') { note(ref.path); return this.snapshot(ref); }
          note(`#${ref.collection}`);
          const docs = this.matches(ref);
          return { empty: !docs.length, docs };
        },
        set: (ref: DocRef, row: Row, options?: { merge?: boolean }) => { writes.push({ path: ref.path, row, mode: options?.merge ? 'merge' : 'set' }); },
        update: (ref: DocRef, row: Row) => { writes.push({ path: ref.path, row, mode: 'update' }); },
        delete: (ref: DocRef) => { writes.push({ path: ref.path, row: {}, mode: 'delete' }); },
        create: (ref: DocRef, row: Row) => { writes.push({ path: ref.path, row, mode: 'create' }); },
      };
      const hold = async () => { if (!held && this.afterReads) { held = true; await this.afterReads(); } };
      const originalGet = tx.get;
      // Hold once per attempt, after the first batch of reads has been issued.
      tx.get = async ref => { const result = await originalGet(ref); await Promise.resolve(); await hold(); return result; };
      const result = await callback(tx);
      const stale = [...read].some(([key, version]) => (this.versions.get(key) ?? 0) !== version);
      if (stale) continue;
      for (const write of writes) {
        if (write.mode === 'create' && this.rows.has(write.path)) throw new Error(`already exists: ${write.path}`);
        if (write.mode === 'update' && !this.rows.has(write.path)) throw new Error(`missing: ${write.path}`);
      }
      for (const write of writes) {
        if (write.mode === 'delete') {
          this.rows.delete(write.path);
          this.bump(write.path);
          this.bump(`#${write.path.split('/')[0]}`);
        } else {
          this.write(write.path, write.mode === 'update' || write.mode === 'merge' ? { ...this.rows.get(write.path), ...write.row } : write.row);
        }
      }
      this.commits++;
      return result;
    }
    throw new Error('memory firestore: too much contention');
  }
}
