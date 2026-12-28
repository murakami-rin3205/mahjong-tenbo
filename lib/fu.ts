// 符の計算（点数計算機の「符を数える」で使う）。

export interface FuInput {
  /** 特別な形：なし／七対子／平和 */
  special: "none" | "chiitoi" | "pinfu";
  /** 和了り方 */
  win: "menzenRon" | "tsumo" | "openRon";
  /** 雀頭：役牌でない／役牌（+2）／連風牌（+4） */
  head: "none" | "yakuhai" | "double";
  /** 単騎・嵌張・辺張待ち（+2） */
  singleWait: boolean;
  /** 面子の数：明刻・暗刻・明槓・暗槓 ×（中張牌・么九牌） */
  minkoSimple: number;
  minkoTerminal: number;
  ankoSimple: number;
  ankoTerminal: number;
  minkanSimple: number;
  minkanTerminal: number;
  ankanSimple: number;
  ankanTerminal: number;
}

export const EMPTY_FU: FuInput = {
  special: "none",
  win: "menzenRon",
  head: "none",
  singleWait: false,
  minkoSimple: 0,
  minkoTerminal: 0,
  ankoSimple: 0,
  ankoTerminal: 0,
  minkanSimple: 0,
  minkanTerminal: 0,
  ankanSimple: 0,
  ankanTerminal: 0,
};

export interface FuResult {
  /** 切り上げ後の符 */
  fu: number;
  /** 内訳 */
  parts: { label: string; fu: number }[];
  /** 切り上げ前の合計 */
  raw: number;
}

export function meldCount(input: FuInput): number {
  return (
    input.minkoSimple +
    input.minkoTerminal +
    input.ankoSimple +
    input.ankoTerminal +
    input.minkanSimple +
    input.minkanTerminal +
    input.ankanSimple +
    input.ankanTerminal
  );
}

export function calcFu(input: FuInput): FuResult {
  if (input.special === "chiitoi") {
    return { fu: 25, raw: 25, parts: [{ label: "七対子（固定）", fu: 25 }] };
  }
  if (input.special === "pinfu") {
    if (input.win === "tsumo") return { fu: 20, raw: 20, parts: [{ label: "平和ツモ（固定）", fu: 20 }] };
    if (input.win === "menzenRon") {
      return {
        fu: 30,
        raw: 30,
        parts: [
          { label: "副底", fu: 20 },
          { label: "門前ロン", fu: 10 },
        ],
      };
    }
    return { fu: 30, raw: 20, parts: [{ label: "鳴いた平和形のロン（30符として扱う）", fu: 30 }] };
  }

  const parts: { label: string; fu: number }[] = [{ label: "副底", fu: 20 }];
  if (input.win === "menzenRon") parts.push({ label: "門前ロン", fu: 10 });
  if (input.win === "tsumo") parts.push({ label: "ツモ", fu: 2 });
  if (input.head === "yakuhai") parts.push({ label: "雀頭が役牌", fu: 2 });
  if (input.head === "double") parts.push({ label: "雀頭が連風牌", fu: 4 });
  if (input.singleWait) parts.push({ label: "単騎・嵌張・辺張待ち", fu: 2 });
  const melds: [number, string, number][] = [
    [input.minkoSimple, "明刻（中張牌）", 2],
    [input.minkoTerminal, "明刻（么九牌）", 4],
    [input.ankoSimple, "暗刻（中張牌）", 4],
    [input.ankoTerminal, "暗刻（么九牌）", 8],
    [input.minkanSimple, "明槓（中張牌）", 8],
    [input.minkanTerminal, "明槓（么九牌）", 16],
    [input.ankanSimple, "暗槓（中張牌）", 16],
    [input.ankanTerminal, "暗槓（么九牌）", 32],
  ];
  for (const [count, label, each] of melds) {
    if (count > 0) parts.push({ label: count > 1 ? `${label}×${count}` : label, fu: each * count });
  }
  const raw = parts.reduce((sum, p) => sum + p.fu, 0);
  let fu = Math.ceil(raw / 10) * 10;
  // 鳴いて20符のままロンした時は30符として扱う
  if (fu === 20 && input.win === "openRon") {
    parts.push({ label: "鳴いて20符のロンは30符", fu: 10 });
    fu = 30;
  }
  return { fu, raw, parts };
}
