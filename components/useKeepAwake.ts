"use client";
// 対局中、スマホの画面が自動で消えないようにする（対応しているブラウザーだけ）。
import { useCallback, useEffect, useState } from "react";

/** on＝画面を点けたままにしている／off＝していない／unsupported＝このブラウザーでは使えない */
export type AwakeState = "on" | "off" | "unsupported";

const KEY = "mj:awake";
/** 操作がこの時間ないと、点けたままにするのをやめる（置き忘れで電池を使い切らないため） */
const IDLE_MS = 30 * 60 * 1000;

/** 「対局中は画面を消さない」を、この端末に覚えておく（はじめは「する」） */
export function useKeepAwakeSetting(): [boolean, (on: boolean) => void] {
  const [enabled, setEnabled] = useState(true);
  useEffect(() => {
    try {
      setEnabled(window.localStorage.getItem(KEY) !== "0");
    } catch {
      /* 保存できない環境では「する」のまま */
    }
  }, []);
  const set = useCallback((on: boolean) => {
    setEnabled(on);
    try {
      window.localStorage.setItem(KEY, on ? "1" : "0");
    } catch {
      /* 何もしない */
    }
  }, []);
  return [enabled, set];
}

/**
 * active の間、画面を点けたままにする。
 * activity が変わるか画面に触れるたびに、30分の残り時間を数え直す。
 */
export function useKeepAwake(active: boolean, activity: unknown): AwakeState {
  const [state, setState] = useState<AwakeState>("off");
  const [idle, setIdle] = useState(false);

  useEffect(() => {
    if (!active) return;
    setIdle(false);
    let timer = window.setTimeout(() => setIdle(true), IDLE_MS);
    const touch = () => {
      setIdle(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setIdle(true), IDLE_MS);
    };
    window.addEventListener("pointerdown", touch, { passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerdown", touch);
    };
  }, [active, activity]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("wakeLock" in navigator)) {
      setState("unsupported");
      return;
    }
    if (!active || idle) {
      setState("off");
      return;
    }
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;

    const request = async () => {
      if (cancelled || lock || document.visibilityState !== "visible") return;
      try {
        const got = await navigator.wakeLock.request("screen");
        if (cancelled) {
          void got.release().catch(() => undefined);
          return;
        }
        lock = got;
        setState("on");
        // ほかのアプリに切り替えた時などは、ブラウザーが自動で解除する
        got.addEventListener("release", () => {
          if (lock === got) {
            lock = null;
            if (!cancelled) setState("off");
          }
        });
      } catch {
        // 省電力モードなどで断られた時は、何もしない（ふつうに画面が消える）
        if (!cancelled) setState("off");
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void request();
    };

    void request();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      const held = lock;
      lock = null;
      if (held) void held.release().catch(() => undefined);
    };
  }, [active, idle]);

  return state;
}
