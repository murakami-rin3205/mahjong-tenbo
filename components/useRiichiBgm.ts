"use client";
// リーチ中に流す曲（この端末の設定と、流す仕組み）。
//
// 曲はアプリに入っていない。使う人が、この端末に持っている音楽のファイルを選んで入れる（何曲でも）。
// 入れたファイルはこの端末のブラウザーの中だけに置き、サーバーにもほかの人の端末にも送らない。
// どの人のリーチでどの曲を流すか（対局者ごとの曲・ランダム）も、この端末だけの設定。
// 流れるのは、席の「リーチ」を押した端末だけ（スマホは、画面を押した時にしか音を出し始められないため）。
// リーチのたびに、その人の曲に切り替えて流し、リーチしている人がいなくなるまで（その局が終わるか、取り消されるまで）繰り返す。
import { useEffect, useSyncExternalStore } from "react";
import {
  BGM_DUCK,
  BGM_GAIN,
  BGM_MAX_SONGS,
  DEFAULT_BGM,
  checkBgmFile,
  normalizeBgmSetting,
  parseBgmSetting,
  pickBgmSong,
  removeSongFromSetting,
  songMimeType,
  startOfSong,
} from "@/lib/bgm";
import type { BgmSetting } from "@/lib/bgm";
import { sharedAudioContext } from "./useRiichiSound";

const KEY = "mj:riichi-bgm";
const DB_NAME = "mj-bgm";
const STORE = "songs";

export interface BgmSong {
  id: string;
  name: string;
  size: number;
  /** 曲の長さ（秒）。まだ分からない時は null */
  seconds: number | null;
  /** この端末に保存できたか（できなかった時は、ページを開き直すと入れ直しになる） */
  kept: boolean;
}

/** いま流れているか。riichi＝リーチ中の曲として／test＝設定の画面の「試しに流す」 */
export type BgmPlaying = "riichi" | "test" | null;

export interface BgmState {
  setting: BgmSetting;
  /** この端末に入っている曲（入れた順） */
  songs: BgmSong[];
  /** 保存してあった曲を読み終えたか */
  ready: boolean;
  playing: BgmPlaying;
  /** いま流れている曲の ID */
  playingSongId: string | null;
}

// ── 画面に知らせる仕組み（ページの中で1つだけ持つ） ─────────────────────────

const INITIAL: BgmState = { setting: DEFAULT_BGM, songs: [], ready: false, playing: null, playingSongId: null };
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

function saveSetting(setting: BgmSetting): void {
  setState({ setting });
  try {
    window.localStorage.setItem(KEY, JSON.stringify(setting));
  } catch {
    /* 保存できない環境では、このページを開いている間だけ効く */
  }
}

// ── 入れた曲を、この端末のブラウザーの中に置いておく ───────────────────────

/** 保存する形。曲の ID は、保存先の鍵（はじめの版で入れた曲は "riichi"） */
interface SavedSong {
  name: string;
  size: number;
  blob: Blob;
  seconds?: number | null;
  /** 入れた時刻（並び順に使う） */
  at?: number;
}

/** 曲の ID → この端末の中だけで通じる URL */
const urls = new Map<string, string>();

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

/** 保存してある曲を、ぜんぶ読む */
async function readAll(): Promise<{ id: string; saved: SavedSong }[]> {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const store = tx.objectStore(STORE);
      const keys = store.getAllKeys();
      const values = store.getAll();
      tx.oncomplete = () => resolve(keys.result.map((k, i) => ({ id: String(k), saved: values.result[i] as SavedSong })));
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

function newSongId(): string {
  return `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** そのファイルを読めるかを確かめる（読めたら、曲の長さも分かる） */
function measure(url: string): Promise<{ ok: boolean; seconds: number | null }> {
  return new Promise((resolve) => {
    const a = new Audio();
    a.preload = "metadata";
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      const d = a.duration;
      a.removeAttribute("src");
      a.load();
      resolve({ ok, seconds: ok && Number.isFinite(d) && d > 0 ? d : null });
    };
    a.addEventListener("loadedmetadata", () => finish(true));
    a.addEventListener("error", () => finish(false));
    // iPhone は、流すまで中身を読まないことがある。返事が無い時は、使えるものとして進める
    const timer = window.setTimeout(() => finish(true), 4000);
    a.src = url;
    a.load();
  });
}

/** 曲の長さが分かった時に覚える */
function noteLength(id: string | null, seconds: number): void {
  if (!id || !Number.isFinite(seconds) || seconds <= 0) return;
  if (!state.songs.some((s) => s.id === id && s.seconds !== seconds)) return;
  setState({ songs: state.songs.map((s) => (s.id === id ? { ...s, seconds } : s)) });
}

// ── 流す仕組み ──────────────────────────────────────────────────────────
// 曲を流す口を2つ持つ。曲を切り替える時は、流れている側をだんだん小さくしながら、もう片方で次の曲を流し始める。

interface Deck {
  audio: HTMLAudioElement;
  /** 音の大きさを滑らかに変えるつまみ（iPhone は audio の音量を変えられないので、こちらで変える） */
  gain: GainNode | null;
  routeFailed: boolean;
  fadeTimer: number;
  stopTimer: number;
  /** いま読み込んでいる曲 */
  songId: string | null;
}

const decks: Deck[] = [];
/** いま流している側（0 か 1）。流れていない時は -1 */
let live = -1;
let duckTimer = 0;
/** 流し始めるたびに増える番号（古い「流せませんでした」を取り違えないため） */
let playToken = 0;

function startOf(songId: string | null): number {
  if (!songId) return 0;
  return startOfSong(state.setting, songId, state.songs.find((s) => s.id === songId)?.seconds ?? null);
}

function getDeck(i: number): Deck {
  if (!decks[i]) {
    const a = new Audio();
    a.preload = "auto";
    const deck: Deck = { audio: a, gain: null, routeFailed: false, fadeTimer: 0, stopTimer: 0, songId: null };
    a.addEventListener("loadedmetadata", () => noteLength(deck.songId, a.duration));
    // 曲が終わったら、決めた位置からもう一度流す
    a.addEventListener("ended", () => {
      if (live !== i || !state.playing) return;
      seek(a, startOf(deck.songId));
      void a.play().catch(() => end(0));
    });
    decks[i] = deck;
  }
  return decks[i];
}

/** 音の大きさのつまみを通す（使えないブラウザーでは、audio の音量をそのまま変える） */
function route(deck: Deck): void {
  if (deck.gain || deck.routeFailed) return;
  const ctx = sharedAudioContext();
  if (!ctx) {
    deck.routeFailed = true;
    return;
  }
  try {
    const source = ctx.createMediaElementSource(deck.audio);
    const g = ctx.createGain();
    source.connect(g);
    g.connect(ctx.destination);
    deck.gain = g;
  } catch {
    deck.routeFailed = true;
  }
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** 音の大きさを、seconds 秒かけて target にする（from を渡すと、その大きさから始める） */
function rampTo(deck: Deck, target: number, seconds: number, from?: number): void {
  window.clearInterval(deck.fadeTimer);
  if (deck.gain) {
    const t = deck.gain.context.currentTime;
    const g = deck.gain.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(from ?? g.value, t);
    g.linearRampToValueAtTime(target, t + Math.max(seconds, 0.01));
    return;
  }
  const a = deck.audio;
  const start = clamp01(from ?? a.volume);
  a.volume = start;
  const steps = Math.max(1, Math.round(seconds / 0.05));
  let i = 0;
  deck.fadeTimer = window.setInterval(() => {
    i += 1;
    a.volume = clamp01(start + ((target - start) * i) / steps);
    if (i >= steps) window.clearInterval(deck.fadeTimer);
  }, 50);
}

/** だんだん小さくして止める（0 なら、すぐ止める） */
function fadeOut(deck: Deck, seconds: number): void {
  window.clearTimeout(deck.stopTimer);
  if (seconds <= 0) {
    window.clearInterval(deck.fadeTimer);
    deck.audio.pause();
    return;
  }
  rampTo(deck, 0, seconds);
  deck.stopTimer = window.setTimeout(() => deck.audio.pause(), seconds * 1000 + 60);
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

/** 声が鳴っている間だけ、流れている曲を小さくする */
function duck(seconds: number): void {
  const deck = live >= 0 ? decks[live] : null;
  if (!deck || seconds <= 0) return;
  const side = live;
  window.clearTimeout(duckTimer);
  rampTo(deck, BGM_GAIN[state.setting.volume] * BGM_DUCK, 0.15);
  duckTimer = window.setTimeout(() => {
    if (live === side) rampTo(deck, BGM_GAIN[state.setting.volume], 0.6);
  }, seconds * 1000);
}

/**
 * その曲を、決めた位置から流し始める。
 * ほかの曲（同じ曲でも）が流れている時は、そちらをだんだん小さくしながら切り替える。
 */
function begin(mode: "riichi" | "test", songId: string, duckSeconds: number): boolean {
  const url = urls.get(songId);
  if (!url) return false;
  const base = BGM_GAIN[state.setting.volume];
  window.clearTimeout(duckTimer);

  const prev = live;
  const next = prev === 0 ? 1 : 0;
  if (prev >= 0) fadeOut(decks[prev], 0.4);

  const deck = getDeck(next);
  const a = deck.audio;
  window.clearTimeout(deck.stopTimer);
  void sharedAudioContext()
    ?.resume()
    .catch(() => undefined);
  route(deck);
  if (deck.songId !== songId) {
    a.src = url;
    deck.songId = songId;
  }
  seek(a, startOf(songId));
  rampTo(deck, duckSeconds > 0 ? base * BGM_DUCK : base, 0.2, 0);
  if (duckSeconds > 0) {
    duckTimer = window.setTimeout(() => {
      if (live === next) rampTo(deck, BGM_GAIN[state.setting.volume], 0.6);
    }, duckSeconds * 1000);
  }
  live = next;
  setState({ playing: mode, playingSongId: songId });
  const token = ++playToken;
  void a.play().catch(() => {
    // 端末に止められた時（押した処理の外で呼んだ時など）は、流れていない表示に戻す
    if (token === playToken) end(0);
  });
  return true;
}

/** 止める。fadeSeconds 秒かけて小さくしてから止める（0 なら、すぐ止める） */
function end(fadeSeconds: number): void {
  window.clearTimeout(duckTimer);
  playToken += 1;
  const deck = live >= 0 ? decks[live] : null;
  live = -1;
  if (state.playing || state.playingSongId) setState({ playing: null, playingSongId: null });
  if (deck) fadeOut(deck, fadeSeconds);
}

/**
 * リーチした時に呼ぶ。画面を押した処理の中で呼ぶこと（スマホは、押した時にだけ音を出し始められる）。
 * playerId は、リーチした人。その人の曲（決めていなければ、端末の設定どおりの曲）に切り替えて流す。
 * voiceSeconds は、リーチの声が鳴っている秒数（その間は、曲を小さくしておく）。
 * 何も流れていない所から流し始めた時だけ true を返す（リーチできなかった時に、止めるかどうかを決めるため）。
 */
export function startRiichiBgm(playerId: string | undefined, voiceSeconds: number): boolean {
  if (!state.setting.on) return false;
  const wasPlaying = state.playing !== null;
  const songId = pickBgmSong({
    setting: state.setting,
    songIds: state.songs.map((s) => s.id),
    playerId,
    current: state.playingSongId,
  });
  if (!songId) {
    // この人の曲は無い（「流さない」など）。前の人の曲が流れていれば、声の間だけ小さくする
    if (state.playing === "riichi") duck(voiceSeconds);
    return false;
  }
  return begin("riichi", songId, voiceSeconds) && !wasPlaying;
}

/** リーチ中の曲を止める（だんだん小さくして止める）。「試しに流す」の曲は止めない */
export function stopRiichiBgm(fadeSeconds = 1.2): void {
  if (state.playing === "riichi") end(fadeSeconds);
}

/** 設定の画面の「試しに流す」。その曲を試しに流している時は、止める */
export function toggleBgmTest(songId: string): void {
  if (state.playing === "test" && state.playingSongId === songId) end(0.3);
  else begin("test", songId, 0);
}

/** 「試しに流す」で流している曲を止める（設定の画面を離れた時） */
export function stopBgmTest(): void {
  if (state.playing === "test") end(0.3);
}

/** この端末の設定（流すか・大きさ・決めていない人の曲）を変えて、覚えておく */
export function updateBgmSetting(patch: Partial<Pick<BgmSetting, "on" | "volume" | "pick">>): void {
  const setting = normalizeBgmSetting({ ...state.setting, ...patch });
  saveSetting(setting);
  if (!state.playing) return;
  if (!setting.on && state.playing === "riichi") end(0.3);
  else if (patch.volume && live >= 0) rampTo(decks[live], BGM_GAIN[setting.volume], 0.2);
}

/** その曲を流し始める位置（秒）を決める */
export function setBgmStart(songId: string, seconds: number): void {
  saveSetting(normalizeBgmSetting({ ...state.setting, starts: { ...state.setting.starts, [songId]: seconds } }));
}

/** その人のリーチで流す曲を決める（"random"／"none"／曲の ID）。null は「決めない」 */
export function setBgmPlayerChoice(playerId: string, choice: string | null): void {
  const players = { ...state.setting.players };
  if (choice) players[playerId] = choice;
  else delete players[playerId];
  saveSetting(normalizeBgmSetting({ ...state.setting, players }));
}

/**
 * この端末のファイルを、リーチ中に流す曲として入れる。
 * うまくいった時は null、入れられなかった時は、画面に出す説明を返す。
 */
export async function addBgmSong(file: File): Promise<string | null> {
  const problem = checkBgmFile(file);
  if (problem) return problem;
  if (state.songs.some((s) => s.name === file.name && s.size === file.size)) return "同じ曲が、すでに入っています。";
  if (state.songs.length >= BGM_MAX_SONGS) return `曲は${BGM_MAX_SONGS}曲まで入れられます。使わない曲を外してから足してください。`;
  // 音の種類をはっきりさせた写しを作る（この写しを流し、端末にも保存する）
  const blob = new Blob([file], { type: songMimeType(file.name, file.type) });
  const url = URL.createObjectURL(blob);
  const result = await measure(url);
  if (!result.ok) {
    URL.revokeObjectURL(url);
    return "この端末では再生できないファイルでした。mp3 か m4a のファイルを選んでください。";
  }
  const id = newSongId();
  let kept = true;
  try {
    const saved: SavedSong = { name: file.name, size: file.size, blob, seconds: result.seconds, at: Date.now() };
    await withStore("readwrite", (s) => s.put(saved, id));
  } catch {
    kept = false;
  }
  urls.set(id, url);
  const first = state.songs.length === 0;
  setState({ songs: [...state.songs, { id, name: file.name, size: file.size, seconds: result.seconds, kept }] });
  // はじめの1曲を入れたら、「流す」にする
  if (first && !state.setting.on) updateBgmSetting({ on: true });
  return null;
}

/** 入れていた曲を外す（この端末に保存してあった写しも消す。元のファイルには触らない） */
export async function removeBgmSong(id: string): Promise<void> {
  if (state.playingSongId === id) end(0);
  for (const deck of decks) {
    if (deck?.songId !== id) continue;
    deck.audio.pause();
    deck.audio.removeAttribute("src");
    deck.audio.load();
    deck.songId = null;
  }
  const url = urls.get(id);
  if (url) URL.revokeObjectURL(url);
  urls.delete(id);
  setState({ songs: state.songs.filter((s) => s.id !== id) });
  saveSetting(removeSongFromSetting(state.setting, id));
  try {
    await withStore("readwrite", (s) => s.delete(id));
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

  readAll()
    .then((rows) => {
      rows.sort((a, b) => (a.saved?.at ?? 0) - (b.saved?.at ?? 0));
      const loaded: BgmSong[] = [];
      for (const { id, saved } of rows) {
        if (!saved?.blob || urls.has(id)) continue;
        urls.set(id, URL.createObjectURL(saved.blob));
        loaded.push({ id, name: saved.name, size: saved.size, seconds: saved.seconds ?? null, kept: true });
      }
      // 読み終える前に足していた曲は、後ろに並べる
      setState({ songs: [...loaded, ...state.songs] });
    })
    .catch(() => undefined)
    .then(async () => {
      setState({ ready: true });
      // 長さがまだ分からない曲（はじめの版で入れた曲）は、ここで調べる
      for (const song of state.songs.filter((s) => s.seconds === null)) {
        const url = urls.get(song.id);
        if (!url) continue;
        const result = await measure(url);
        if (result.seconds !== null) noteLength(song.id, result.seconds);
      }
    });

  // 画面に戻ってきた時に音が止まっていたら、続きから流す
  document.addEventListener("visibilitychange", () => {
    const deck = live >= 0 ? decks[live] : null;
    if (document.visibilityState !== "visible" || !state.playing || !deck) return;
    void sharedAudioContext()
      ?.resume()
      .catch(() => undefined);
    if (deck.audio.paused) void deck.audio.play().catch(() => undefined);
  });
}

/** リーチ中に流す曲の、いまの状態（設定・入れた曲・流れているか） */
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
