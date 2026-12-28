// ルールの既定値と、入力されたルールの点検。
import type { Mode, Rules } from "./types.ts";

export const WINDS = ["東", "南", "西", "北"] as const;

/** 4人麻雀の一般的なルール（25,000点持ち・30,000点返し・ウマ10-20） */
export const DEFAULT_RULES_4: Rules = {
  mode: 4,
  startPoints: 25000,
  returnPoints: 30000,
  uma: [20, 10, -10, -20],
  length: "hanchan",
  kiriage: false,
  kazoe: true,
  tobi: true,
  honbaRon: 300,
  honbaTsumoEach: 100,
  notenTotal: 3000,
  sanmaTsumo: "zon",
  honbaAllWinners: false,
  potToTop: true,
};

/** 3人麻雀の一般的なルール（35,000点持ち・40,000点返し・ツモ損あり） */
export const DEFAULT_RULES_3: Rules = {
  mode: 3,
  startPoints: 35000,
  returnPoints: 40000,
  uma: [20, 0, -20],
  length: "hanchan",
  kiriage: false,
  kazoe: true,
  tobi: true,
  honbaRon: 300,
  honbaTsumoEach: 100,
  notenTotal: 2000,
  sanmaTsumo: "zon",
  honbaAllWinners: false,
  potToTop: true,
};

export function defaultRules(mode: Mode): Rules {
  return structuredClone(mode === 4 ? DEFAULT_RULES_4 : DEFAULT_RULES_3);
}

/** ウマの選択肢 */
export const UMA_PRESETS: Record<Mode, { label: string; uma: number[] }[]> = {
  4: [
    { label: "10-20", uma: [20, 10, -10, -20] },
    { label: "10-30", uma: [30, 10, -10, -30] },
    { label: "5-10", uma: [10, 5, -5, -10] },
    { label: "なし", uma: [0, 0, 0, 0] },
  ],
  3: [
    { label: "20", uma: [20, 0, -20] },
    { label: "10", uma: [10, 0, -10] },
    { label: "30", uma: [30, 0, -30] },
    { label: "なし", uma: [0, 0, 0] },
  ],
};

export class RuleError extends Error {}

function int(v: unknown, min: number, max: number, name: string): number {
  if (typeof v !== "number" || !Number.isFinite(v) || !Number.isInteger(v) || v < min || v > max) {
    throw new RuleError(`${name}の値が正しくありません。`);
  }
  return v;
}

/** 画面から届いたルールを点検して、きれいな形にして返す */
export function sanitizeRules(input: unknown): Rules {
  if (!input || typeof input !== "object") throw new RuleError("ルールが正しくありません。");
  const r = input as Record<string, unknown>;
  const mode = r.mode === 3 ? 3 : r.mode === 4 ? 4 : null;
  if (!mode) throw new RuleError("人数は3人か4人を選んでください。");
  const startPoints = int(r.startPoints, 1000, 200000, "持ち点");
  const returnPoints = int(r.returnPoints, 1000, 200000, "返し点");
  if (startPoints % 100 !== 0 || returnPoints % 100 !== 0) throw new RuleError("持ち点と返し点は100点単位で入力してください。");
  if (returnPoints < startPoints) throw new RuleError("返し点は持ち点以上にしてください。");
  if (!Array.isArray(r.uma) || r.uma.length !== mode) throw new RuleError("ウマは人数分を入力してください。");
  const uma = r.uma.map((u) => {
    if (typeof u !== "number" || !Number.isFinite(u) || Math.abs(u) > 500 || Math.round(u * 10) !== u * 10) {
      throw new RuleError("ウマの値が正しくありません。");
    }
    return u;
  });
  const honbaRon = int(r.honbaRon, 0, 10000, "本場の点数");
  const honbaTsumoEach = int(r.honbaTsumoEach, 0, 10000, "本場の点数");
  if (honbaRon % 100 !== 0 || honbaTsumoEach % 100 !== 0) throw new RuleError("本場の点数は100点単位で入力してください。");
  const notenTotal = int(r.notenTotal, 0, 30000, "ノーテン罰符");
  // テンパイの人数で割り切れる額にする（4人なら 1・2・3人、3人なら 1・2人で割る）
  const unit = mode === 4 ? 600 : 200;
  if (notenTotal % unit !== 0) throw new RuleError(`ノーテン罰符の合計は${unit}点の倍数で入力してください。`);
  return {
    mode,
    startPoints,
    returnPoints,
    uma,
    length: r.length === "tonpu" ? "tonpu" : "hanchan",
    kiriage: r.kiriage === true,
    kazoe: r.kazoe !== false,
    tobi: r.tobi !== false,
    honbaRon,
    honbaTsumoEach,
    notenTotal,
    sanmaTsumo: r.sanmaTsumo === "split" ? "split" : "zon",
    honbaAllWinners: r.honbaAllWinners === true,
    potToTop: r.potToTop !== false,
  };
}

/** 何局目かを「東1局」の形にする */
export function roundName(round: number, mode: Mode): string {
  const wind = WINDS[Math.floor(round / mode) % 4];
  return `${wind}${(round % mode) + 1}局`;
}

export function roundLabel(round: number, honba: number, mode: Mode): string {
  return `${roundName(round, mode)} ${honba}本場`;
}

/** 規定の局数（東風＝1周、半荘＝2周） */
export function plannedRounds(rules: Rules): number {
  return (rules.length === "tonpu" ? 1 : 2) * rules.mode;
}

/** ルールを1行にまとめる */
export function rulesSummary(rules: Rules): string {
  const parts = [
    `${rules.mode}人`,
    rules.length === "tonpu" ? "東風戦" : "半荘戦",
    `${rules.startPoints.toLocaleString("ja-JP")}点持ち`,
    `${rules.returnPoints.toLocaleString("ja-JP")}点返し`,
    `ウマ ${rules.uma.map((u) => (u > 0 ? `+${u}` : `${u}`)).join(" / ")}`,
  ];
  if (rules.mode === 3) parts.push(rules.sanmaTsumo === "zon" ? "ツモ損あり" : "ツモ損なし（折半）");
  if (rules.kiriage) parts.push("切り上げ満貫");
  if (!rules.tobi) parts.push("飛びなし");
  return parts.join("・");
}
