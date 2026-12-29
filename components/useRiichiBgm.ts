"use client";
// リーチ中に流す曲（この端末の設定と、流す仕組み）。
//
// 曲はアプリに入っていない。使う人が、この端末に持っている音楽のファイルを選ぶ。
// 選んだファイルはこの端末のブラウザーの中だけに置き、サーバーにもほかの人の端末にも送らない。
// 流れるのは、席の「リーチ」を押した端末だけ（スマホは、画面を押した時にしか音を出し始められないため）。
// 押した時に流し始め、リーチしている人がいなくなるまで（その局が終わるか、取り消されるまで）繰り返す。
import { useEffect, useSyncExternalStore } from "react";
import { BGM_DUCK, BGM_GAIN, DEFAULT_BGM, checkBgmFile, effectiveStart, normalizeBgmSetting, parseBgmSetting, songMimeType } from "@/lib/bgm";
import type { BgmSetting } from "@/lib/bgm";
import { sharedAudioContext } from "./useRiichiSound";

const KEY = "mj:riichi-bgm";
const DB_NAME = "mj-bgm";
const STORE = "songs";
const SONG_ID = "riichi";

export interface BgmSong {
  name: string;
  size: number;
  /** 曲の長さ（秒）。まだ分からない時は null */
  seconds: number | null;
  /** この端末に保存できたか（できなかった時は、ページを開き直すと選び直しになる） */
  kept: boolean;
}

/** いま流れているか。riichi＝リーチ中の曲として／test＝設定の画面の「試しに流す」 */
export type BgmPlaying = "riichi" | "test" | null;

export interface BgmState {
  setting: BgmSetting;
  song: BgmSong | null;
  /** 保存してあった曲を読み終えたか */
  ready: boolean;
  playing: BgmPlaying;
}

// ── 画面に知らせる仕組み（ページの中で1つだけ持つ） ─────────────────────────

const INITIAL: BgmState = { setting: DEFAULT_BGM, song: null, ready: false, playing: null };
let state: BgmState = INITIAL;
const listeners = new Set<() => void>();

function setState(patch: Partial<BgmState>): void {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

// ── 選んだ曲を、この端末のブラウザーの中に置いておく ───────────────────────

interface SavedSong {
  name: string;
  size: number;
  blob: Blob;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("blocked"));
  });
}

async function withStore<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

// ── 流す仕組み ──────────────────────────────────────────────────────────

let audio: HTMLAudioElement | null = null;
/** いま読み込んでいる曲の場所（この端末の中だけで通じる URL） */
let songUrl: string | null = null;
/** 音の大きさを滑らかに変えるつまみ（iPhone は audio の音量を変えられないので、こちらで変える） */
let gain: GainNode | null = null;
let routeFailed = false;
let stopTimer = 0;
let duckTimer = 0;
let fadeTimer = 0;
/** 流し始めるたびに増える番号（古い「流せませんでした」を取り違えないため） */
let playToken = 0;

function getAudio(): HTMLAudioElement {
  if (!audio) {
    const a = new Audio();
    a.preload = "auto";
    a.addEventListener("loadedmetadata", () => {
      const song = state.song;
      if (song && Number.isFinite(a.duration) && a.duration > 0 && song.seconds !== a.duration) {
        setState({ song: { ...song, seconds: a.duration } });
      }
    });
    // 曲が終わったら、決めた位置からもう一度流す
    a.addEventListener("ended", () => {
      if (!state.playing) return;
      seek(a, effectiveStart(state.setting.startAt, state.song?.seconds ?? null));
      void a.play().catch(() => setState({ playing: null }));
    });
    audio = a;
  }
  return audio;
}

/** 音の大きさのつまみを通す（使えないブラウザーでは、audio の音量をそのまま変える） */
function route(): void {
  if (gain || routeFailed) return;
  const ctx = sharedAudioContext();
  if (!ctx) {
    routeFailed = true;
    return;
  }
  try {
    const source = ctx.createMediaElementSource(getAudio());
    const g = ctx.createGain();
    source.connect(g);
    g.connect(ctx.destination);
    gain = g;
  } catch {
    routeFailed = true;
  }
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** 音の大きさを、seconds 秒かけて target にする（from を渡すと、その大きさから始める） */
function rampTo(target: number, seconds: number, from?: number): void {
  const a = getAudio();
  window.clearInterval(fadeTimer);
  if (gain) {
    const t = gain.context.currentTime;
    const g = gain.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(from ?? g.value, t);
    g.linearRampToValueAtTime(target, t + Math.max(seconds, 0.01));
    return;
  }
  const start = clamp01(from ?? a.volume);
  a.volume = start;
  const steps = Math.max(1, Math.round(seconds / 0.05));
  let i = 0;
  fadeTimer = window.setInterval(() => {
    i += 1;
    a.volume = clamp01(start + ((target - start) * i) / steps);
    if (i >= steps) window.clearInterval(fadeTimer);
  }, 50);
}

function seek(a: HTMLAudioElement, seconds: number): void {
  try {
    a.currentTime = seconds;
  } catch {
    /* まだ読み込めていない */
  }
  // 読み込む前だと位置を変えられない端末がある。読み込めた時に、もう一度合わせる
  if (a.readyState < 1 && seconds > 0) {
    a.addEventListener(
      "loadedmetadata",
      () => {
        try {
          a.currentTime = seconds;
        } catch {
          /* 何もしない */
        }
      },
      { once: true },
    );
  }
}

/** 流し始める。新しく流し始めた時は true（すでに流れていた時・曲が無い時は false） */
function begin(mode: "riichi" | "test", duckSeconds: number): boolean {
  const song = state.song;
  if (!song || !songUrl) return false;
  const a = getAudio();
  const base = BGM_GAIN[state.setting.volume];
  window.clearTimeout(duckTimer);

  if (state.playing) {
    // すでに流れている時は、頭に戻さない（追いかけリーチでは、声の間だけ曲を小さくする）
    if (mode === "riichi" && state.playing !== "riichi") setState({ playing: "riichi" });
    if (duckSeconds > 0) {
      rampTo(base * BGM_DUCK, 0.15);
      duckTimer = window.setTimeout(() => rampTo(base, 0.6), duckSeconds * 1000);
    }
    return false;
  }

  window.clearTimeout(stopTimer);
  void sharedAudioContext()
    ?.resume()
    .catch(() => undefined);
  route();
  seek(a, effectiveStart(state.setting.startAt, song.seconds));
  rampTo(duckSeconds > 0 ? base * BGM_DUCK : base, 0.2, 0);
  if (duckSeconds > 0) duckTimer = window.setTimeout(() => rampTo(base, 0.6), duckSeconds * 1000);
  setState({ playing: mode });
  const token = ++playToken;
  void a.play().catch(() => {
    // 端末に止められた時（押した処理の外で呼んだ時など）は、流れていない表示に戻す
    if (token === playToken && state.playing) setState({ playing: null });
  });
  return true;
}

/** 止める。fadeSeconds 秒かけて小さくしてから止める（0 なら、すぐ止める） */
function end(fadeSeconds: number): void {
  window.clearTimeout(duckTimer);
  window.clearTimeout(stopTimer);
  playToken += 1;
  if (state.playing) setState({ playing: null });
  const a = audio;
  if (!a) return;
  if (fadeSeconds <= 0) {
    a.pause();
    return;
  }
  rampTo(0, fadeSeconds);
  stopTimer = window.setTimeout(() => a.pause(), fadeSeconds * 1000 + 60);
}

/**
 * リーチした時に呼ぶ。画面を押した処理の中で呼ぶこと（スマホは、押した時にだけ音を出し始められる）。
 * voiceSeconds は、リーチの声が鳴っている秒数（その間は、曲を小さくしておく）。
 * 新しく流し始めた時は true を返す。曲を選んでいない時・「流さない」の時は何もしない。
 */
export function startRiichiBgm(voiceSeconds: number): boolean {
  if (!state.setting.on) return false;
  return begin("riichi", voiceSeconds);
}

/** リーチ中の曲を止める（だんだん小さくして止める）。「試しに流す」の曲は止めない */
export function stopRiichiBgm(fadeSeconds = 1.2): void {
  if (state.playing === "riichi") end(fadeSeconds);
}

/** 設定の画面の「試しに流す」。流れている時は止める */
export function toggleBgmTest(): void {
  if (state.playing) end(0.3);
  else begin("test", 0);
}

/** 「試しに流す」で流している曲を止める（設定の画面を離れた時） */
export function stopBgmTest(): void {
  if (state.playing === "test") end(0.3);
}

/** この端末の設定を変えて、覚えておく */
export function updateBgmSetting(patch: Partial<BgmSetting>): void {
  const setting = normalizeBgmSetting({ ...state.setting, ...patch });
  setState({ setting });
  try {
    window.localStorage.setItem(KEY, JSON.stringify(setting));
  } catch {
    /* 保存できない環境では、このページを開いている間だけ効く */
  }
  if (!state.playing) return;
  if (!setting.on && state.playing === "riichi") end(0.3);
  else if (patch.volume) rampTo(BGM_GAIN[setting.volume], 0.2);
}

/** そのファイルを読めるかを確かめる（読めたら、曲の長さも分かる） */
function probe(a: HTMLAudioElement, url: string): Promise<{ ok: boolean; seconds: number | null }> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      a.removeEventListener("loadedmetadata", onOk);
      a.removeEventListener("error", onNg);
      resolve({ ok, seconds: ok && Number.isFinite(a.duration) && a.duration > 0 ? a.duration : null });
    };
    const onOk = () => finish(true);
    const onNg = () => finish(false);
    a.addEventListener("loadedmetadata", onOk);
    a.addEventListener("error", onNg);
    // iPhone は、流すまで中身を読まないことがある。返事が無い時は、使えるものとして進める
    const timer = window.setTimeout(() => finish(true), 4000);
    a.src = url;
    a.load();
  });
}

/**
 * この端末のファイルを、リーチ中に流す曲にする。
 * うまくいった時は null、使えないファイルだった時は、画面に出す説明を返す。
 */
export async function chooseBgmSong(file: File): Promise<string | null> {
  const problem = checkBgmFile(file);
  if (problem) return problem;
  end(0);
  const a = getAudio();
  // 音の種類をはっきりさせた写しを作る（この写しを流し、端末にも保存する）
  const blob = new Blob([file], { type: songMimeType(file.name, file.type) });
  const url = URL.createObjectURL(blob);
  const result = await probe(a, url);
  if (!result.ok) {
    URL.revokeObjectURL(url);
    // 前に選んでいた曲に戻す
    if (songUrl) {
      a.src = songUrl;
    } else {
      a.removeAttribute("src");
      a.load();
    }
    return "この端末では再生できないファイルでした。mp3 か m4a のファイルを選んでください。";
  }
  if (songUrl) URL.revokeObjectURL(songUrl);
  songUrl = url;
  let kept = true;
  try {
    const saved: SavedSong = { name: file.name, size: file.size, blob };
    await withStore("readwrite", (s) => s.put(saved, SONG_ID));
  } catch {
    kept = false;
  }
  setState({ song: { name: file.name, size: file.size, seconds: result.seconds, kept } });
  // 曲を選んだら、「流す」にする
  if (!state.setting.on) updateBgmSetting({ on: true });
  return null;
}

/** 選んでいた曲を外す（この端末に保存してあったファイルも消す） */
export async function clearBgmSong(): Promise<void> {
  end(0);
  const a = getAudio();
  a.removeAttribute("src");
  a.load();
  if (songUrl) URL.revokeObjectURL(songUrl);
  songUrl = null;
  setState({ song: null });
  try {
    await withStore("readwrite", (s) => s.delete(SONG_ID));
  } catch {
    /* 保存できていなかった時は、消すものが無い */
  }
}

let started = false;

/** 保存してあった設定と曲を読む（ページを開いた時に1回だけ） */
function init(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  let setting = DEFAULT_BGM;
  try {
    setting = parseBgmSetting(window.localStorage.getItem(KEY));
  } catch {
    /* 読めない環境では、はじめの設定のまま */
  }
  setState({ setting });

  withStore<SavedSong | undefined>("readonly", (s) => s.get(SONG_ID))
    .then((saved) => {
      // 読み終える前に選び直していた時は、そちらを使う
      if (!saved?.blob || songUrl) return;
      songUrl = URL.createObjectURL(saved.blob);
      getAudio().src = songUrl;
      setState({ song: { name: saved.name, size: saved.size, seconds: null, kept: true } });
    })
    .catch(() => undefined)
    .then(() => setState({ ready: true }));

  // 画面に戻ってきた時に音が止まっていたら、続きから流す
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !state.playing || !audio) return;
    void sharedAudioContext()
      ?.resume()
      .catch(() => undefined);
    if (audio.paused) void audio.play().catch(() => undefined);
  });
}

/** リーチ中に流す曲の、いまの状態（設定・選んだ曲・流れているか） */
export function useRiichiBgm(): BgmState {
  useEffect(init, []);
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => INITIAL,
  );
}

/**
 * リーチしている人がいなくなったら、曲を止める（部屋の画面で1か所だけ呼ぶ）。
 * 対局の画面から別のタブ（点数計算など）に移っても、曲は流れ続ける。部屋を離れた時は止める。
 */
export function useStopBgmAfterRiichi(anyRiichi: boolean): void {
  useEffect(() => {
    if (!anyRiichi) stopRiichiBgm();
  }, [anyRiichi]);
  useEffect(() => () => end(0), []);
}
