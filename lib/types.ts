// アプリ全体で使うデータの形。
// 点数はすべて「点」の整数（100点単位）。成績の pt は 0.1 単位なので、10倍した整数（ptT）で持つ。

export type Mode = 3 | 4;

/** 対局のルール（対局ごとに写しを持つ。あとで部屋の既定を変えても、過去の成績は変わらない） */
export interface Rules {
  mode: Mode;
  /** 配給原点（持ち点） */
  startPoints: number;
  /** 返し点（オカの計算に使う） */
  returnPoints: number;
  /** 順位ウマ（1位から順に。単位は pt＝千点） */
  uma: number[];
  /** 東風戦か半荘戦か */
  length: "tonpu" | "hanchan";
  /** 切り上げ満貫（30符4翻・60符3翻を満貫にする） */
  kiriage: boolean;
  /** 13翻以上を数え役満にする（しない場合は三倍満） */
  kazoe: boolean;
  /** 飛び（0点未満）で終了の案内を出す */
  tobi: boolean;
  /** 1本場あたりの点数（ロンの時） */
  honbaRon: number;
  /** 1本場あたりの点数（ツモの時、払う人1人あたり） */
  honbaTsumoEach: number;
  /** ノーテン罰符の場の合計 */
  notenTotal: number;
  /** 3人麻雀のツモ：zon=ツモ損あり（4人の時と同じ額を2人が払う）／split=北家の分を2人で折半 */
  sanmaTsumo: "zon" | "split";
  /** 2人以上がロンした時、本場の点数を全員に払う（false なら放銃者に近い1人だけ） */
  honbaAllWinners: boolean;
  /** 終了時に残った供託を1位に渡す */
  potToTop: boolean;
}

/**
 * リーチの時の声の種類（m＝20代の男性／f＝20代の女性／girl＝元気な女性／senior＝60代の渋い男性）。
 * girl は、はじめ「女の子」の声だった時の名前。保存済みの設定がそのまま使えるように、名前は変えていない。
 * ここまでの4つは効果音つき。あとの4つは声だけ（quiet＝物静かな女の子／cool＝冷めた青年／old＝凄みのある老人／cat＝猫っぽい女の子）。
 */
export type PlayerVoice = "m" | "f" | "girl" | "senior" | "quiet" | "cool" | "old" | "cat";

/** 対局者 */
export interface Player {
  id: string;
  name: string;
  /** 読みがな・あだ名など（任意） */
  kana: string;
  memo: string;
  /** 目印の色（#RRGGBB） */
  color: string;
  createdAt: number;
  /** 論理削除 */
  deleted: boolean;
  /** この人がリーチした時の声。決めていない時は無し（鳴らす端末の「設定」の声になる） */
  voice?: PlayerVoice;
}

/** 和了の大きさ */
export interface HandValue {
  han: number;
  fu: number;
  /** 役満の倍数（1=役満、2=ダブル役満…）。0 なら翻・符で計算 */
  yakuman: number;
}

/** 元に戻すための控え */
export interface Snapshot {
  scores: number[];
  round: number;
  honba: number;
  pot: number;
  riichi: boolean[];
}

export type LogKind =
  | "riichi"
  | "riichi_cancel"
  | "ron"
  | "tsumo"
  | "draw"
  | "abort"
  | "chombo"
  | "transfer"
  | "edit";

/** 対局中の1操作の記録 */
export interface LogEntry {
  id: string;
  at: number;
  kind: LogKind;
  /** その操作が行われた局（例：東1局 0本場） */
  label: string;
  /** 内容（例：山田 ロン ← 佐藤 満貫 8,000） */
  text: string;
  /** 席ごとの増減 */
  deltas: number[];
  /** 操作後の点数 */
  after: number[];
  before: Snapshot;
}

/** 進行中の対局 */
export interface Game {
  id: string;
  rules: Rules;
  /** 席順（0 番が起家）。中身は対局者の ID */
  seats: string[];
  scores: number[];
  /** 何局目か（0=東1局、1=東2局…）。親の席は round % 人数 */
  round: number;
  honba: number;
  /** 供託（点） */
  pot: number;
  /** この局でリーチしているか（席ごと） */
  riichi: boolean[];
  startedAt: number;
  /** 操作のたびに増える番号（同時に操作された時の取り違えを防ぐ） */
  seq: number;
  log: LogEntry[];
}

/** 部屋（URL 1つ＝部屋1つ） */
export interface Room {
  id: string;
  name: string;
  /** 保存のたびに増える番号 */
  version: number;
  createdAt: number;
  updatedAt: number;
  players: Player[];
  game: Game | null;
  /** 次の対局の初期値（4人・3人それぞれの既定ルール） */
  defaults: { 4: Rules; 3: Rules };
  /** 直前の対局の席順とルール（「同じメンバーでもう一局」に使う） */
  lastSetup: { mode: Mode; seats: string[] } | null;
  /** 直前に記録した成績の ID（結果の表示に使う） */
  lastResultId: string | null;
  /** 成績が変わるたびに増える番号 */
  resultsRev: number;
}

export interface ResultEntry {
  playerId: string;
  /** 記録した時の名前（対局者を消しても成績の表示が残るように） */
  name: string;
  seat: number;
  points: number;
  /** 順位（1 始まり） */
  rank: number;
  /** 成績の pt を10倍した整数 */
  ptT: number;
}

/** 1対局の成績 */
export interface GameResult {
  id: string;
  /** 終了した日時 */
  at: number;
  startedAt: number | null;
  mode: Mode;
  rules: Rules;
  entries: ResultEntry[];
  source: "game" | "manual";
  note: string;
  /** 局ごとの記録（アプリで対局した時だけ） */
  log: { label: string; text: string; deltas: number[]; after: number[] }[];
  /** 論理削除 */
  deleted: boolean;
}

// ── 操作（画面 → サーバー）──────────────────────────────────────────

export type Action =
  | { type: "room_rename"; name: string }
  | { type: "player_add"; name: string; kana?: string; memo?: string; color?: string }
  | { type: "player_update"; id: string; name: string; kana: string; memo: string; color: string }
  | { type: "player_set_deleted"; id: string; deleted: boolean }
  | { type: "player_voice"; id: string; voice: PlayerVoice | null }
  | { type: "defaults_set"; rules: Rules }
  | { type: "game_start"; seats: string[]; rules: Rules }
  | { type: "game_cancel"; baseSeq: number }
  | { type: "riichi"; seat: number; on: boolean }
  | {
      type: "win";
      baseSeq: number;
      kind: "ron" | "tsumo";
      winners: { seat: number; hand: HandValue }[];
      loser: number | null;
    }
  | { type: "draw"; baseSeq: number; tenpai: boolean[]; nagashi: number[] }
  | { type: "abort"; baseSeq: number }
  | { type: "chombo"; baseSeq: number; seat: number }
  | { type: "transfer"; baseSeq: number; from: number; to: number; amount: number }
  | { type: "edit"; baseSeq: number; scores: number[]; round: number; honba: number; pot: number }
  | { type: "undo"; baseSeq: number }
  | { type: "game_end"; baseSeq: number; note?: string }
  | {
      type: "result_add";
      mode: Mode;
      rules: Rules;
      at: number;
      entries: { playerId: string; points: number }[];
      note?: string;
    }
  | { type: "result_set_deleted"; id: string; deleted: boolean }
  | { type: "result_note"; id: string; note: string };

/** 「供託」を受け渡しの相手に選ぶ時の番号 */
export const POT = -1;
