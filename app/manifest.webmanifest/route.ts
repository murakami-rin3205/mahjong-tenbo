// トップページ用（ホーム画面に追加すると、トップページが開く）。
import { MANIFEST_HEADERS, webManifest } from "@/lib/manifest";

export const dynamic = "force-static";

export function GET() {
  return new Response(JSON.stringify(webManifest("/")), { headers: MANIFEST_HEADERS });
}
