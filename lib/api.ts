// API の共通部品（サーバー側だけで使う）。
import { ActionError, ConflictError } from "./room.ts";
import { StoreNotConfiguredError } from "./store.ts";

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

/** ほかのサイトから送られた書き込みを受け付けない */
export function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true; // ブラウザ以外（同じサイト内の読み込みなど）
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** 本文を JSON として読む（大きすぎるものは受け付けない） */
export async function readBody(req: Request, maxBytes = 20_000): Promise<unknown> {
  const text = await req.text();
  if (text.length > maxBytes) throw new ActionError("送信された内容が大きすぎます。");
  try {
    return JSON.parse(text);
  } catch {
    throw new ActionError("送信された内容を読み取れませんでした。");
  }
}

/** エラーを、利用者に見せる文と状態コードにする */
export function errorResponse(err: unknown, extra: Record<string, unknown> = {}): Response {
  if (err instanceof ConflictError) return json({ error: err.message, conflict: true, ...extra }, 409);
  if (err instanceof ActionError) return json({ error: err.message, ...extra }, 400);
  if (err instanceof StoreNotConfiguredError) {
    return json({ error: "保存先がまだ設定されていません。管理者に連絡してください。" }, 503);
  }
  console.error("[api]", err);
  return json({ error: "サーバーで問題が起きました。少し待ってからもう一度お試しください。" }, 500);
}

// 部屋の作りすぎを防ぐ（同じ接続元から10分に10部屋まで）
const created = new Map<string, number[]>();

export function allowCreate(req: Request): boolean {
  const ip = (req.headers.get("x-forwarded-for") ?? "local").split(",")[0].trim();
  const now = Date.now();
  const recent = (created.get(ip) ?? []).filter((t) => now - t < 600_000);
  if (recent.length >= 10) {
    created.set(ip, recent);
    return false;
  }
  recent.push(now);
  created.set(ip, recent);
  if (created.size > 5000) created.clear();
  return true;
}
