// 点数計算（翻・符 → 点数 → 誰が誰にいくら払うか）。
// 画面にもサーバーにも依存しない、純粋な計算だけを置く。
import type { HandValue, Rules } from "./types.ts";

/** 100点単位に切り上げ */
export function ceil100(n: number): number {
  return Math.ceil(n / 100) * 100;
}

export interface BaseInfo {
  /** 基本点 */
  base: number;
  /** 満貫・跳満などの呼び名（満貫未満は空） */
  limit: string;
}

type ScoreRules = Pick<Rules, "kiriage" | "kazoe">;

/** 翻・符から基本点を出す */
export function basePoints(hand: HandValue, rules: ScoreRules): BaseInfo {
  if (hand.yakuman > 0) {
    const names = ["", "役満", "ダブル役満", "トリプル役満"];
    return { base: 8000 * hand.yakuman, limit: names[hand.yakuman] ?? `${hand.yakuman}倍役満` };
  }
  const han = hand.han;
  if (han >= 13) return rules.kazoe ? { base: 8000, limit: "数え役満" } : { base: 6000, limit: "三倍満" };
  if (han >= 11) return { base: 6000, limit: "三倍満" };
  if (han >= 8) return { base: 4000, limit: "倍満" };
  if (han >= 6) return { base: 3000, limit: "跳満" };
  if (han >= 5) return { base: 2000, limit: "満貫" };
  const raw = hand.fu * 2 ** (han + 2);
  if (raw >= 2000) return { base: 2000, limit: "満貫" };
  if (rules.kiriage && raw >= 1920) return { base: 2000, limit: "満貫" };
  return { base: raw, limit: "" };
}

/** 和了の大きさを言葉にする（例：30符3翻、満貫） */
export function handLabel(hand: HandValue, rules: ScoreRules): string {
  const { limit } = basePoints(hand, rules);
  if (hand.yakuman > 0) return limit;
  if (hand.han >= 5) return limit;
  return limit ? `${limit}（${hand.fu}符${hand.han}翻）` : `${hand.fu}符${hand.han}翻`;
}

/** その翻・符の組み合わせが実際にあり得るか（点数表に無い組み合わせを選べないようにする） */
export function isValidHand(hand: HandValue, kind: "ron" | "tsumo"): boolean {
  if (hand.yakuman > 0) return true;
  if (hand.han < 1) return false;
  if (hand.han >= 5) return true;
  const fu = hand.fu;
  if (fu === 20) return kind === "tsumo" && hand.han >= 2; // 20符は平和ツモだけ
  if (fu === 25) return kind === "ron" ? hand.han >= 2 : hand.han >= 3; // 七対子
  if (fu < 30 || fu > 110 || fu % 10 !== 0) return false;
  return true;
}

export interface TsumoPay {
  /** 親が払う額（和了者が親の時は 0） */
  fromDealer: number;
  /** 子が1人あたり払う額 */
  fromChild: number;
  /** 受け取る合計 */
  total: number;
}

/** ロンの点数（本場・供託は含まない） */
export function ronPoints(hand: HandValue, winnerIsDealer: boolean, rules: ScoreRules): number {
  const { base } = basePoints(hand, rules);
  return ceil100(base * (winnerIsDealer ? 6 : 4));
}

/** ツモの支払い（本場・供託は含まない） */
export function tsumoPoints(
  hand: HandValue,
  winnerIsDealer: boolean,
  rules: ScoreRules & Pick<Rules, "mode" | "sanmaTsumo">,
): TsumoPay {
  const { base } = basePoints(hand, rules);
  if (rules.mode === 4) {
    if (winnerIsDealer) {
      const each = ceil100(base * 2);
      return { fromDealer: 0, fromChild: each, total: each * 3 };
    }
    const d = ceil100(base * 2);
    const c = ceil100(base);
    return { fromDealer: d, fromChild: c, total: d + c * 2 };
  }
  // 3人麻雀
  if (rules.sanmaTsumo === "split") {
    // 北家がいない分を、払う2人で半分ずつ持つ
    if (winnerIsDealer) {
      const each = ceil100(base * 3);
      return { fromDealer: 0, fromChild: each, total: each * 2 };
    }
    const d = ceil100(base * 2 + base / 2);
    const c = ceil100(base + base / 2);
    return { fromDealer: d, fromChild: c, total: d + c };
  }
  // ツモ損あり：4人の時と同じ額を、いる2人だけが払う
  if (winnerIsDealer) {
    const each = ceil100(base * 2);
    return { fromDealer: 0, fromChild: each, total: each * 2 };
  }
  const d = ceil100(base * 2);
  const c = ceil100(base);
  return { fromDealer: d, fromChild: c, total: d + c };
}

/** ノーテン罰符の増減（全員テンパイ・全員ノーテンなら動かない） */
export function notenDeltas(tenpai: boolean[], total: number): number[] {
  const n = tenpai.length;
  const t = tenpai.filter(Boolean).length;
  if (t === 0 || t === n) return tenpai.map(() => 0);
  const get = total / t;
  const pay = total / (n - t);
  return tenpai.map((x) => (x ? get : -pay));
}

/** 点数早見表の1マス */
export interface TableCell {
  ron: number;
  tsumo: TsumoPay;
  limit: string;
}

export function tableCell(
  han: number,
  fu: number,
  winnerIsDealer: boolean,
  rules: ScoreRules & Pick<Rules, "mode" | "sanmaTsumo">,
): TableCell {
  const hand: HandValue = { han, fu, yakuman: 0 };
  return {
    ron: ronPoints(hand, winnerIsDealer, rules),
    tsumo: tsumoPoints(hand, winnerIsDealer, rules),
    limit: basePoints(hand, rules).limit,
  };
}
