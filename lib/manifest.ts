// ホーム画面に追加した時の設定（アプリの名前・アイコン・開くページ）。
// 部屋のページから追加した時は、アイコンを押すとその部屋が直接開くようにする。

export function webManifest(startUrl: string) {
  return {
    id: startUrl,
    name: "点棒ノート",
    short_name: "点棒ノート",
    description: "麻雀の点棒のやり取りと成績を、URL を知っている仲間と同じ画面で確認できるアプリです。",
    lang: "ja",
    start_url: startUrl,
    scope: "/",
    display: "standalone",
    background_color: "#17181A",
    theme_color: "#17181A",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}

export const MANIFEST_HEADERS = {
  "content-type": "application/manifest+json; charset=utf-8",
  "cache-control": "public, max-age=3600",
};
