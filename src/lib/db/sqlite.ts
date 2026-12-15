import "server-only";
import { DatabaseSync, type StatementSync } from "node:sqlite";

/**
 * Node.js 組み込みの SQLite（node:sqlite）を、Drizzle の better-sqlite3 ドライバが使う
 * 最小限の API に合わせるラッパー。
 *
 * better-sqlite3 は Windows で Node.js のバージョンに合う部品が無いと、Python と
 * Visual Studio を使った組み立てが必要になり、セットアップが失敗する。
 * node:sqlite は Node.js 本体に入っているため、追加のインストールが要らない。
 */

type Param = null | number | bigint | string | Uint8Array;

class Statement {
  constructor(
    private readonly stmt: StatementSync,
    private readonly arrays = false,
  ) {}

  private withMode<T>(fn: () => T): T {
    this.stmt.setReturnArrays(this.arrays);
    return fn();
  }

  run(...params: Param[]) {
    const r = this.stmt.run(...params);
    return { changes: Number(r.changes), lastInsertRowid: r.lastInsertRowid };
  }

  all(...params: Param[]) {
    return this.withMode(() => this.stmt.all(...params));
  }

  get(...params: Param[]) {
    return this.withMode(() => this.stmt.get(...params));
  }

  /** 行を配列で返すモード（Drizzle が select の結果に使う） */
  raw() {
    return new Statement(this.stmt, true);
  }
}

type TxFn<A extends unknown[], R> = ((...args: A) => R) & {
  deferred: (...args: A) => R;
  immediate: (...args: A) => R;
  exclusive: (...args: A) => R;
};

export class SqliteDatabase {
  readonly db: DatabaseSync;
  private depth = 0;

  constructor(file: string) {
    this.db = new DatabaseSync(file);
  }

  prepare(sql: string) {
    return new Statement(this.db.prepare(sql));
  }

  exec(sql: string) {
    this.db.exec(sql);
  }

  /** better-sqlite3 の pragma() 相当。simple のときは最初の列の値を返す */
  pragma(source: string, opts?: { simple?: boolean }) {
    const stmt = this.db.prepare(`PRAGMA ${source}`);
    if (opts?.simple) {
      const row = stmt.get() as Record<string, unknown> | undefined;
      return row ? Object.values(row)[0] : undefined;
    }
    return stmt.all();
  }

  /** better-sqlite3 の transaction() 相当（入れ子は SAVEPOINT で処理） */
  transaction<A extends unknown[], R>(fn: (...args: A) => R): TxFn<A, R> {
    const run = (mode: "DEFERRED" | "IMMEDIATE" | "EXCLUSIVE") => (...args: A): R => {
      const nested = this.depth > 0;
      const sp = `sp_${this.depth}`;
      this.db.exec(nested ? `SAVEPOINT ${sp}` : `BEGIN ${mode}`);
      this.depth++;
      try {
        const result = fn(...args);
        this.depth--;
        this.db.exec(nested ? `RELEASE ${sp}` : "COMMIT");
        return result;
      } catch (e) {
        this.depth--;
        this.db.exec(nested ? `ROLLBACK TO ${sp}; RELEASE ${sp}` : "ROLLBACK");
        throw e;
      }
    };
    const tx = run("DEFERRED") as TxFn<A, R>;
    tx.deferred = run("DEFERRED");
    tx.immediate = run("IMMEDIATE");
    tx.exclusive = run("EXCLUSIVE");
    return tx;
  }

  /** 起動中でも安全に、WAL の内容も含めて1ファイルにコピーする */
  backupTo(dest: string) {
    this.db.prepare("VACUUM INTO ?").run(dest);
  }
}
