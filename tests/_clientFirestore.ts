/**
 * In-memory stand-in for the Firestore web SDK calls the posts pages make
 * (through lib/firebase/db.ts and lib/posts.ts). It keeps the query rules
 * those pages rely on: equality, "in" and range filters, ordering that
 * leaves out documents without the ordered field (as Firestore does),
 * cursors and limits. A serverTimestamp() field is saved as the time of the
 * write, as Firestore does; setDoc's recorded calls keep what was sent.
 *
 *   vi.mock('firebase/firestore', async importOriginal =>
 *     (await import('./_clientFirestore')).firestoreStandIn(await importOriginal()));
 *
 * Call resetStandIn() before each test.
 */
import { vi } from 'vitest';

type Row = Record<string, unknown>;
type Ref = { name: string; id: string };
type Constraint =
  | { kind: 'where'; field: string; op: string; value: unknown }
  | { kind: 'orderBy'; field: string; dir: 'asc' | 'desc' }
  | { kind: 'limit'; n: number }
  | { kind: 'startAfter'; values: unknown[] };

const tables = new Map<string, Map<string, Row>>();
let ids = 0;

export const store = {
  table(name: string): Map<string, Row> {
    let rows = tables.get(name);
    if (!rows) tables.set(name, (rows = new Map()));
    return rows;
  },
};

/** setDoc and deleteDoc, so tests can see writes and make one fail. */
export const write = vi.fn();
export const remove = vi.fn();
/** A row as Firestore keeps it: serverTimestamp() becomes the time of the write. */
let asSaved = (row: Row) => row;

export function resetStandIn() {
  tables.clear();
  ids = 0;
  write.mockReset().mockImplementation(async (ref: Ref, row: Row) => { store.table(ref.name).set(ref.id, asSaved(row)); });
  remove.mockReset().mockImplementation(async (ref: Ref) => { store.table(ref.name).delete(ref.id); });
}

/** Rows written to one collection through setDoc. */
export const writesTo = (name: string) => write.mock.calls.filter(([ref]) => (ref as Ref).name === name).map(([, row]) => row as Row);

export function firestoreStandIn(real: typeof import('firebase/firestore')) {
  const plain = (value: unknown) => (value instanceof real.Timestamp ? value.toMillis() : value);
  const compare = (a: unknown, b: unknown) => {
    const [x, y] = [plain(a), plain(b)] as [number, number];
    return x === y ? 0 : x < y ? -1 : 1;
  };
  const serverTime = (v: unknown) => v instanceof real.FieldValue && v.isEqual(real.serverTimestamp());
  asSaved = row => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, serverTime(v) ? real.Timestamp.now() : v]));
  return {
    ...real,
    collection: (_db: unknown, name: string) => ({ name }),
    doc: (...args: unknown[]) => (args.length === 1
      ? { name: (args[0] as Ref).name, id: `new-${++ids}` }
      : { name: args[1] as string, id: args[2] as string }),
    getDoc: async (ref: Ref) => {
      const row = store.table(ref.name).get(ref.id);
      return { id: ref.id, exists: () => row !== undefined, data: () => row };
    },
    setDoc: write,
    addDoc: async (collection: { name: string }, row: Row) => {
      const id = `auto-${++ids}`;
      store.table(collection.name).set(id, asSaved(row));
      return { id };
    },
    deleteDoc: remove,
    updateDoc: async (ref: Ref, patch: Row) => {
      const rows = store.table(ref.name);
      rows.set(ref.id, { ...rows.get(ref.id), ...asSaved(patch) });
    },
    where: (field: string, op: string, value: unknown) => ({ kind: 'where', field, op, value }),
    orderBy: (field: string, dir: 'asc' | 'desc' = 'asc') => ({ kind: 'orderBy', field, dir }),
    limit: (n: number) => ({ kind: 'limit', n }),
    startAfter: (...values: unknown[]) => ({ kind: 'startAfter', values }),
    query: (collection: { name: string }, ...constraints: Constraint[]) => ({ name: collection.name, constraints }),
    getDocs: async ({ name, constraints }: { name: string; constraints: Constraint[] }) => {
      const value = (doc: { id: string; row: Row }, field: string) => (field === '__name__' ? doc.id : doc.row[field]);
      let docs = [...store.table(name)].map(([id, row]) => ({ id, row }));
      for (const c of constraints) {
        if (c.kind !== 'where') continue;
        docs = docs.filter(doc => {
          const v = value(doc, c.field);
          if (c.op === '==') return plain(v) === plain(c.value);
          if (c.op === 'in') return (c.value as unknown[]).some(x => plain(x) === plain(v));
          if (c.op === '>') return v != null && compare(v, c.value) > 0;
          throw new Error(`The stand-in does not support ${c.op}`);
        });
      }
      const orders = constraints.filter((c): c is Extract<Constraint, { kind: 'orderBy' }> => c.kind === 'orderBy');
      docs = docs.filter(doc => orders.every(o => doc.row[o.field] !== undefined));
      docs.sort((a, b) => {
        for (const o of orders) {
          const d = compare(value(a, o.field), value(b, o.field));
          if (d) return o.dir === 'desc' ? -d : d;
        }
        return 0;
      });
      const cursor = constraints.find((c): c is Extract<Constraint, { kind: 'startAfter' }> => c.kind === 'startAfter');
      if (cursor) {
        docs = docs.filter(doc => {
          for (const [n, o] of orders.entries()) {
            const d = compare(value(doc, o.field), cursor.values[n]) * (o.dir === 'desc' ? -1 : 1);
            if (d) return d > 0;
          }
          return false;
        });
      }
      const limit = constraints.find((c): c is Extract<Constraint, { kind: 'limit' }> => c.kind === 'limit');
      if (limit) docs = docs.slice(0, limit.n);
      return { docs: docs.map(doc => ({ id: doc.id, data: () => doc.row })) };
    },
  };
}
