import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BGM_GAIN,
  BGM_MAX_BYTES,
  BGM_MAX_START,
  BGM_VOLUMES,
  DEFAULT_BGM,
  checkBgmFile,
  effectiveStart,
  formatSongLength,
  formatSongSize,
  normalizeBgmSetting,
  parseBgmSetting,
  songMimeType,
} from "../lib/bgm.ts";

test("リーチ中の曲：はじめの設定は「流す・ふつうの大きさ・頭から」", () => {
  assert.deepEqual(DEFAULT_BGM, { on: true, volume: "mid", startAt: 0 });
  assert.deepEqual(parseBgmSetting(null), DEFAULT_BGM);
  assert.deepEqual(parseBgmSetting(""), DEFAULT_BGM);
});

test("リーチ中の曲：保存してあった設定を読める。壊れた値は、はじめの値に直す", () => {
  assert.deepEqual(parseBgmSetting('{"on":false,"volume":"high","startAt":65}'), { on: false, volume: "high", startAt: 65 });
  assert.deepEqual(parseBgmSetting("こわれた文字"), DEFAULT_BGM);
  assert.deepEqual(parseBgmSetting("null"), DEFAULT_BGM);
  assert.deepEqual(normalizeBgmSetting({ on: "yes", volume: "max", startAt: "12" }), DEFAULT_BGM);
  assert.deepEqual(normalizeBgmSetting({ on: false }), { on: false, volume: "mid", startAt: 0 });
  // 流し始める位置は、0 から上限までの整数にする
  assert.equal(normalizeBgmSetting({ startAt: -5 }).startAt, 0);
  assert.equal(normalizeBgmSetting({ startAt: 12.6 }).startAt, 13);
  assert.equal(normalizeBgmSetting({ startAt: 99999 }).startAt, BGM_MAX_START);
  assert.equal(normalizeBgmSetting({ startAt: Number.NaN }).startAt, 0);
});

test("リーチ中の曲：大きさは3段階で、小さめ＜ふつう＜大きめ。どれも元の音より大きくしない", () => {
  assert.deepEqual(
    BGM_VOLUMES.map((v) => v.value),
    ["low", "mid", "high"],
  );
  assert.ok(BGM_GAIN.low < BGM_GAIN.mid && BGM_GAIN.mid < BGM_GAIN.high);
  assert.ok(BGM_GAIN.low > 0 && BGM_GAIN.high <= 1);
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

test("リーチ中の曲：流し始める位置が曲の終わりに近すぎる時は、頭から流す", () => {
  assert.equal(effectiveStart(0, 200), 0);
  assert.equal(effectiveStart(65, 200), 65);
  assert.equal(effectiveStart(195, 200), 195);
  assert.equal(effectiveStart(196, 200), 0);
  assert.equal(effectiveStart(300, 200), 0);
  // 曲の長さがまだ分からない間は、決めた位置をそのまま使う
  assert.equal(effectiveStart(65, null), 65);
  assert.equal(effectiveStart(-3, null), 0);
});

test("リーチ中の曲：長さと大きさの表示", () => {
  assert.equal(formatSongLength(223.4), "3分43秒");
  assert.equal(formatSongLength(65), "1分05秒");
  assert.equal(formatSongLength(9.2), "9秒");
  assert.equal(formatSongSize(3_565_158), "3.4MB");
  assert.equal(formatSongSize(52_845), "52KB");
});

test("リーチ中の曲：アプリには曲を入れていない（選んだ曲は端末の中だけに置く）", () => {
  const src = readFileSync(new URL("../components/useRiichiBgm.ts", import.meta.url), "utf8");
  // サーバーに送る処理が無いこと
  assert.equal(/\bfetch\(|XMLHttpRequest|sendBeacon|FormData/.test(src), false);
  // 端末の中の保存先（IndexedDB）と、端末の中だけで通じる URL を使っていること
  assert.ok(src.includes("indexedDB.open"));
  assert.ok(src.includes("URL.createObjectURL"));
});
