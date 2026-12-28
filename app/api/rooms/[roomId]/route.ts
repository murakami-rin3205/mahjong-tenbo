// 部屋の状態を読む（GET）／操作を1つ送る（POST）
import { errorResponse, isSameOrigin, json, readBody } from "@/lib/api";
import { ConflictError } from "@/lib/room";
import { dispatch, getRoom, getRoomIfChanged, isRoomId } from "@/lib/store";
import type { Action } from "@/lib/types";

const NOT_FOUND = "部屋が見つかりません。URL をもう一度確かめてください。";

export async function GET(req: Request, ctx: { params: Promise<{ roomId: string }> }): Promise<Response> {
  try {
    const { roomId } = await ctx.params;
    if (!isRoomId(roomId)) return json({ error: NOT_FOUND }, 404);
    // 画面が持っている版と同じなら、中身は送らない（通信量を減らす）
    const v = Number(new URL(req.url).searchParams.get("v") ?? "");
    if (Number.isInteger(v) && v > 0) {
      const found = await getRoomIfChanged(roomId, v);
      if (!found) return json({ error: NOT_FOUND }, 404);
      return json(found.room ? { room: found.room } : { unchanged: true });
    }
    const room = await getRoom(roomId);
    if (!room) return json({ error: NOT_FOUND }, 404);
    return json({ room });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ roomId: string }> }): Promise<Response> {
  const { roomId } = await ctx.params;
  try {
    if (!isSameOrigin(req)) return json({ error: "このページからの操作ではありません。" }, 403);
    if (!isRoomId(roomId)) return json({ error: NOT_FOUND }, 404);
    const body = (await readBody(req)) as { action?: unknown };
    const action = body?.action;
    if (!action || typeof action !== "object" || typeof (action as { type?: unknown }).type !== "string") {
      return json({ error: "操作の内容が正しくありません。" }, 400);
    }
    const room = await dispatch(roomId, action as Action);
    if (!room) return json({ error: NOT_FOUND }, 404);
    return json({ room });
  } catch (err) {
    if (err instanceof ConflictError) {
      // ほかの人の操作と重なった時は、最新の状態も一緒に返す
      const room = await getRoom(roomId).catch(() => null);
      return errorResponse(err, room ? { room } : {});
    }
    return errorResponse(err);
  }
}
