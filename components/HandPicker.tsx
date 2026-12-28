"use client";
// 和了の大きさ（翻・符）を選ぶ部品。対局中の入力と点数計算機の両方で使う。
import { basePoints, isValidHand, ronPoints, tsumoPoints } from "@/lib/scoring";
import { fmt } from "@/lib/format";
import type { HandValue, Rules } from "@/lib/types";

/** 画面で選んでいる途中の値（翻がまだ選ばれていない時は null） */
export interface HandDraft {
  han: number | null;
  fu: number;
  yakuman: number;
}

export const EMPTY_HAND: HandDraft = { han: null, fu: 30, yakuman: 0 };

export function toHand(d: HandDraft): HandValue | null {
  if (d.yakuman > 0) return { han: 0, fu: 0, yakuman: d.yakuman };
  if (d.han === null) return null;
  return { han: d.han, fu: d.fu, yakuman: 0 };
}

const FU_LIST = [20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110];
const HANS = [1, 2, 3, 4];
const LIMITS: { label: string; han: number; yakuman: number }[] = [
  { label: "満貫", han: 5, yakuman: 0 },
  { label: "跳満", han: 6, yakuman: 0 },
  { label: "倍満", han: 8, yakuman: 0 },
  { label: "三倍満", han: 11, yakuman: 0 },
  { label: "役満", han: 0, yakuman: 1 },
  { label: "W役満", han: 0, yakuman: 2 },
];

/** 選んだ内容の呼び名（例：30符3翻／満貫（40符4翻）／役満） */
export function handLabel(hand: HandValue, rules: Rules): string {
  const limit = basePoints(hand, rules).limit;
  if (!limit) return `${hand.fu}符${hand.han}翻`;
  return hand.yakuman === 0 && hand.han < 5 ? `${limit}（${hand.fu}符${hand.han}翻）` : limit;
}

/** 選んだ内容の点数を言葉にする（例：ロン 3,900点／ツモ 1,000-2,000） */
export function pointsText(hand: HandValue, kind: "ron" | "tsumo", isDealer: boolean, rules: Rules): string {
  if (kind === "ron") return `${fmt(ronPoints(hand, isDealer, rules))}点`;
  const p = tsumoPoints(hand, isDealer, rules);
  return isDealer ? `${fmt(p.fromChild)}点オール` : `子 ${fmt(p.fromChild)}点・親 ${fmt(p.fromDealer)}点`;
}

export function HandPicker({
  value,
  onChange,
  kind,
  isDealer,
  rules,
  hideResult,
}: {
  value: HandDraft;
  onChange: (v: HandDraft) => void;
  kind: "ron" | "tsumo";
  isDealer: boolean;
  rules: Rules;
  /** 点数の表示を、この部品の外（確定ボタンの上など）に出す時 */
  hideResult?: boolean;
}) {
  const isLimit = value.yakuman > 0 || (value.han !== null && value.han >= 5);
  const hand = toHand(value);
  const valid = hand ? isValidHand(hand, kind) : false;

  const pickHan = (han: number) => {
    // 符が合わなくなる時は、近い有効な符に直す
    let fu = value.fu;
    if (!isValidHand({ han, fu, yakuman: 0 }, kind)) fu = 30;
    onChange({ han, fu, yakuman: 0 });
  };

  return (
    <div className="hand-picker">
      <div className="pick-grid han" role="group" aria-label="翻数">
        {HANS.map((h) => (
          <button
            key={h}
            type="button"
            className={`pick${value.yakuman === 0 && value.han === h ? " on" : ""}`}
            aria-pressed={value.yakuman === 0 && value.han === h}
            onClick={() => pickHan(h)}
          >
            {h}翻
          </button>
        ))}
        {LIMITS.map((l) => {
          const on = l.yakuman > 0 ? value.yakuman === l.yakuman : value.yakuman === 0 && value.han === l.han;
          return (
            <button
              key={l.label}
              type="button"
              className={`pick${on ? " on" : ""}`}
              aria-pressed={on}
              onClick={() => onChange({ han: l.yakuman > 0 ? null : l.han, fu: value.fu, yakuman: l.yakuman })}
            >
              {l.label}
            </button>
          );
        })}
      </div>
      {!isLimit ? (
        <div className="pick-grid fu" role="group" aria-label="符">
          {FU_LIST.map((fu) => {
            const ok = value.han === null ? true : isValidHand({ han: value.han, fu, yakuman: 0 }, kind);
            return (
              <button
                key={fu}
                type="button"
                className={`pick small${value.fu === fu ? " on" : ""}`}
                aria-pressed={value.fu === fu}
                disabled={!ok}
                onClick={() => onChange({ ...value, fu })}
              >
                {fu}符
              </button>
            );
          })}
        </div>
      ) : null}
      {hideResult ? null : (
        <div className="hand-result" aria-live="polite">
          {hand && valid ? (
            <>
              <span className="hand-name">{handLabel(hand, rules)}</span>
              <span className="hand-points">{pointsText(hand, kind, isDealer, rules)}</span>
            </>
          ) : (
            <span className="muted">翻{isLimit ? "" : "と符"}を選んでください</span>
          )}
        </div>
      )}
    </div>
  );
}
