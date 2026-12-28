"use client";
// 部屋の状態をサーバーと同期する。
//  ・数秒おきに最新の状態を取りにいく（ほかの人の操作が自動で反映される）
//  ・操作はサーバーに送り、返ってきた状態で画面を更新する
import { useCallback, useEffect, useRef, useState } from "react";
import type { Action, GameResult, Room } from "@/lib/types";

const POLL_MS = 2500;

export type RoomStatus = "loading" | "ok" | "notfound" | "error";

export interface RoomApi {
  room: Room | null;
  results: GameResult[];
  resultsLoaded: boolean;
  status: RoomStatus;
  /** 送信中（ボタンの二度押しを防ぐ） */
  pending: boolean;
  /** 通信できていない */
  offline: boolean;
  /** 操作を送る。成功したら true。失敗の理由は notify に渡る */
  dispatch: (action: Action) => Promise<boolean>;
}

export function useRoom(roomId: string, notify: (message: string, kind?: "info" | "error") => void): RoomApi {
  const [room, setRoom] = useState<Room | null>(null);
  const [results, setResults] = useState<GameResult[]>([]);
  const [resultsLoaded, setResultsLoaded] = useState(false);
  const [status, setStatus] = useState<RoomStatus>("loading");
  const [pending, setPending] = useState(false);
  const [offline, setOffline] = useState(false);

  const roomRef = useRef<Room | null>(null);
  const busyRef = useRef(false);
  const resultsRevRef = useRef(-1);
  const notifyRef = useRef(notify);
  notifyRef.current = notify;

  /** 新しい版の時だけ画面に反映する（遅れて届いた古い返事で上書きしない） */
  const accept = useCallback((next: Room) => {
    const cur = roomRef.current;
    if (cur && next.version < cur.version) return;
    roomRef.current = next;
    setRoom(next);
    setStatus("ok");
  }, []);

  const poll = useCallback(async () => {
    if (busyRef.current) return;
    try {
      const v = roomRef.current?.version;
      const res = await fetch(`/api/rooms/${roomId}${v ? `?v=${v}` : ""}`, { cache: "no-store" });
      if (res.status === 404) {
        setStatus("notfound");
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { room?: Room; unchanged?: boolean };
      if (data.room && !busyRef.current) accept(data.room);
      setOffline(false);
    } catch {
      setOffline(true);
      setStatus((s) => (s === "loading" ? "error" : s));
    }
  }, [roomId, accept]);

  // 定期的に最新を取りにいく（画面を見ていない間は休む）
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const loop = async () => {
      if (stopped) return;
      if (document.visibilityState === "visible") await poll();
      if (!stopped) timer = setTimeout(loop, POLL_MS);
    };
    void loop();
    const onVisible = () => {
      if (document.visibilityState === "visible") void poll();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onVisible);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onVisible);
    };
  }, [poll]);

  // 成績が変わった時だけ、成績の一覧を取り直す
  const resultsRev = room?.resultsRev;
  useEffect(() => {
    if (resultsRev === undefined || resultsRev === resultsRevRef.current) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/rooms/${roomId}/results`, { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as { rev: number; results: GameResult[] };
        if (cancelled) return;
        resultsRevRef.current = data.rev;
        setResults(data.results);
        setResultsLoaded(true);
      } catch {
        if (!cancelled) notifyRef.current("成績を読み込めませんでした。通信の状態を確かめてください。", "error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [roomId, resultsRev]);

  const dispatch = useCallback(
    async (action: Action): Promise<boolean> => {
      if (busyRef.current) return false;
      busyRef.current = true;
      setPending(true);
      try {
        const res = await fetch(`/api/rooms/${roomId}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action }),
        });
        const data = (await res.json().catch(() => ({}))) as { room?: Room; error?: string };
        if (data.room) accept(data.room);
        if (!res.ok) {
          notifyRef.current(data.error ?? "操作できませんでした。もう一度お試しください。", "error");
          return false;
        }
        setOffline(false);
        return true;
      } catch {
        setOffline(true);
        notifyRef.current("通信できませんでした。電波の状態を確かめて、もう一度お試しください。", "error");
        return false;
      } finally {
        busyRef.current = false;
        setPending(false);
      }
    },
    [roomId, accept],
  );

  return { room, results, resultsLoaded, status, pending, offline, dispatch };
}
