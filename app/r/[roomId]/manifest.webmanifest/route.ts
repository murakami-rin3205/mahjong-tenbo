// 部屋のページ用（ホーム画面に追加すると、その部屋が直接開く）。
import { MANIFEST_HEADERS, webManifest } from "@/lib/manifest";

export async function GET(_req: Request, { params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params;
  if (!/^[a-z0-9]{8,24}$/.test(roomId)) return new Response("Not found", { status: 404 });
  return new Response(JSON.stringify(webManifest(`/r/${roomId}`)), { headers: MANIFEST_HEADERS });
}
