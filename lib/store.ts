// 点数データの保存（サーバー側だけで使う）。
//  ・公開サイト：環境変数 DATABASE_URL（Vercel の Storage で作った Neon の Postgres）に保存
//  ・手元：DATABASE_URL が空なら、PC 内のファイル（.data フォルダ）に保存
import fs from "node:fs/promises";
import path from "node:path";
import { randomInt } from "node:crypto";
import type { Action, GameResult, Room } from "./types.ts";
import { ActionError, applyAction, newRoom } from "./room.ts";
import type { ResultOp } from "./room.ts";

export class StoreNotConfiguredError extends Error {
  constructor() {
    super("保存先（DATABASE_URL）が設定されていません。");
  }
}

const ID_CHARS = "abcdefghjkmnpqrstuvwxyz23456789"; // 見間違えやすい文字（0 o 1 l i）は使わない

export function randomId(length: number): string {
  let s = "";
  for (let i = 0; i < length; i++) s += ID_CHARS[randomInt(ID_CHARS.length)];
  return s;
}

/** 部屋の ID として正しい形か（ファイル名にも使うので、英数字だけに限る） */
export function isRoomId(id: unknown): id is string {
  return typeof id === "string" && /^[a-z0-9]{8,24}$/.test(id);
}

interface Driver {
  createRoom(room: Room): Promise<void>;
  getRoom(id: string): Promise<Room | null>;
  /** 版が version と同じなら中身は読まない（数秒おきの確認を軽くする）。部屋が無ければ null */
  getRoomIfChanged(id: string, version: number): Promise<{ room: Room | null } | null>;
  listResults(roomId: string): Promise<GameResult[]>;
  /** 部屋を読み、fn で変えて、保存する。途中でほかの保存が割り込まないようにする */
  mutate(id: string, fn: (room: Room) => { room: Room; resultOps: ResultOp[]; changed: boolean }): Promise<Room | null>;
}

function databaseUrl(): string {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
}

export function storeMode(): "postgres" | "local" | "none" {
  if (databaseUrl()) return "postgres";
  if (process.env.VERCEL) return "none"; // 公開環境では、ファイル保存は使わない（消えてしまうため）
  return "local";
}

// ── Postgres ───────────────────────────────────────────────────────

const SCHEMA_SQL = `
create table if not exists mj_rooms (
  id text primary key,
  version integer not null,
  state jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists mj_results (
  room_id text not null,
  id text not null,
  finished_at bigint not null,
  data jsonb not null,
  primary key (room_id, id)
);
create index if not exists mj_results_room_idx on mj_results (room_id, finished_at);
`;

async function createPostgresDriver(): Promise<Driver> {
  const { Pool } = await import("pg");
  const url = new URL(databaseUrl());
  url.searchParams.delete("sslmode"); // 暗号化の設定は下の ssl で決める
  const isLocalHost = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
  const pool = new Pool({
    connectionString: url.toString(),
    max: 3,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 8_000,
    // 公開サイトでは通信を暗号化し、接続先の証明書も確かめる
    ssl: isLocalHost ? false : { rejectUnauthorized: true },
  });
  // 待機中の接続が切れても止めない（次の問い合わせでつなぎ直す）
  pool.on("error", (err) => console.error("[store] pool error:", err.message));
  await pool.query(SCHEMA_SQL);

  return {
    async createRoom(room) {
      await pool.query(`insert into mj_rooms (id, version, state) values ($1, $2, $3)`, [
        room.id,
        room.version,
        JSON.stringify(room),
      ]);
    },
    async getRoom(id) {
      const r = await pool.query(`select state from mj_rooms where id = $1`, [id]);
      return r.rows[0] ? (r.rows[0].state as Room) : null;
    },
    async getRoomIfChanged(id, version) {
      const r = await pool.query(
        `select case when version = $2 then null else state end as state from mj_rooms where id = $1`,
        [id, version],
      );
      return r.rows[0] ? { room: (r.rows[0].state as Room | null) ?? null } : null;
    },
    async listResults(roomId) {
      const r = await pool.query(`select data from mj_results where room_id = $1 order by finished_at, id`, [roomId]);
      return r.rows.map((row) => row.data as GameResult);
    },
    async mutate(id, fn) {
      const client = await pool.connect();
      try {
        await client.query("begin");
        // この部屋の行に鍵をかけて、同時の操作を1つずつ順番に処理する
        const cur = await client.query(`select state from mj_rooms where id = $1 for update`, [id]);
        if (!cur.rows[0]) {
          await client.query("rollback");
          return null;
        }
        const out = fn(cur.rows[0].state as Room);
        if (!out.changed) {
          await client.query("rollback");
          return out.room;
        }
        out.room.version += 1;
        for (const op of out.resultOps) {
          if (op.type === "put") {
            await client.query(
              `insert into mj_results (room_id, id, finished_at, data) values ($1, $2, $3, $4)
               on conflict (room_id, id) do update set finished_at = excluded.finished_at, data = excluded.data`,
              [id, op.result.id, op.result.at, JSON.stringify(op.result)],
            );
          } else {
            const r = await client.query(
              `update mj_results set data = data || $3::jsonb where room_id = $1 and id = $2`,
              [id, op.id, JSON.stringify(op.patch)],
            );
            if (!r.rowCount) throw new ActionError("成績が見つかりません。");
          }
        }
        await client.query(`update mj_rooms set state = $2, version = $3, updated_at = now() where id = $1`, [
          id,
          JSON.stringify(out.room),
          out.room.version,
        ]);
        await client.query("commit");
        return out.room;
      } catch (err) {
        await client.query("rollback").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
  };
}

// ── PC 内のファイル（手元の確認用）──────────────────────────────────

async function createLocalDriver(): Promise<Driver> {
  const dir = path.join(process.cwd(), ".data");
  await fs.mkdir(path.join(dir, "rooms"), { recursive: true });
  await fs.mkdir(path.join(dir, "results"), { recursive: true });
  const roomFile = (id: string) => path.join(dir, "rooms", `${id}.json`);
  const resultsFile = (id: string) => path.join(dir, "results", `${id}.json`);

  async function readJson<T>(file: string): Promise<T | null> {
    try {
      return JSON.parse(await fs.readFile(file, "utf8")) as T;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
  }
  async function writeJson(file: string, data: unknown): Promise<void> {
    const tmp = `${file}.${randomId(6)}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data), "utf8");
    await fs.rename(tmp, file);
  }

  // 1つずつ順番に処理する
  let queue: Promise<unknown> = Promise.resolve();
  function serial<T>(task: () => Promise<T>): Promise<T> {
    const next = queue.then(task, task);
    queue = next.catch(() => {});
    return next;
  }

  return {
    createRoom: (room) => serial(() => writeJson(roomFile(room.id), room)),
    getRoom: (id) => readJson<Room>(roomFile(id)),
    getRoomIfChanged: async (id, version) => {
      const room = await readJson<Room>(roomFile(id));
      return room ? { room: room.version === version ? null : room } : null;
    },
    listResults: async (roomId) => (await readJson<GameResult[]>(resultsFile(roomId))) ?? [],
    mutate: (id, fn) =>
      serial(async () => {
        const cur = await readJson<Room>(roomFile(id));
        if (!cur) return null;
        const out = fn(cur);
        if (!out.changed) return out.room;
        out.room.version += 1;
        if (out.resultOps.length > 0) {
          const results = (await readJson<GameResult[]>(resultsFile(id))) ?? [];
          for (const op of out.resultOps) {
            if (op.type === "put") {
              const i = results.findIndex((r) => r.id === op.result.id);
              if (i >= 0) results[i] = op.result;
              else results.push(op.result);
            } else {
              const target = results.find((r) => r.id === op.id);
              if (!target) throw new ActionError("成績が見つかりません。");
              Object.assign(target, op.patch);
            }
          }
          results.sort((a, b) => a.at - b.at);
          await writeJson(resultsFile(id), results);
        }
        await writeJson(roomFile(id), out.room);
        return out.room;
      }),
  };
}

// ── 入口 ───────────────────────────────────────────────────────────

const holder = globalThis as unknown as { __mjStore?: Promise<Driver> };

function driver(): Promise<Driver> {
  if (!holder.__mjStore) {
    const mode = storeMode();
    if (mode === "none") return Promise.reject(new StoreNotConfiguredError());
    const p = mode === "postgres" ? createPostgresDriver() : createLocalDriver();
    holder.__mjStore = p;
    // つなげなかった時は、次の呼び出しでもう一度試す
    p.catch(() => {
      if (holder.__mjStore === p) holder.__mjStore = undefined;
    });
  }
  return holder.__mjStore;
}

export async function createRoom(name: string): Promise<Room> {
  const d = await driver();
  const room = newRoom(randomId(12), name, Date.now());
  await d.createRoom(room);
  return room;
}

export async function getRoom(id: string): Promise<Room | null> {
  return (await driver()).getRoom(id);
}

/** 画面が持っている版から変わっていれば部屋を返す。変わっていなければ room は null。部屋が無ければ null */
export async function getRoomIfChanged(id: string, version: number): Promise<{ room: Room | null } | null> {
  return (await driver()).getRoomIfChanged(id, version);
}

export async function listResults(roomId: string): Promise<GameResult[]> {
  return (await driver()).listResults(roomId);
}

/** 操作を1つ当てはめて保存する。部屋が無ければ null */
export async function dispatch(roomId: string, action: Action): Promise<Room | null> {
  const d = await driver();
  return d.mutate(roomId, (room) => applyAction(room, action, { now: Date.now(), newId: () => randomId(10) }));
}
