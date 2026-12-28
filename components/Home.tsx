"use client";
// トップページ（部屋を作る／最近開いた部屋）。
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { fmtDate } from "@/lib/format";

interface Recent {
  id: string;
  name: string;
  at: number;
}

export function Home() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [recent, setRecent] = useState<Recent[]>([]);

  useEffect(() => {
    try {
      const list = JSON.parse(window.localStorage.getItem("mj:rooms") ?? "[]") as Recent[];
      setRecent(list.filter((r) => /^[a-z0-9]{8,24}$/.test(r.id)));
    } catch {
      /* 何もしない */
    }
  }, []);

  const create = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/rooms", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name.trim() || "麻雀部屋" }),
      });
      const data = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!res.ok || !data.id) {
        setError(data.error ?? "部屋を作れませんでした。もう一度お試しください。");
        setBusy(false);
        return;
      }
      router.push(`/r/${data.id}`);
    } catch {
      setError("通信できませんでした。電波の状態を確かめて、もう一度お試しください。");
      setBusy(false);
    }
  };

  return (
    <main className="home">
      <div className="home-hero">
        <span className="brand-mark large" aria-hidden="true">
          中
        </span>
        <h1>点棒ノート</h1>
        <p className="home-lead">
          麻雀の点棒のやり取りと成績を、仲間みんなで同じ画面で見られるアプリです。
          <br />
          部屋を作って URL を送るだけ。登録やログインは要りません。
        </p>
      </div>

      <section className="card">
        <h2 className="card-title big">部屋を作る</h2>
        <form
          className="add-inline"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <input
            className="input"
            value={name}
            maxLength={30}
            placeholder="部屋の名前（例：土曜の麻雀会）"
            aria-label="部屋の名前"
            onChange={(e) => setName(e.target.value)}
          />
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? "作成中…" : "作る"}
          </button>
        </form>
        {error ? <p className="form-error">{error}</p> : null}
        <p className="muted small">作ったあとに出る URL を、いっしょに打つ人へ送ってください。URL を知っている人だけが開けます。</p>
      </section>

      {recent.length > 0 ? (
        <section className="card">
          <h2 className="card-title">最近開いた部屋（この端末）</h2>
          <ul className="recent">
            {recent.map((r) => (
              <li key={r.id}>
                <Link href={`/r/${r.id}`}>
                  <span className="recent-name">{r.name}</span>
                  <span className="muted small">{fmtDate(r.at)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="card">
        <h2 className="card-title">できること</h2>
        <ul className="features">
          <li>
            <b>対局中の点棒のやり取り</b>
            リーチ・ツモ・ロン・流局・本場・供託・チョンボ・自由な受け渡し。入力すると全員の画面に反映されます。
          </li>
          <li>
            <b>点数計算</b>
            翻と符を選ぶだけで、払う点数を自動で計算します。符の数え方と早見表つき。4人麻雀・3人麻雀の両方に対応。
          </li>
          <li>
            <b>成績の蓄積と並べ替え</b>
            対局が終わるたびに順位と成績がたまり、合計・平均順位・トップ率などで並べ替えできます。
          </li>
          <li>
            <b>対局者の登録</b>
            名前・あだ名・メモ・目印の色を登録して、席順を決めて対局を始められます。
          </li>
        </ul>
      </section>
    </main>
  );
}
