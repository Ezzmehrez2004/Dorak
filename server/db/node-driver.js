// SQLite through Node itself: for development, the tests, or a plain server.
import { DatabaseSync } from "node:sqlite";

export function nodeDriver(file = ":memory:") {
  const db = new DatabaseSync(file);
  if (file !== ":memory:") db.exec("PRAGMA journal_mode = WAL");
  return {
    all: (text, values) => db.prepare(text).all(...values),
    script: (text) => db.exec(text),
    async transaction(work) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = await work();
        db.exec("COMMIT");
        return result;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
  };
}
