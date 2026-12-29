"use client";
// 部屋の画面全体（ヘッダー・タブ・お知らせ）。
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { CalcTab } from "./CalcTab";
import { GameSetup } from "./GameSetup";
import { GameTable } from "./GameTable";
import { PlayersTab } from "./PlayersTab";
import { ResultsTab } from "./ResultsTab";
import { SettingsTab, SharePanel } from "./SettingsTab";
import { Modal } from "./ui";
import { useKeepAwake, useKeepAwakeSetting } from "./useKeepAwake";
import { useStopBgmAfterRiichi } from "./useRiichiBgm";
import { useRiichiSoundSetting } from "./useRiichiSound";
import { useRoom } from "./useRoom";

type Tab = "game" | "results" | "players" | "calc" | "settings";

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "game", label: "対局", icon: "M4 5h16v14H4zM9 5v14M15 5v14" },
  { id: "results", label: "成績", icon: "M5 20V10M12 20V4M19 20v-7" },
  { id: "players", label: "対局者", icon: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 3.6-6 8-6s8 2 8 6" },
  { id: "calc", label: "点数計算", icon: "M6 3h12v18H6zM9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01" },
  { id: "settings", label: "設定", icon: "M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M6 14v6" },
];

interface Toast {
  id: number;
  message: string;
  kind: "info" | "error";
}

/** 最近開いた部屋として、この端末に覚えておく */
function rememberRoom(id: string, name: string) {
  try {
    const key = "mj:rooms";
    const list = JSON.parse(window.localStorage.getItem(key) ?? "[]") as { id: string; name: string; at: number }[];
    const next = [{ id, name, at: Date.now() }, ...list.filter((r) => r.id !== id)].slice(0, 10);
    window.localStorage.setItem(key, JSON.stringify(next));
  } catch {
    /* 保存できない環境では何もしない */
  }
}

export function RoomApp({ roomId }: { roomId: string }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);
  const notify = useCallback((message: string, kind: "info" | "error" = "info") => {
    const id = nextId.current++;
    setToasts((t) => [...t.slice(-2), { id, message, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === "error" ? 6000 : 3000);
  }, []);

  const api = useRoom(roomId, notify);
  const { room, results, status } = api;
  const [tab, setTab] = useState<Tab>("game");
  const [sharing, setSharing] = useState(false);

  // 対局中は、スマホの画面が自動で消えないようにする（この端末の設定で切れる）
  const [keepAwake, setKeepAwake] = useKeepAwakeSetting();
  const awake = useKeepAwake(keepAwake && Boolean(room?.game), room?.game?.seq);
  // リーチした時の効果音と声（この端末の設定）
  const [riichiVoice, setRiichiVoice] = useRiichiSoundSetting();
  // リーチ中の曲は、リーチしている人がいなくなったら止める（その局が終わった時・取り消した時）
  useStopBgmAfterRiichi(room?.game?.riichi.some(Boolean) ?? false);

  // タブを URL の # に覚えておく（再読み込みしても同じ画面に戻る）
  useEffect(() => {
    const read = () => {
      const h = window.location.hash.slice(1) as Tab;
      setTab(TABS.some((t) => t.id === h) ? h : "game");
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const changeTab = (t: Tab) => {
    setTab(t);
    window.history.replaceState(null, "", t === "game" ? window.location.pathname : `#${t}`);
    window.scrollTo({ top: 0 });
  };

  const roomName = room?.name;
  useEffect(() => {
    if (roomName) {
      rememberRoom(roomId, roomName);
      document.title = `${roomName}｜点棒ノート`;
    }
  }, [roomId, roomName]);

  if (status === "notfound") {
    return (
      <main className="center-page">
        <h1>部屋が見つかりません</h1>
        <p>URL が途中で切れていないか、もう一度確かめてください。</p>
        <Link className="btn primary" href="/">
          トップへ戻る
        </Link>
      </main>
    );
  }
  if (!room) {
    return (
      <main className="center-page">
        {status === "error" ? (
          <>
            <h1>読み込めませんでした</h1>
            <p>通信の状態を確かめてください。つながり次第、自動で表示します。</p>
          </>
        ) : (
          <p className="muted">読み込んでいます…</p>
        )}
      </main>
    );
  }

  return (
    <div className="app">
      <header className="app-head">
        <Link href="/" className="brand" aria-label="トップへ">
          <span className="brand-mark" aria-hidden="true">
            中
          </span>
        </Link>
        <div className="head-title">
          <div className="head-name">{room.name}</div>
          <div className={`sync${api.offline ? " off" : ""}`} role="status">
            <span className="sync-dot" aria-hidden="true" />
            {api.offline ? "通信できていません" : api.pending ? "送信中…" : "全員の画面と同期中"}
          </div>
        </div>
        <button type="button" className="btn small on-dark" onClick={() => setSharing(true)}>
          共有
        </button>
      </header>

      <nav className="tabs" aria-label="画面の切り替え">
        {TABS.map((t) => (
          <button key={t.id} type="button" className={`tab${tab === t.id ? " on" : ""}`} aria-current={tab === t.id ? "page" : undefined} onClick={() => changeTab(t.id)}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path d={t.icon} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>{t.label}</span>
            {t.id === "game" && room.game ? <span className="live-dot" aria-label="対局中" /> : null}
          </button>
        ))}
      </nav>

      <main className="app-main">
        {tab === "game" ? (
          room.game ? (
            <GameTable key={room.game.id} room={room} game={room.game} api={api} awake={awake} riichiVoice={riichiVoice} />
          ) : (
            <GameSetup key={room.lastResultId ?? "setup"} room={room} results={results} api={api} notify={notify} />
          )
        ) : null}
        {tab === "results" ? <ResultsTab room={room} results={results} loaded={api.resultsLoaded} api={api} notify={notify} /> : null}
        {tab === "players" ? <PlayersTab room={room} results={results} api={api} riichiVoice={riichiVoice} /> : null}
        {tab === "calc" ? <CalcTab room={room} /> : null}
        {tab === "settings" ? <SettingsTab
            room={room}
            api={api}
            notify={notify}
            keepAwake={keepAwake}
            onKeepAwake={setKeepAwake}
            awake={awake}
            riichiVoice={riichiVoice}
            onRiichiVoice={setRiichiVoice}
          /> : null}
      </main>

      {sharing ? (
        <Modal title="この部屋を共有する" onClose={() => setSharing(false)}>
          <SharePanel notify={notify} roomName={room.name} />
        </Modal>
      ) : null}

      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            {t.message}
          </div>
        ))}
      </div>
    </div>
  );
}
