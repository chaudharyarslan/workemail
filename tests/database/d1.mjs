// Map only D1's prepared-statement interface. SQLite executes the generated SQL.
export function binding(db) {
  return {
    prepare(query) {
      const statement = db.prepare(query);
      statement.setReturnArrays(true);
      return {
        bind: (...args) => ({ raw: async () => statement.all(...args) }),
      };
    },
  };
}
