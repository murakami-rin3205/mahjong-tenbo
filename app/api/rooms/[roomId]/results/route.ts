// たまった成績を読む
import { errorResponse, json } from "@/lib/api";
import { getRoom, isRoomId, listResults } from "@/lib/store";

export async function GET(_req: Request, ctx: { params: Promise<{ roomId: string }> }): Promise<Response> {
  try {
    const { roomId } = await ctx.params;
    if (!isRoomId(roomId)) return json({ error: "部屋が見つかりません。" }, 404);
    const room = await getRoom(roomId);
    if (!room) return json({ error: "部屋が見つかりません。" }, 404);
    const results = await listResults(roomId);
    return json({ rev: room.resultsRev, results });
  } catch (err) {
    return errorResponse(err);
  }
}
