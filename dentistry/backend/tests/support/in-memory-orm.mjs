import { randomUUID } from 'node:crypto';

/**
 * Doble en memoria del subconjunto del ORM de Prisma Next que usan los
 * repositorios: `where` con objeto o con callback (eq, neq, in, lt, lte, gt,
 * gte, isNull), `first`, `all`, `orderBy`, `take`, `update` y `create`.
 * Las consultas no generan SQL: para eso están los tests con PGlite.
 */
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const value = (v) => (v instanceof Date ? v.getTime() : v);

function fieldAccessor(field) {
  const read = (row) => value(row[field]);
  return {
    eq: (v) => (row) => read(row) === value(v),
    neq: (v) => (row) => read(row) !== value(v),
    in: (vs) => (row) => vs.map(value).includes(read(row)),
    lt: (v) => (row) => read(row) < value(v),
    lte: (v) => (row) => read(row) <= value(v),
    gt: (v) => (row) => read(row) > value(v),
    gte: (v) => (row) => read(row) >= value(v),
    isNull: () => (row) => row[field] === null || row[field] === undefined,
    asc: () => (a, b) => compare(read(a), read(b)),
    desc: () => (a, b) => compare(read(b), read(a)),
  };
}
const accessor = new Proxy({}, { get: (_target, field) => fieldAccessor(field) });

function toPredicate(filter) {
  if (typeof filter === 'function') return filter(accessor);
  return (row) =>
    Object.entries(filter).every(([key, expected]) =>
      expected === null ? row[key] === null || row[key] === undefined : value(row[key]) === value(expected),
    );
}

/**
 * Colección sobre un array o Map de filas (por referencia: ve las escrituras).
 * `defaults` completa las filas creadas.
 */
export function collection(store, defaults = () => ({})) {
  const rows = () => (store instanceof Map ? [...store.values()] : store);
  const build = (predicates = [], order = [], limit = Infinity) => {
    const matching = () => {
      const found = rows().filter((row) => predicates.every((p) => p(row)));
      if (order.length) found.sort((a, b) => order.reduce((r, cmp) => r || cmp(a, b), 0));
      return found.slice(0, limit);
    };
    return {
      where: (filter) => build([...predicates, toPredicate(filter)], order, limit),
      orderBy: (selection) => {
        const items = (Array.isArray(selection) ? selection : [selection]).map((fn) => fn(accessor));
        return build(predicates, items, limit);
      },
      take: (n) => build(predicates, order, n),
      async all() {
        return matching().map((row) => ({ ...row }));
      },
      async first(filter) {
        const scoped = filter ? build([...predicates, toPredicate(filter)], order, limit) : null;
        const [row] = scoped ? await scoped.all() : await this.all();
        return row ?? null;
      },
      async update(data) {
        let last = null;
        for (const row of matching()) {
          Object.assign(row, data, { updatedAt: new Date() });
          last = { ...row };
        }
        return last;
      },
      async create(data) {
        const now = new Date();
        const row = { id: randomUUID(), createdAt: now, updatedAt: now, ...defaults(), ...data };
        if (store instanceof Map) store.set(row.id, row);
        else store.push(row);
        return { ...row };
      },
    };
  };
  return build();
}

/**
 * `transaction` + `execute` con `pg_advisory_xact_lock` simulado: una clave
 * bloqueada espera a que termine la transacción que la tiene, como en
 * PostgreSQL. `locks` registra las claves pedidas.
 */
export function withTransactions(client) {
  const held = new Map();
  const locks = [];
  const transaction = async (work) => {
    const mine = [];
    const tx = {
      ...client,
      async execute(plan) {
        const key = plan?.ast?.parts?.find((part) => part?.kind === 'param-ref')?.value;
        if (/pg_advisory_xact_lock/.test(plan?.ast?.parts?.[0] ?? '') && key !== undefined) {
          locks.push(key);
          if (!mine.includes(key)) {
            while (held.has(key)) await held.get(key).promise;
            let release;
            const promise = new Promise((resolve) => (release = resolve));
            held.set(key, { promise, release });
            mine.push(key);
          }
        }
        return [{ locked: '' }];
      },
    };
    try {
      return await work(tx);
    } finally {
      for (const key of mine) {
        const entry = held.get(key);
        held.delete(key);
        entry.release();
      }
    }
  };
  return Object.assign(client, { transaction, locks });
}
