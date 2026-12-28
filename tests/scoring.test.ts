import { test } from "node:test";
import assert from "node:assert/strict";
import { basePoints, isValidHand, notenDeltas, ronPoints, tsumoPoints } from "../lib/scoring.ts";
import { calcFu, EMPTY_FU } from "../lib/fu.ts";
import { DEFAULT_RULES_3, DEFAULT_RULES_4 } from "../lib/rules.ts";

const R4 = DEFAULT_RULES_4;
const R3 = DEFAULT_RULES_3;
const h = (han: number, fu: number, yakuman = 0) => ({ han, fu, yakuman });

test("子のロン（点数表どおり）", () => {
  const cases: [number, number, number][] = [
    [1, 30, 1000],
    [1, 40, 1300],
    [1, 50, 1600],
    [1, 110, 3600],
    [2, 25, 1600],
    [2, 30, 2000],
    [2, 40, 2600],
    [2, 110, 7100],
    [3, 25, 3200],
    [3, 30, 3900],
    [3, 40, 5200],
    [3, 50, 6400],
    [3, 60, 7700],
    [3, 70, 8000],
    [4, 25, 6400],
    [4, 30, 7700],
    [4, 40, 8000],
    [5, 30, 8000],
    [6, 30, 12000],
    [7, 30, 12000],
    [8, 30, 16000],
    [10, 30, 16000],
    [11, 30, 24000],
    [12, 30, 24000],
    [13, 30, 32000],
  ];
  for (const [han, fu, expected] of cases) {
    assert.equal(ronPoints(h(han, fu), false, R4), expected, `子 ${fu}符${han}翻`);
  }
});

test("親のロン（点数表どおり）", () => {
  const cases: [number, number, number][] = [
    [1, 30, 1500],
    [1, 40, 2000],
    [2, 25, 2400],
    [2, 30, 2900],
    [3, 30, 5800],
    [3, 40, 7700],
    [3, 60, 11600],
    [4, 30, 11600],
    [4, 40, 12000],
    [5, 30, 12000],
    [6, 30, 18000],
    [8, 30, 24000],
    [11, 30, 36000],
    [13, 30, 48000],
  ];
  for (const [han, fu, expected] of cases) {
    assert.equal(ronPoints(h(han, fu), true, R4), expected, `親 ${fu}符${han}翻`);
  }
});

test("4人麻雀のツモ", () => {
  // 子：30符1翻 300-500、20符2翻 400-700、30符3翻 1000-2000、満貫 2000-4000
  assert.deepEqual(tsumoPoints(h(1, 30), false, R4), { fromDealer: 500, fromChild: 300, total: 1100 });
  assert.deepEqual(tsumoPoints(h(2, 20), false, R4), { fromDealer: 700, fromChild: 400, total: 1500 });
  assert.deepEqual(tsumoPoints(h(3, 30), false, R4), { fromDealer: 2000, fromChild: 1000, total: 4000 });
  assert.deepEqual(tsumoPoints(h(5, 30), false, R4), { fromDealer: 4000, fromChild: 2000, total: 8000 });
  // 親：30符1翻 500オール、30符4翻 3900オール、跳満 6000オール
  assert.deepEqual(tsumoPoints(h(1, 30), true, R4), { fromDealer: 0, fromChild: 500, total: 1500 });
  assert.deepEqual(tsumoPoints(h(4, 30), true, R4), { fromDealer: 0, fromChild: 3900, total: 11700 });
  assert.deepEqual(tsumoPoints(h(6, 30), true, R4), { fromDealer: 0, fromChild: 6000, total: 18000 });
});

test("役満", () => {
  assert.equal(ronPoints(h(0, 0, 1), false, R4), 32000);
  assert.equal(ronPoints(h(0, 0, 1), true, R4), 48000);
  assert.equal(ronPoints(h(0, 0, 2), false, R4), 64000);
  assert.deepEqual(tsumoPoints(h(0, 0, 1), false, R4), { fromDealer: 16000, fromChild: 8000, total: 32000 });
  assert.deepEqual(tsumoPoints(h(0, 0, 1), true, R4), { fromDealer: 0, fromChild: 16000, total: 48000 });
});

test("切り上げ満貫と数え役満の切り替え", () => {
  assert.equal(ronPoints(h(4, 30), false, { ...R4, kiriage: true }), 8000);
  assert.equal(ronPoints(h(3, 60), false, { ...R4, kiriage: true }), 8000);
  assert.equal(ronPoints(h(3, 60), true, { ...R4, kiriage: true }), 12000);
  assert.equal(ronPoints(h(13, 30), false, { ...R4, kazoe: false }), 24000);
  assert.equal(basePoints(h(4, 40), R4).limit, "満貫");
  assert.equal(basePoints(h(3, 60), R4).limit, "");
});

test("3人麻雀のツモ（ツモ損あり／折半）", () => {
  // ツモ損あり：4人の時と同じ額を2人が払う
  assert.deepEqual(tsumoPoints(h(5, 30), false, R3), { fromDealer: 4000, fromChild: 2000, total: 6000 });
  assert.deepEqual(tsumoPoints(h(5, 30), true, R3), { fromDealer: 0, fromChild: 4000, total: 8000 });
  assert.deepEqual(tsumoPoints(h(3, 30), false, R3), { fromDealer: 2000, fromChild: 1000, total: 3000 });
  // 折半：合計がロンと同じになる
  const split = { ...R3, sanmaTsumo: "split" as const };
  assert.deepEqual(tsumoPoints(h(5, 30), false, split), { fromDealer: 5000, fromChild: 3000, total: 8000 });
  assert.deepEqual(tsumoPoints(h(5, 30), true, split), { fromDealer: 0, fromChild: 6000, total: 12000 });
  // ロンは4人と同じ
  assert.equal(ronPoints(h(3, 30), false, R3), 3900);
});

test("ノーテン罰符", () => {
  assert.deepEqual(notenDeltas([true, false, false, false], 3000), [3000, -1000, -1000, -1000]);
  assert.deepEqual(notenDeltas([true, true, false, false], 3000), [1500, 1500, -1500, -1500]);
  assert.deepEqual(notenDeltas([true, true, true, false], 3000), [1000, 1000, 1000, -3000]);
  assert.deepEqual(notenDeltas([true, true, true, true], 3000), [0, 0, 0, 0]);
  assert.deepEqual(notenDeltas([false, false, false, false], 3000), [0, 0, 0, 0]);
  assert.deepEqual(notenDeltas([true, false, false], 2000), [2000, -1000, -1000]);
  assert.deepEqual(notenDeltas([true, true, false], 2000), [1000, 1000, -2000]);
});

test("あり得ない翻・符は選べない", () => {
  assert.equal(isValidHand(h(1, 20), "tsumo"), false);
  assert.equal(isValidHand(h(2, 20), "tsumo"), true);
  assert.equal(isValidHand(h(2, 20), "ron"), false);
  assert.equal(isValidHand(h(1, 25), "ron"), false);
  assert.equal(isValidHand(h(2, 25), "ron"), true);
  assert.equal(isValidHand(h(2, 25), "tsumo"), false);
  assert.equal(isValidHand(h(3, 25), "tsumo"), true);
  assert.equal(isValidHand(h(1, 30), "ron"), true);
  assert.equal(isValidHand(h(0, 30), "ron"), false);
  assert.equal(isValidHand(h(0, 0, 1), "ron"), true);
});

test("符の計算", () => {
  // 門前ロン・役牌の暗刻（么九）・嵌張待ち：20+10+8+2=40
  assert.equal(calcFu({ ...EMPTY_FU, ankoTerminal: 1, singleWait: true }).fu, 40);
  // ツモ・中張の暗刻1つ：20+2+4=26 → 30
  assert.equal(calcFu({ ...EMPTY_FU, win: "tsumo", ankoSimple: 1 }).fu, 30);
  // 鳴いて順子だけのロン：20 → 30
  assert.equal(calcFu({ ...EMPTY_FU, win: "openRon" }).fu, 30);
  // 七対子・平和ツモ
  assert.equal(calcFu({ ...EMPTY_FU, special: "chiitoi" }).fu, 25);
  assert.equal(calcFu({ ...EMPTY_FU, special: "pinfu", win: "tsumo" }).fu, 20);
  assert.equal(calcFu({ ...EMPTY_FU, special: "pinfu", win: "menzenRon" }).fu, 30);
  // 暗槓（么九）＋暗刻（么九）＋門前ロン：20+10+32+8=70
  assert.equal(calcFu({ ...EMPTY_FU, ankanTerminal: 1, ankoTerminal: 1 }).fu, 70);
});
