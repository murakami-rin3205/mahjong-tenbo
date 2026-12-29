// 部屋の状態を、1つの操作でどう変えるか（リーチ・和了・流局・成績の記録など）。
// 画面にもサーバーにも依存しない。画面側は同じ計算を「事前の確認表示」に使う。
import type {
  Action,
  Game,
  GameResult,
  HandValue,
  LogKind,
  Mode,
  Player,
  PlayerVoice,
  ResultEntry,
  Room,
  Rules,
  Snapshot,
} from "./types.ts";
import { POT } from "./types.ts";
import { handLabel, isValidHand, notenDeltas, ronPoints, tsumoPoints } from "./scoring.ts";
import { defaultRules, roundLabel, RuleError, sanitizeRules } from "./rules.ts";

/** 入力の誤りなど、利用者に伝えるエラー */
export class ActionError extends Error {}
/** ほかの人の操作と重なった */
export class ConflictError extends ActionError {}

export type ResultOp =
  | { type: "put"; result: GameResult }
  | { type: "patch"; id: string; patch: { deleted?: boolean; note?: string } };

export interface ApplyContext {
  now: number;
  newId: () => string;
}

export interface ApplyOutput {
  room: Room;
  resultOps: ResultOp[];
  /** 何も変わらなかった時は false（保存しない） */
  changed: boolean;
}

export const PLAYER_COLORS = [
  "#E4572E",
  "#2E86AB",
  "#3BA55D",
  "#8E5BD0",
  "#D99A0B",
  "#D6478F",
  "#1AA6A6",
  "#6B7280",
];

/**
 * リーチの時の声の種類。はじめの4つは効果音つき、あとの4つは声だけ。
 * 卓の真ん中に置いた時に自動で配る順でもある（効果音つきの4つを先に配る）。
 */
export const PLAYER_VOICES: PlayerVoice[] = ["m", "f", "girl", "senior", "quiet", "cool", "old", "cat"];

/**
 * 席ごとに違う声になるように割り当てる（1台を卓の真ん中に置いて、全員で使う時のため）。
 * 声を決めている人はその声のまま。決めていない人には、まだ誰も使っていない声を席の順に配る。
 * first は、配る時に最初に使う声（その端末の「設定」の声）。
 */
export function spreadVoices(chosen: (PlayerVoice | undefined)[], first?: PlayerVoice): PlayerVoice[] {
  const order = first ? [first, ...PLAYER_VOICES.filter((v) => v !== first)] : [...PLAYER_VOICES];
  const free = order.filter((v) => !chosen.includes(v));
  // 声の種類より席が多い時だけ、同じ声をもう一度使う（4人までなら起きない）
  const pool = free.length > 0 ? free : order;
  let next = 0;
  return chosen.map((v) => v ?? pool[next++ % pool.length]);
}

const MAX_PLAYERS = 200;
const RIICHI = 1000;

function fmt(n: number): string {
  const s = Math.abs(Math.round(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return n < 0 ? `-${s}` : s;
}

function cleanText(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
}

function isInt(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v);
}

export function newRoom(id: string, name: string, now: number): Room {
  return {
    id,
    name: cleanText(name, 30) || "麻雀部屋",
    version: 1,
    createdAt: now,
    updatedAt: now,
    players: [],
    game: null,
    defaults: { 4: defaultRules(4), 3: defaultRules(3) },
    lastSetup: null,
    lastResultId: null,
    resultsRev: 0,
  };
}

function playerName(room: Room, id: string): string {
  return room.players.find((p) => p.id === id)?.name ?? "（不明）";
}

function snapshot(g: Game): Snapshot {
  return { scores: [...g.scores], round: g.round, honba: g.honba, pot: g.pot, riichi: [...g.riichi] };
}

function needGame(room: Room): Game {
  if (!room.game) throw new ActionError("対局が始まっていません。");
  return room.game;
}

function checkSeq(g: Game, baseSeq: unknown): void {
  if (baseSeq !== g.seq) {
    throw new ConflictError("ほかの人が先に操作しました。最新の状態を表示したので、内容を確かめてからもう一度操作してください。");
  }
}

function checkSeat(g: Game, seat: unknown): number {
  if (!isInt(seat) || seat < 0 || seat >= g.seats.length) throw new ActionError("席の指定が正しくありません。");
  return seat;
}

function pushLog(g: Game, kind: LogKind, text: string, before: Snapshot, ctx: ApplyContext): void {
  g.log.push({
    id: ctx.newId(),
    at: ctx.now,
    kind,
    label: roundLabel(before.round, before.honba, g.rules.mode),
    text,
    deltas: g.scores.map((s, i) => s - before.scores[i]),
    after: [...g.scores],
    before,
  });
  g.seq += 1;
}

function checkHand(input: unknown, kind: "ron" | "tsumo"): HandValue {
  const h = (input ?? {}) as Record<string, unknown>;
  const hand: HandValue = {
    han: isInt(h.han) ? h.han : 0,
    fu: isInt(h.fu) ? h.fu : 0,
    yakuman: isInt(h.yakuman) ? h.yakuman : 0,
  };
  if (hand.yakuman < 0 || hand.yakuman > 6 || hand.han < 0 || hand.han > 99) throw new ActionError("翻数が正しくありません。");
  if (!isValidHand(hand, kind)) throw new ActionError("その翻と符の組み合わせはありません。翻と符を選び直してください。");
  return hand;
}

// ── 順位と成績（pt）────────────────────────────────────────────────

export interface Standing {
  /** 供託を足したあとの最終の点数 */
  points: number[];
  /** 順位（1 始まり） */
  rank: number[];
  /** pt を10倍した整数 */
  ptT: number[];
}

/**
 * 点数から順位と pt を出す。並びは起家からの席順で、同点は起家に近い人が上。
 * pt ＝（点数 − 返し点）÷ 1000 ＋ ウマ（＋1位にはオカ）
 */
export function standing(points: number[], rules: Rules, pot = 0): Standing {
  const n = points.length;
  const order = points.map((_, i) => i).sort((a, b) => points[b] - points[a] || a - b);
  const final = [...points];
  if (pot > 0 && rules.potToTop) final[order[0]] += pot;
  const okaT = ((rules.returnPoints - rules.startPoints) * n) / 100;
  const rank = new Array<number>(n).fill(0);
  const ptT = new Array<number>(n).fill(0);
  order.forEach((seat, i) => {
    rank[seat] = i + 1;
    ptT[seat] = Math.round((final[seat] - rules.returnPoints) / 100 + (rules.uma[i] ?? 0) * 10 + (i === 0 ? okaT : 0));
  });
  return { points: final, rank, ptT };
}

function buildEntries(room: Room, ids: string[], points: number[], rules: Rules, pot: number): ResultEntry[] {
  const st = standing(points, rules, pot);
  return ids.map((playerId, seat) => ({
    playerId,
    name: playerName(room, playerId),
    seat,
    points: st.points[seat],
    rank: st.rank[seat],
    ptT: st.ptT[seat],
  }));
}

// ── 対局中の計算 ───────────────────────────────────────────────────

function applyWin(room: Room, g: Game, a: Extract<Action, { type: "win" }>, ctx: ApplyContext): void {
  const n = g.seats.length;
  const rules = g.rules;
  const dealer = g.round % n;
  if (a.kind !== "ron" && a.kind !== "tsumo") throw new ActionError("和了の種類が正しくありません。");
  if (!Array.isArray(a.winners) || a.winners.length === 0) throw new ActionError("和了した人を選んでください。");
  const winners = a.winners.map((w) => ({ seat: checkSeat(g, w?.seat), hand: checkHand(w?.hand, a.kind) }));
  if (new Set(winners.map((w) => w.seat)).size !== winners.length) throw new ActionError("同じ人が2回選ばれています。");
  const before = snapshot(g);
  const name = (seat: number) => playerName(room, g.seats[seat]);
  let text: string;

  if (a.kind === "tsumo") {
    if (winners.length !== 1) throw new ActionError("ツモで和了できるのは1人です。");
    const w = winners[0];
    const isDealer = w.seat === dealer;
    const pay = tsumoPoints(w.hand, isDealer, rules);
    const honba = g.honba * rules.honbaTsumoEach;
    for (let s = 0; s < n; s++) {
      if (s === w.seat) continue;
      const amount = (isDealer || s !== dealer ? pay.fromChild : pay.fromDealer) + honba;
      g.scores[s] -= amount;
      g.scores[w.seat] += amount;
    }
    g.scores[w.seat] += g.pot;
    g.pot = 0;
    const each = isDealer ? `${fmt(pay.fromChild)}オール` : `${fmt(pay.fromChild)}-${fmt(pay.fromDealer)}`;
    text = `${name(w.seat)} ツモ ${handLabel(w.hand, rules)} ${each}`;
  } else {
    const loser = checkSeat(g, a.loser);
    if (winners.some((w) => w.seat === loser)) throw new ActionError("放銃した人と和了した人が同じです。");
    // 放銃者から見て順番が近い人から並べる（供託と本場は近い人が先に取る）
    winners.sort((x, y) => ((x.seat - loser + n) % n) - ((y.seat - loser + n) % n));
    const parts: string[] = [];
    winners.forEach((w, i) => {
      const base = ronPoints(w.hand, w.seat === dealer, rules);
      const honba = i === 0 || rules.honbaAllWinners ? g.honba * rules.honbaRon : 0;
      g.scores[loser] -= base + honba;
      g.scores[w.seat] += base + honba;
      parts.push(`${name(w.seat)} ロン ${handLabel(w.hand, rules)} ${fmt(base)}`);
    });
    g.scores[winners[0].seat] += g.pot;
    g.pot = 0;
    text = `${parts.join(" ／ ")} ← ${name(loser)}`;
  }

  g.riichi = g.riichi.map(() => false);
  if (winners.some((w) => w.seat === dealer)) {
    g.honba += 1; // 親の和了は連荘
  } else {
    g.round += 1;
    g.honba = 0;
  }
  pushLog(g, a.kind, text, before, ctx);
}

function applyDraw(room: Room, g: Game, a: Extract<Action, { type: "draw" }>, ctx: ApplyContext): void {
  const n = g.seats.length;
  const rules = g.rules;
  const dealer = g.round % n;
  if (!Array.isArray(a.tenpai) || a.tenpai.length !== n) throw new ActionError("テンパイの入力が正しくありません。");
  const tenpai = a.tenpai.map((t) => t === true);
  const nagashi = Array.isArray(a.nagashi) ? [...new Set(a.nagashi.map((s) => checkSeat(g, s)))].sort((x, y) => x - y) : [];
  const before = snapshot(g);
  const name = (seat: number) => playerName(room, g.seats[seat]);
  let text: string;

  if (nagashi.length > 0) {
    // 流し満貫：満貫のツモと同じ額を受け取る（本場と供託は動かさない）
    const mangan: HandValue = { han: 5, fu: 30, yakuman: 0 };
    for (const w of nagashi) {
      const isDealer = w === dealer;
      const pay = tsumoPoints(mangan, isDealer, rules);
      for (let s = 0; s < n; s++) {
        if (s === w) continue;
        const amount = isDealer || s !== dealer ? pay.fromChild : pay.fromDealer;
        g.scores[s] -= amount;
        g.scores[w] += amount;
      }
    }
    text = `流局・流し満貫（${nagashi.map(name).join("・")}）`;
  } else {
    const deltas = notenDeltas(tenpai, rules.notenTotal);
    deltas.forEach((d, i) => (g.scores[i] += d));
    const names = tenpai.map((t, i) => (t ? name(i) : "")).filter(Boolean);
    text =
      names.length === 0 ? "流局（全員ノーテン）" : names.length === n ? "流局（全員テンパイ）" : `流局（テンパイ：${names.join("・")}）`;
  }

  g.riichi = g.riichi.map(() => false); // リーチ棒は供託に残る
  if (!tenpai[dealer]) g.round += 1; // 親がノーテンなら親が流れる
  g.honba += 1;
  pushLog(g, "draw", text, before, ctx);
}

function applyChombo(room: Room, g: Game, seatInput: unknown, ctx: ApplyContext): void {
  const n = g.seats.length;
  const dealer = g.round % n;
  const seat = checkSeat(g, seatInput);
  const before = snapshot(g);
  // この局のリーチ棒は出した人に戻す
  g.riichi.forEach((on, s) => {
    if (on) {
      g.scores[s] += RIICHI;
      g.pot -= RIICHI;
    }
  });
  g.riichi = g.riichi.map(() => false);
  // 満貫払い（局はやり直し。親も本場もそのまま）
  for (let s = 0; s < n; s++) {
    if (s === seat) continue;
    const amount = seat === dealer || s === dealer ? 4000 : 2000;
    g.scores[seat] -= amount;
    g.scores[s] += amount;
  }
  pushLog(g, "chombo", `チョンボ（${playerName(room, g.seats[seat])}）満貫払い`, before, ctx);
}

function applyTransfer(room: Room, g: Game, a: Extract<Action, { type: "transfer" }>, ctx: ApplyContext): void {
  const from = a.from === POT ? POT : checkSeat(g, a.from);
  const to = a.to === POT ? POT : checkSeat(g, a.to);
  if (from === to) throw new ActionError("渡す人と受け取る人が同じです。");
  if (!isInt(a.amount) || a.amount <= 0 || a.amount % 100 !== 0 || a.amount > 1_000_000) {
    throw new ActionError("点数は100点単位で入力してください。");
  }
  if (from === POT && g.pot < a.amount) throw new ActionError("供託がその点数より少ないです。");
  const before = snapshot(g);
  if (from === POT) g.pot -= a.amount;
  else g.scores[from] -= a.amount;
  if (to === POT) g.pot += a.amount;
  else g.scores[to] += a.amount;
  const label = (s: number) => (s === POT ? "供託" : playerName(room, g.seats[s]));
  pushLog(g, "transfer", `受け渡し：${label(from)} → ${label(to)} ${fmt(a.amount)}`, before, ctx);
}

function applyEdit(g: Game, a: Extract<Action, { type: "edit" }>, ctx: ApplyContext): void {
  const n = g.seats.length;
  if (!Array.isArray(a.scores) || a.scores.length !== n) throw new ActionError("点数の入力が正しくありません。");
  for (const s of a.scores) {
    if (!isInt(s) || s % 100 !== 0 || Math.abs(s) > 10_000_000) throw new ActionError("点数は100点単位で入力してください。");
  }
  if (!isInt(a.round) || a.round < 0 || a.round >= n * 4) throw new ActionError("局の指定が正しくありません。");
  if (!isInt(a.honba) || a.honba < 0 || a.honba > 99) throw new ActionError("本場の数が正しくありません。");
  if (!isInt(a.pot) || a.pot < 0 || a.pot % 100 !== 0 || a.pot > 1_000_000) throw new ActionError("供託は100点単位で入力してください。");
  const before = snapshot(g);
  g.scores = [...a.scores];
  g.round = a.round;
  g.honba = a.honba;
  g.pot = a.pot;
  pushLog(g, "edit", "手動で修正", before, ctx);
}

/** 対局を終えた時の成績を作る */
export function finishGame(room: Room, g: Game, note: string, ctx: ApplyContext): GameResult {
  return {
    id: ctx.newId(),
    at: ctx.now,
    startedAt: g.startedAt,
    mode: g.rules.mode,
    rules: g.rules,
    entries: buildEntries(room, g.seats, g.scores, g.rules, g.pot),
    source: "game",
    note,
    log: g.log.map((l) => ({ label: l.label, text: l.text, deltas: l.deltas, after: l.after })),
    deleted: false,
  };
}

// ── 入口 ───────────────────────────────────────────────────────────

/** 操作を1つ当てはめて、新しい部屋の状態を返す（元の room は書き換えない） */
export function applyAction(input: Room, action: Action, ctx: ApplyContext): ApplyOutput {
  const room = structuredClone(input);
  const resultOps: ResultOp[] = [];
  let changed = true;
  try {
    changed = run(room, action, ctx, resultOps);
  } catch (err) {
    if (err instanceof RuleError) throw new ActionError(err.message);
    throw err;
  }
  if (changed) room.updatedAt = ctx.now;
  return { room, resultOps, changed };
}

function run(room: Room, action: Action, ctx: ApplyContext, resultOps: ResultOp[]): boolean {
  switch (action.type) {
    case "room_rename": {
      const name = cleanText(action.name, 30);
      if (!name) throw new ActionError("部屋の名前を入力してください。");
      room.name = name;
      return true;
    }

    case "player_add": {
      const name = cleanText(action.name, 20);
      if (!name) throw new ActionError("名前を入力してください。");
      if (room.players.some((p) => !p.deleted && p.name === name)) throw new ActionError("同じ名前の対局者がすでにいます。");
      if (room.players.length >= MAX_PLAYERS) throw new ActionError("対局者の登録数が上限に達しています。");
      const color = /^#[0-9a-fA-F]{6}$/.test(action.color ?? "")
        ? (action.color as string)
        : PLAYER_COLORS[room.players.length % PLAYER_COLORS.length];
      const player: Player = {
        id: ctx.newId(),
        name,
        kana: cleanText(action.kana, 30),
        memo: cleanText(action.memo, 100),
        color,
        createdAt: ctx.now,
        deleted: false,
      };
      room.players.push(player);
      return true;
    }

    case "player_update": {
      const p = room.players.find((x) => x.id === action.id);
      if (!p) throw new ActionError("対局者が見つかりません。");
      const name = cleanText(action.name, 20);
      if (!name) throw new ActionError("名前を入力してください。");
      if (room.players.some((x) => x.id !== p.id && !x.deleted && x.name === name)) {
        throw new ActionError("同じ名前の対局者がすでにいます。");
      }
      p.name = name;
      p.kana = cleanText(action.kana, 30);
      p.memo = cleanText(action.memo, 100);
      if (/^#[0-9a-fA-F]{6}$/.test(action.color ?? "")) p.color = action.color;
      return true;
    }

    case "player_set_deleted": {
      const p = room.players.find((x) => x.id === action.id);
      if (!p) throw new ActionError("対局者が見つかりません。");
      const deleted = action.deleted === true;
      if (deleted && room.game?.seats.includes(p.id)) throw new ActionError("対局中の人は削除できません。");
      if (!deleted && room.players.some((x) => x.id !== p.id && !x.deleted && x.name === p.name)) {
        throw new ActionError("同じ名前の対局者がいるため、元に戻せません。先に名前を変えてください。");
      }
      p.deleted = deleted;
      return true;
    }

    case "player_voice": {
      const p = room.players.find((x) => x.id === action.id);
      if (!p) throw new ActionError("対局者が見つかりません。");
      if (action.voice === null) {
        // 決めない（鳴らす端末の「設定」の声にする）
        if (p.voice === undefined) return false;
        delete p.voice;
        return true;
      }
      if (!PLAYER_VOICES.includes(action.voice)) throw new ActionError("声の種類が正しくありません。");
      if (p.voice === action.voice) return false;
      p.voice = action.voice;
      return true;
    }

    case "defaults_set": {
      const rules = sanitizeRules(action.rules);
      room.defaults[rules.mode] = rules;
      return true;
    }

    case "game_start": {
      if (room.game) throw new ActionError("すでに対局が始まっています。");
      const rules = sanitizeRules(action.rules);
      if (!Array.isArray(action.seats) || action.seats.length !== rules.mode) {
        throw new ActionError(`対局者を${rules.mode}人選んでください。`);
      }
      const seats = action.seats.map((id) => String(id));
      if (new Set(seats).size !== seats.length) throw new ActionError("同じ人が2回選ばれています。");
      for (const id of seats) {
        if (!room.players.some((p) => p.id === id && !p.deleted)) throw new ActionError("対局者が見つかりません。");
      }
      room.game = {
        id: ctx.newId(),
        rules,
        seats,
        scores: seats.map(() => rules.startPoints),
        round: 0,
        honba: 0,
        pot: 0,
        riichi: seats.map(() => false),
        startedAt: ctx.now,
        seq: 0,
        log: [],
      };
      room.defaults[rules.mode] = rules; // 使ったルールを次回の初期値にする
      room.lastSetup = { mode: rules.mode, seats };
      room.lastResultId = null;
      return true;
    }

    case "game_cancel": {
      const g = needGame(room);
      checkSeq(g, action.baseSeq);
      room.game = null;
      return true;
    }

    case "riichi": {
      const g = needGame(room);
      const seat = checkSeat(g, action.seat);
      const on = action.on === true;
      if (g.riichi[seat] === on) return false; // すでにその状態（2人が同時に押した時など）
      const before = snapshot(g);
      const name = playerName(room, g.seats[seat]);
      if (on) {
        g.scores[seat] -= RIICHI;
        g.pot += RIICHI;
        g.riichi[seat] = true;
        pushLog(g, "riichi", `${name} リーチ`, before, ctx);
      } else {
        g.scores[seat] += RIICHI;
        g.pot -= RIICHI;
        g.riichi[seat] = false;
        pushLog(g, "riichi_cancel", `${name} リーチ取り消し`, before, ctx);
      }
      return true;
    }

    case "win": {
      const g = needGame(room);
      checkSeq(g, action.baseSeq);
      applyWin(room, g, action, ctx);
      return true;
    }

    case "draw": {
      const g = needGame(room);
      checkSeq(g, action.baseSeq);
      applyDraw(room, g, action, ctx);
      return true;
    }

    case "abort": {
      const g = needGame(room);
      checkSeq(g, action.baseSeq);
      const before = snapshot(g);
      g.riichi = g.riichi.map(() => false);
      g.honba += 1;
      pushLog(g, "abort", "途中流局", before, ctx);
      return true;
    }

    case "chombo": {
      const g = needGame(room);
      checkSeq(g, action.baseSeq);
      applyChombo(room, g, action.seat, ctx);
      return true;
    }

    case "transfer": {
      const g = needGame(room);
      checkSeq(g, action.baseSeq);
      applyTransfer(room, g, action, ctx);
      return true;
    }

    case "edit": {
      const g = needGame(room);
      checkSeq(g, action.baseSeq);
      applyEdit(g, action, ctx);
      return true;
    }

    case "undo": {
      const g = needGame(room);
      checkSeq(g, action.baseSeq);
      const last = g.log.pop();
      if (!last) throw new ActionError("取り消せる操作がありません。");
      g.scores = [...last.before.scores];
      g.round = last.before.round;
      g.honba = last.before.honba;
      g.pot = last.before.pot;
      g.riichi = [...last.before.riichi];
      g.seq += 1;
      return true;
    }

    case "game_end": {
      const g = needGame(room);
      checkSeq(g, action.baseSeq);
      const result = finishGame(room, g, cleanText(action.note, 100), ctx);
      resultOps.push({ type: "put", result });
      room.game = null;
      room.lastResultId = result.id;
      room.resultsRev += 1;
      return true;
    }

    case "result_add": {
      const rules = sanitizeRules(action.rules);
      const mode: Mode = rules.mode;
      if (action.mode !== mode) throw new ActionError("人数とルールが合っていません。");
      if (!Array.isArray(action.entries) || action.entries.length !== mode) throw new ActionError(`${mode}人分の点数を入力してください。`);
      const ids = action.entries.map((e) => String(e?.playerId));
      if (new Set(ids).size !== ids.length) throw new ActionError("同じ人が2回選ばれています。");
      for (const id of ids) {
        if (!room.players.some((p) => p.id === id)) throw new ActionError("対局者を選んでください。");
      }
      const points = action.entries.map((e) => e?.points);
      for (const p of points) {
        if (!isInt(p) || p % 100 !== 0 || Math.abs(p) > 10_000_000) throw new ActionError("点数は100点単位で入力してください。");
      }
      const at = isInt(action.at) && action.at > 946_684_800_000 && action.at < ctx.now + 86_400_000 ? action.at : ctx.now;
      const result: GameResult = {
        id: ctx.newId(),
        at,
        startedAt: null,
        mode,
        rules,
        entries: buildEntries(room, ids, points as number[], rules, 0),
        source: "manual",
        note: cleanText(action.note, 100),
        log: [],
        deleted: false,
      };
      resultOps.push({ type: "put", result });
      room.resultsRev += 1;
      return true;
    }

    case "result_set_deleted": {
      if (typeof action.id !== "string") throw new ActionError("成績が見つかりません。");
      resultOps.push({ type: "patch", id: action.id, patch: { deleted: action.deleted === true } });
      room.resultsRev += 1;
      return true;
    }

    case "result_note": {
      if (typeof action.id !== "string") throw new ActionError("成績が見つかりません。");
      resultOps.push({ type: "patch", id: action.id, patch: { note: cleanText(action.note, 100) } });
      room.resultsRev += 1;
      return true;
    }

    default:
      throw new ActionError("その操作はできません。");
  }
}

/** 画面での事前確認用：操作を仮に当てはめて、点数の増減などを返す（エラーなら理由を返す） */
export function simulate(
  room: Room,
  action: Action,
): { ok: true; room: Room; deltas: number[]; result: GameResult | null } | { ok: false; error: string } {
  try {
    let n = 0;
    const out = applyAction(room, action, { now: Date.now(), newId: () => `sim${n++}` });
    const before = room.game?.scores ?? [];
    const after = out.room.game?.scores ?? before;
    const put = out.resultOps.find((op) => op.type === "put");
    return {
      ok: true,
      room: out.room,
      deltas: after.map((s, i) => s - (before[i] ?? 0)),
      result: put && put.type === "put" ? put.result : null,
    };
  } catch (err) {
    if (err instanceof ActionError) return { ok: false, error: err.message };
    throw err;
  }
}

/** 対局を終える目安になっているか（規定の局が終わった／誰かが飛んだ） */
/** 対局を終えてよい状態かどうか（tobi＝飛びが出た／finished＝規定の局が終わった） */
export function endReason(g: Game): "tobi" | "finished" | null {
  const n = g.seats.length;
  const planned = (g.rules.length === "tonpu" ? 1 : 2) * n;
  if (g.rules.tobi && g.scores.some((s) => s < 0)) return "tobi";
  if (g.round >= planned) return "finished";
  return null;
}

export function endHint(g: Game): string | null {
  const reason = endReason(g);
  if (reason === "tobi") return "持ち点が0点を下回った人がいます（飛び）。";
  if (reason === "finished") return "規定の局がすべて終わりました。";
  return null;
}
