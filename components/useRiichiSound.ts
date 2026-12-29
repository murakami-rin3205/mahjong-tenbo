"use client";
// リーチした時の音と声。リーチのボタンを押した端末で鳴らす。
// 効果音つきの4つ：scripts/sound/custom の音声（効果音と声が入った完成品）を mp3 にして、public/sounds に置いてある。
// 声だけの4つ：scripts/sound/chara で作った独自の声（効果音なし）。make-chara-voices.py --install で public/sounds に写す。
import { useCallback, useEffect, useState } from "react";
import type { PlayerVoice } from "@/lib/types";

/**
 * 声の種類か、off＝鳴らさない。
 * 効果音つき：m＝20代の男性／f＝20代の女性／girl＝元気な女性／senior＝60代の渋い男性
 * 声だけ：quiet＝物静かな女の子／cool＝冷めた青年／old＝凄みのある老人／cat＝猫っぽい女の子
 */
export type RiichiVoice = PlayerVoice | "off";

/** 声のまとまり（sfx＝効果音つき／voice＝声だけ／off＝鳴らさない） */
export type VoiceGroup = "sfx" | "voice" | "off";

/** 画面に出す、声のまとまりの見出し（この順に並べる。「鳴らさない」は見出しなし） */
export const VOICE_GROUPS: { group: VoiceGroup; label: string }[] = [
  { group: "sfx", label: "効果音つき" },
  { group: "voice", label: "声だけ" },
  { group: "off", label: "" },
];

/** 設定の画面に出す、声の種類（この順に並べる） */
export const RIICHI_VOICES: { value: RiichiVoice; label: string; group: VoiceGroup }[] = [
  { value: "m", label: "男性（20代）", group: "sfx" },
  { value: "f", label: "女性（20代）", group: "sfx" },
  { value: "girl", label: "元気な女性", group: "sfx" },
  { value: "senior", label: "渋い男性（60代）", group: "sfx" },
  { value: "quiet", label: "物静かな女の子", group: "voice" },
  { value: "cool", label: "冷めた青年", group: "voice" },
  { value: "old", label: "凄みのある老人", group: "voice" },
  { value: "cat", label: "猫っぽい女の子", group: "voice" },
  { value: "off", label: "鳴らさない", group: "off" },
];

/** 対局者ひとりずつに決められる声の種類（「鳴らさない」は入らない） */
export const PLAYER_VOICE_OPTIONS = RIICHI_VOICES.filter(
  (o): o is { value: PlayerVoice; label: string; group: VoiceGroup } => o.value !== "off",
);

const KEY = "mj:riichi-sound";
const FILES: Record<PlayerVoice, string> = {
  m: "/sounds/riichi-m.mp3",
  f: "/sounds/riichi-f.mp3",
  girl: "/sounds/riichi-girl.mp3",
  senior: "/sounds/riichi-senior.mp3",
  quiet: "/sounds/riichi-quiet.mp3",
  cool: "/sounds/riichi-cool.mp3",
  old: "/sounds/riichi-old.mp3",
  cat: "/sounds/riichi-cat.mp3",
};

function isVoice(v: string | null): v is RiichiVoice {
  return RIICHI_VOICES.some((o) => o.value === v);
}

/**
 * 「リーチした時の音と声」を、この端末に覚えておく（はじめは20代の男性の声）。
 * 対局者が自分の声を決めている時はその声が鳴り、決めていない人はここで選んだ声が鳴る。
 * 「鳴らさない」にした端末では、誰の声も鳴らない。
 */
export function useRiichiSoundSetting(): [RiichiVoice, (v: RiichiVoice) => void] {
  const [voice, setVoice] = useState<RiichiVoice>("m");
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(KEY);
      if (isVoice(saved)) setVoice(saved);
    } catch {
      /* 保存できない環境では、はじめの設定のまま */
    }
  }, []);
  const set = useCallback((v: RiichiVoice) => {
    setVoice(v);
    try {
      window.localStorage.setItem(KEY, v);
    } catch {
      /* 何もしない */
    }
  }, []);
  return [voice, set];
}

// ── 鳴らす仕組み（ページの中で1つだけ持つ） ──────────────────────────────

let context: AudioContext | null = null;
/** 読み込んだファイルの中身（まだ音に直していないもの） */
const files = new Map<string, Promise<ArrayBuffer>>();
/** 音に直したもの */
const sounds = new Map<string, Promise<AudioBuffer>>();
/** いま鳴っている音を止める */
let stopCurrent: (() => void) | null = null;

function getContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!context || context.state === "closed") context = new Ctor();
  return context;
}

function fetchFile(url: string): Promise<ArrayBuffer> {
  let p = files.get(url);
  if (!p) {
    p = fetch(url).then((res) => {
      if (!res.ok) throw new Error(String(res.status));
      return res.arrayBuffer();
    });
    // 失敗した時は、次に押した時にもう一度取りにいく
    p.catch(() => files.delete(url));
    files.set(url, p);
  }
  return p;
}

function decode(ctx: AudioContext, url: string): Promise<AudioBuffer> {
  let p = sounds.get(url);
  if (!p) {
    p = fetchFile(url).then(
      (data) =>
        new Promise<AudioBuffer>((resolve, reject) => {
          // 古い iPhone でも動く書き方（結果を関数で受け取る）。中身は使い切られるので、写しを渡す
          void ctx.decodeAudioData(data.slice(0), resolve, reject);
        }),
    );
    p.catch(() => sounds.delete(url));
    sounds.set(url, p);
  }
  return p;
}

/** 音を鳴らす土台。リーチ中の曲（useRiichiBgm）と同じものを使う */
export function sharedAudioContext(): AudioContext | null {
  return getContext();
}

/** その声が鳴り終わるまでの、だいたいの秒数（この間は、リーチ中の曲を小さくしておく） */
export function riichiVoiceSeconds(voice: RiichiVoice): number {
  if (voice === "off") return 0;
  return RIICHI_VOICES.find((o) => o.value === voice)?.group === "voice" ? 1.1 : 2.7;
}

/** 先にファイルを読み込んでおく（押してから鳴るまでの間を短くする） */
export function preloadRiichiSound(voice: RiichiVoice): void {
  if (voice === "off") return;
  void fetchFile(FILES[voice]).catch(() => undefined);
}

/**
 * 鳴らす。画面を押した処理の中で呼ぶこと（スマホは、押した時にだけ音を出し始められる）。
 * 返ってくる関数を呼ぶと、鳴っている音をすぐ止める。
 */
export function playRiichiSound(voice: RiichiVoice): () => void {
  if (voice === "off") return () => undefined;
  stopCurrent?.();
  const url = FILES[voice];
  const ctx = getContext();

  if (!ctx) {
    // 音を細かく扱う仕組みが無いブラウザーでは、ふつうの再生を使う
    const audio = new Audio(url);
    void audio.play().catch(() => undefined);
    const stop = () => audio.pause();
    stopCurrent = stop;
    return stop;
  }

  void ctx.resume().catch(() => undefined);
  let stopped = false;
  let source: AudioBufferSourceNode | null = null;
  decode(ctx, url)
    .then((buffer) => {
      if (stopped) return;
      source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start();
    })
    .catch(() => undefined);
  const stop = () => {
    stopped = true;
    try {
      source?.stop();
    } catch {
      /* もう鳴り終わっている */
    }
  };
  stopCurrent = stop;
  return stop;
}
