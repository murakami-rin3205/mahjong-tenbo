import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BGM_GAIN,
  BGM_MAX_BYTES,
  BGM_MAX_START,
  BGM_NONE,
  BGM_RANDOM,
  BGM_VOLUMES,
  DEFAULT_BGM,
  LEGACY_SONG_ID,
  checkBgmFile,
  effectiveStart,
  formatSongLength,
  formatSongSize,
  normalizeBgmSetting,
  parseBgmSetting,
  pickBgmSong,
  removeSongFromSetting,
  songMimeType,
  songTitle,
  startOfSong,
} from "../lib/bgm.ts";
import type { BgmSetting } from "../lib/bgm.ts";

const setting = (patch: Partial<BgmSetting> = {}): BgmSetting => ({ ...DEFAULT_BGM, ...patch });

test("リーチ中の曲：はじめの設定は「流す・ふつうの大きさ・ランダム」", () => {
  assert.deepEqual(DEFAULT_BGM, { on: true, volume: "mid", pick: BGM_RANDOM, starts: {}, players: {} });
  assert.deepEqual(parseBgmSetting(null), DEFAULT_BGM);
  assert.deepEqual(parseBgmSetting(""), DEFAULT_BGM);
});

test("リーチ中の曲：保存してあった設定を読める。壊れた値は、はじめの値に直す", () => {
  assert.deepEqual(parseBgmSetting('{"on":false,"volume":"high","pick":"s1","starts":{"s1":65},"players":{"p1":"s1","p2":"random","p3":"none"}}'), {
    on: false,
    volume: "high",
    pick: "s1",
    starts: { s1: 65 },
    players: { p1: "s1", p2: "random", p3: "none" },
  });
  assert.deepEqual(parseBgmSetting("こわれた文字"), DEFAULT_BGM);
  assert.deepEqual(parseBgmSetting("null"), DEFAULT_BGM);
  assert.deepEqual(normalizeBgmSetting({ on: "yes", volume: "max", pick: 3, starts: "x", players: [1, 2] }), DEFAULT_BGM);
  assert.deepEqual(normalizeBgmSetting({ on: false }), setting({ on: false }));
  // 流し始める位置は、1 から上限までの整数だけ残す（0 は「頭から」なので、入れない）
  assert.deepEqual(normalizeBgmSetting({ starts: { a: -5, b: 12.6, c: 99999, d: Number.NaN, e: 0, f: "7" } }).starts, { b: 13, c: BGM_MAX_START });
  // 対局者ごとの曲は、文字の値だけ残す
  assert.deepEqual(normalizeBgmSetting({ players: { p1: "s1", p2: "", p3: 5, p4: null } }).players, { p1: "s1" });
});

test("リーチ中の曲：はじめの版（1曲だけ・位置は1つ）の設定を引き継ぐ", () => {
  const old = parseBgmSetting('{"on":true,"volume":"low","startAt":65}');
  assert.deepEqual(old, setting({ volume: "low", starts: { [LEGACY_SONG_ID]: 65 } }));
  assert.equal(startOfSong(old, LEGACY_SONG_ID, 220), 65);
  // 新しい形の値がある時は、そちらを使う
  assert.deepEqual(normalizeBgmSetting({ startAt: 65, starts: { [LEGACY_SONG_ID]: 30 } }).starts, { [LEGACY_SONG_ID]: 30 });
  assert.deepEqual(normalizeBgmSetting({ startAt: 0 }).starts, {});
});

test("リーチ中の曲：大きさは3段階で、小さめ＜ふつう＜大きめ。どれも元の音より大きくしない", () => {
  assert.deepEqual(
    BGM_VOLUMES.map((v) => v.value),
    ["low", "mid", "high"],
  );
  assert.ok(BGM_GAIN.low < BGM_GAIN.mid && BGM_GAIN.mid < BGM_GAIN.high);
  assert.ok(BGM_GAIN.low > 0 && BGM_GAIN.high <= 1);
});

test("リーチ中の曲：その人が決めた曲を流す。決めていない人は、端末の設定どおり", () => {
  const songIds = ["a", "b", "c"];
  const s = setting({ pick: "b", players: { p1: "c", p2: BGM_NONE, p3: "消した曲" } });
  // 決めた曲
  assert.equal(pickBgmSong({ setting: s, songIds, playerId: "p1", current: null }), "c");
  // 「流さない」
  assert.equal(pickBgmSong({ setting: s, songIds, playerId: "p2", current: null }), null);
  // 決めていた曲が外されていた人・決めていない人・だれか分からない時は、端末の設定の曲
  assert.equal(pickBgmSong({ setting: s, songIds, playerId: "p3", current: null }), "b");
  assert.equal(pickBgmSong({ setting: s, songIds, playerId: "p9", current: null }), "b");
  assert.equal(pickBgmSong({ setting: s, songIds, current: null }), "b");
  // 同じ曲が流れていても、その人の曲は変えない（頭から流し直す）
  assert.equal(pickBgmSong({ setting: s, songIds, playerId: "p1", current: "c" }), "c");
  // 曲が1つも無ければ、流さない
  assert.equal(pickBgmSong({ setting: s, songIds: [], playerId: "p1", current: null }), null);
});

test("リーチ中の曲：ランダムは、入っている曲から選ぶ。2曲以上あれば、いま流れている曲とは別の曲にする", () => {
  const songIds = ["a", "b", "c"];
  const s = setting({ players: { p1: BGM_RANDOM } });
  const at = (r: number, current: string | null, playerId?: string) => pickBgmSong({ setting: s, songIds, playerId, current, random: () => r });
  // 何も流れていない時は、3曲から
  assert.deepEqual([at(0, null, "p1"), at(0.34, null, "p1"), at(0.99, null, "p1")], ["a", "b", "c"]);
  // 「a」が流れている時は、残りの2曲から
  assert.deepEqual([at(0, "a", "p1"), at(0.49, "a", "p1"), at(0.5, "a", "p1"), at(0.99, "a", "p1")], ["b", "b", "c", "c"]);
  // 決めていない人も、端末の設定がランダム（はじめの値）なら同じ
  assert.equal(at(0.99, "c"), "b");
  // 端末の設定の曲が外されていた時も、ランダムになる
  assert.equal(pickBgmSong({ setting: setting({ pick: "消した曲" }), songIds, current: "a", random: () => 0 }), "b");
  // 1曲だけの時は、その曲（流れていても同じ曲）
  assert.equal(pickBgmSong({ setting: s, songIds: ["a"], playerId: "p1", current: "a", random: () => 0.7 }), "a");
  // 何回やっても、入っている曲だけが出る
  for (let i = 0; i < 200; i++) {
    const id = pickBgmSong({ setting: s, songIds, playerId: "p1", current: "b" });
    assert.ok(id === "a" || id === "c");
  }
});

test("リーチ中の曲：曲を外したら、その曲を指していた設定を片づける", () => {
  const s = setting({ pick: "a", starts: { a: 30, b: 60 }, players: { p1: "a", p2: "b", p3: BGM_RANDOM } });
  assert.deepEqual(removeSongFromSetting(s, "a"), setting({ pick: BGM_RANDOM, starts: { b: 60 }, players: { p2: "b", p3: BGM_RANDOM } }));
  // ほかの曲を外した時は、端末の設定の曲はそのまま
  assert.equal(removeSongFromSetting(s, "b").pick, "a");
  // 元の設定は書き換えない
  assert.deepEqual(s.starts, { a: 30, b: 60 });
});

test("リーチ中の曲：音楽のファイルだけ選べる", () => {
  assert.equal(checkBgmFile({ name: "song.mp3", type: "audio/mpeg", size: 4_000_000 }), null);
  assert.equal(checkBgmFile({ name: "song.m4a", type: "audio/mp4", size: 4_000_000 }), null);
  // 種類が空で届く端末があるので、名前の終わりでも見分ける
  assert.equal(checkBgmFile({ name: "SONG.M4A", type: "", size: 4_000_000 }), null);
  assert.match(checkBgmFile({ name: "memo.txt", type: "text/plain", size: 100 }) ?? "", /音楽のファイルではない/);
  assert.match(checkBgmFile({ name: "movie.mp4", type: "video/mp4", size: 100 }) ?? "", /音楽のファイルではない/);
  assert.match(checkBgmFile({ name: "empty.mp3", type: "audio/mpeg", size: 0 }) ?? "", /中身のない/);
  assert.match(checkBgmFile({ name: "big.wav", type: "audio/wav", size: BGM_MAX_BYTES + 1 }) ?? "", /大きすぎます/);
  assert.equal(checkBgmFile({ name: "max.wav", type: "audio/wav", size: BGM_MAX_BYTES }), null);
});

test("リーチ中の曲：端末が音の種類を教えてくれない時は、名前の終わりから決める", () => {
  assert.equal(songMimeType("song.m4a", "audio/x-m4a"), "audio/x-m4a");
  assert.equal(songMimeType("song.m4a", ""), "audio/mp4");
  assert.equal(songMimeType("SONG.MP3", "application/octet-stream"), "audio/mpeg");
  assert.equal(songMimeType("voice.opus", ""), "audio/ogg");
  // 名前からも分からない時は、届いた種類のまま
  assert.equal(songMimeType("song", ""), "");
});

test("リーチ中の曲：流し始める位置は曲ごと。曲の終わりに近すぎる時は、頭から流す", () => {
  assert.equal(effectiveStart(0, 200), 0);
  assert.equal(effectiveStart(65, 200), 65);
  assert.equal(effectiveStart(195, 200), 195);
  assert.equal(effectiveStart(196, 200), 0);
  assert.equal(effectiveStart(300, 200), 0);
  // 曲の長さがまだ分からない間は、決めた位置をそのまま使う
  assert.equal(effectiveStart(65, null), 65);
  assert.equal(effectiveStart(-3, null), 0);
  const s = setting({ starts: { a: 65, b: 300 } });
  assert.equal(startOfSong(s, "a", 200), 65);
  assert.equal(startOfSong(s, "b", 200), 0);
  assert.equal(startOfSong(s, "決めていない曲", 200), 0);
});

test("リーチ中の曲：長さ・大きさ・曲の名前の表示", () => {
  assert.equal(formatSongLength(223.4), "3分43秒");
  assert.equal(formatSongLength(65), "1分05秒");
  assert.equal(formatSongLength(9.2), "9秒");
  assert.equal(formatSongSize(3_565_158), "3.4MB");
  assert.equal(formatSongSize(52_845), "52KB");
  assert.equal(songTitle("好きな曲.m4a"), "好きな曲");
  assert.equal(songTitle("01. opening theme.MP3"), "01. opening theme");
  assert.equal(songTitle("名前だけ"), "名前だけ");
  assert.equal(songTitle(".mp3"), ".mp3");
});

test("リーチ中の曲：アプリには曲を入れていない（入れた曲は端末の中だけに置く）", () => {
  const src = readFileSync(new URL("../components/useRiichiBgm.ts", import.meta.url), "utf8");
  // サーバーに送る処理が無いこと
  assert.equal(/\bfetch\(|XMLHttpRequest|sendBeacon|FormData/.test(src), false);
  // 端末の中の保存先（IndexedDB）と、端末の中だけで通じる URL を使っていること
  assert.ok(src.includes("indexedDB.open"));
  assert.ok(src.includes("URL.createObjectURL"));
});
