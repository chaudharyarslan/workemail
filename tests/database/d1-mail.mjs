export function d1MailBinding(db) {
  const wrap = (query, values = []) => ({
    bind(...args) { return wrap(query, args); },
    async first() { return db.prepare(query).get(...values) ?? null; },
    async all() { return { results: db.prepare(query).all(...values) }; },
    async run() {
      db.prepare(query).run(...values);
      return { success: true, meta: { changes: db.prepare("SELECT changes() AS count").get().count } };
    },
  });
  return {
    prepare: query => wrap(query),
    async batch(statements) {
      db.exec("BEGIN");
      try {
        const result = [];
        for (const statement of statements) result.push(await statement.run());
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

export function memoryBucket() {
  const objects = new Map();
  return {
    objects,
    async put(key, value) {
      objects.set(key, value instanceof Uint8Array ? value.slice() : new Uint8Array(value));
      return { key };
    },
    async head(key) { return objects.has(key) ? { key } : null; },
    async get(key) {
      const value = objects.get(key);
      return value ? {
        arrayBuffer: async () => value.slice().buffer,
        text: async () => new TextDecoder().decode(value),
      } : null;
    },
    async delete(key) { objects.delete(key); },
  };
}
