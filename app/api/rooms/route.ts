// 部屋を作る
import { allowCreate, errorResponse, isSameOrigin, json, readBody } from "@/lib/api";
import { createRoom } from "@/lib/store";

export async function POST(req: Request): Promise<Response> {
  try {
    if (!isSameOrigin(req)) return json({ error: "このページからの操作ではありません。" }, 403);
    if (!allowCreate(req)) return json({ error: "部屋を作りすぎています。しばらく待ってからお試しください。" }, 429);
    const body = (await readBody(req, 2000)) as { name?: unknown };
    const room = await createRoom(typeof body?.name === "string" ? body.name : "");
    return json({ id: room.id });
  } catch (err) {
    return errorResponse(err);
  }
}
