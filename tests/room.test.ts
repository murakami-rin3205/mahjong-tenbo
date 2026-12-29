import { test } from "node:test";
import assert from "node:assert/strict";
import { ActionError, applyAction, ConflictError, endHint, endReason, newRoom, spreadVoices, standing } from "../lib/room.ts";
import type { ApplyContext, ResultOp } from "../lib/room.ts";
import { defaultRules } from "../lib/rules.ts";
import { POT } from "../lib/types.ts";
import type { Action, GameResult, Mode, Room, Rules } from "../lib/types.ts";

let counter = 0;
const ctx: ApplyContext = { now: 1_800_000_000_000, newId: () => `id${counter++}` };
const h = (han: number, fu: number, yakuman = 0) => ({ han, fu, yakuman });

/** 操作を順に当てはめる小さな道具 */
class Table {
  room: Room;
  ops: ResultOp[] = [];
  constructor(mode: Mode, rules: Partial<Rules> = {}) {
    let room = newRoom("testroom", "テスト", ctx.now);
    for (const name of ["A", "B", "C", "D"]) {
      room = applyAction(room, { type: "player_add", name }, ctx).room;
    }
    const seats = room.players.slice(0, mode).map((p) => p.id);
    room = applyAction(room, { type: "game_start", seats, rules: { ...defaultRules(mode), ...rules } }, ctx).room;
    this.room = room;
  }
  get g() {
    if (!this.room.game) throw new Error("no game");
    return this.room.game;
  }
  do(action: Action) {
    const out = applyAction(this.room, action, ctx);
    this.room = out.room;
    this.ops.push(...out.resultOps);
    return out;
  }
  ron(winner: number, loser: number, han: number, fu: number) {
    return this.do({ type: "win", baseSeq: this.g.seq, kind: "ron", winners: [{ seat: winner, hand: h(han, fu) }], loser });
  }
  tsumo(winner: number, han: number, fu: number) {
    return this.do({ type: "win", baseSeq: this.g.seq, kind: "tsumo", winners: [{ seat: winner, hand: h(han, fu) }], loser: null });
  }
  draw(tenpai: boolean[], nagashi: number[] = []) {
    return this.do({ type: "draw", baseSeq: this.g.seq, tenpai, nagashi });
  }
  sum() {
    return this.g.scores.reduce((a, b) => a + b, 0) + this.g.pot;
  }
}

test("子のロンで親が流れる", () => {
  const t = new Table(4);
  t.ron(1, 2, 3, 30);
  assert.deepEqual(t.g.scores, [25000, 28900, 21100, 25000]);
  assert.equal(t.g.round, 1);
  assert.equal(t.g.honba, 0);
  assert.equal(t.g.log.at(-1)?.label, "東1局 0本場");
});

test("親のツモは連荘で本場が増え、次の和了に本場がつく", () => {
  const t = new Table(4);
  t.tsumo(0, 5, 30); // 親の満貫ツモ 4000オール
  assert.deepEqual(t.g.scores, [37000, 21000, 21000, 21000]);
  assert.equal(t.g.round, 0);
  assert.equal(t.g.honba, 1);
  t.tsumo(1, 3, 30); // 子 1000-2000 の1本場 → 1100-2100
  assert.deepEqual(t.g.scores, [34900, 25300, 19900, 19900]);
  assert.equal(t.g.round, 1);
  assert.equal(t.g.honba, 0);
  assert.equal(t.sum(), 100000);
});

test("リーチ棒は供託になり、和了した人が取る", () => {
  const t = new Table(4);
  t.do({ type: "riichi", seat: 1, on: true });
  t.do({ type: "riichi", seat: 2, on: true });
  assert.equal(t.g.pot, 2000);
  assert.deepEqual(t.g.scores, [25000, 24000, 24000, 25000]);
  // 同じ人がもう一度押しても変わらない
  assert.equal(t.do({ type: "riichi", seat: 1, on: true }).changed, false);
  t.ron(3, 1, 2, 30); // 2000 + 供託2000
  assert.deepEqual(t.g.scores, [25000, 22000, 24000, 29000]);
  assert.equal(t.g.pot, 0);
  assert.deepEqual(t.g.riichi, [false, false, false, false]);
  assert.equal(t.sum(), 100000);
});

test("リーチの取り消し", () => {
  const t = new Table(4);
  t.do({ type: "riichi", seat: 0, on: true });
  t.do({ type: "riichi", seat: 0, on: false });
  assert.deepEqual(t.g.scores, [25000, 25000, 25000, 25000]);
  assert.equal(t.g.pot, 0);
});

test("流局：親テンパイは連荘、親ノーテンは親流れ。どちらも本場が増える", () => {
  const t = new Table(4);
  t.do({ type: "riichi", seat: 0, on: true });
  t.draw([true, false, false, true]);
  assert.deepEqual(t.g.scores, [25500, 23500, 23500, 26500]);
  assert.equal(t.g.pot, 1000); // リーチ棒は残る
  assert.equal(t.g.round, 0);
  assert.equal(t.g.honba, 1);
  t.draw([false, true, false, false]);
  assert.equal(t.g.round, 1);
  assert.equal(t.g.honba, 2);
  // 次の和了は2本場と供託つき（子30符1翻ロン 1000 + 600 + 供託1000）
  t.ron(2, 3, 1, 30);
  assert.equal(t.g.log.at(-1)?.deltas[2], 2600);
  assert.equal(t.g.log.at(-1)?.deltas[3], -1600);
  assert.equal(t.sum(), 100000);
});

test("途中流局は親も局もそのままで本場だけ増える", () => {
  const t = new Table(4);
  t.do({ type: "abort", baseSeq: t.g.seq });
  assert.equal(t.g.round, 0);
  assert.equal(t.g.honba, 1);
});

test("ダブロン：供託と本場は放銃者に近い人が取る", () => {
  const t = new Table(4);
  t.draw([true, true, true, true]); // 1本場にする（全員テンパイ）
  t.do({ type: "riichi", seat: 3, on: true });
  // 3番が放銃。和了は 1番（3翻30符）と 0番＝親（1翻30符）。3番から見て近いのは 0番
  t.do({
    type: "win",
    baseSeq: t.g.seq,
    kind: "ron",
    winners: [
      { seat: 1, hand: h(3, 30) },
      { seat: 0, hand: h(1, 30) },
    ],
    loser: 3,
  });
  // 0番：1500 + 300 + 供託1000、1番：3900、3番：リーチ1000 + 1800 + 3900
  assert.deepEqual(t.g.scores, [27800, 28900, 25000, 18300]);
  assert.equal(t.g.round, 0); // 親が和了しているので連荘
  assert.equal(t.g.honba, 2);
  assert.equal(t.sum(), 100000);
});

test("ダブロンで本場を全員に払う設定", () => {
  const t = new Table(4, { honbaAllWinners: true });
  t.draw([true, true, true, true]);
  t.do({
    type: "win",
    baseSeq: t.g.seq,
    kind: "ron",
    winners: [
      { seat: 1, hand: h(3, 30) },
      { seat: 2, hand: h(1, 30) },
    ],
    loser: 3,
  });
  assert.deepEqual(t.g.scores, [25000, 29200, 26300, 19500]);
});

test("流し満貫", () => {
  const t = new Table(4);
  t.draw([false, false, false, false], [2]); // 子の流し満貫：親4000・子2000
  assert.deepEqual(t.g.scores, [21000, 23000, 33000, 23000]);
  assert.equal(t.g.round, 1); // 親ノーテンなので親流れ
  assert.equal(t.g.honba, 1);
});

test("チョンボは満貫払いで、リーチ棒を戻して局はそのまま", () => {
  const t = new Table(4);
  t.do({ type: "riichi", seat: 1, on: true });
  t.do({ type: "chombo", baseSeq: t.g.seq, seat: 1 }); // 子のチョンボ：親に4000、子に2000ずつ
  assert.deepEqual(t.g.scores, [29000, 17000, 27000, 27000]);
  assert.equal(t.g.pot, 0);
  assert.equal(t.g.round, 0);
  assert.equal(t.g.honba, 0);
  t.do({ type: "chombo", baseSeq: t.g.seq, seat: 0 }); // 親のチョンボ：4000オール
  assert.deepEqual(t.g.scores, [17000, 21000, 31000, 31000]);
});

test("点棒の受け渡しと供託", () => {
  const t = new Table(4);
  t.do({ type: "transfer", baseSeq: t.g.seq, from: 0, to: 3, amount: 5000 });
  t.do({ type: "transfer", baseSeq: t.g.seq, from: 1, to: POT, amount: 1000 });
  assert.deepEqual(t.g.scores, [20000, 24000, 25000, 30000]);
  assert.equal(t.g.pot, 1000);
  t.do({ type: "transfer", baseSeq: t.g.seq, from: POT, to: 2, amount: 1000 });
  assert.equal(t.g.scores[2], 26000);
  assert.throws(() => t.do({ type: "transfer", baseSeq: t.g.seq, from: POT, to: 2, amount: 1000 }), ActionError);
  assert.throws(() => t.do({ type: "transfer", baseSeq: t.g.seq, from: 0, to: 1, amount: 150 }), ActionError);
});

test("元に戻す", () => {
  const t = new Table(4);
  t.do({ type: "riichi", seat: 1, on: true });
  t.ron(0, 1, 4, 30);
  t.do({ type: "undo", baseSeq: t.g.seq });
  assert.deepEqual(t.g.scores, [25000, 24000, 25000, 25000]);
  assert.equal(t.g.pot, 1000);
  assert.deepEqual(t.g.riichi, [false, true, false, false]);
  assert.equal(t.g.honba, 0);
  t.do({ type: "undo", baseSeq: t.g.seq });
  assert.deepEqual(t.g.scores, [25000, 25000, 25000, 25000]);
  assert.throws(() => t.do({ type: "undo", baseSeq: t.g.seq }), ActionError);
});

test("ほかの人が先に操作していたら受け付けない", () => {
  const t = new Table(4);
  const stale = t.g.seq;
  t.ron(1, 2, 1, 30);
  assert.throws(
    () => t.do({ type: "win", baseSeq: stale, kind: "ron", winners: [{ seat: 1, hand: h(1, 30) }], loser: 2 }),
    ConflictError,
  );
});

test("3人麻雀：ツモ損ありと罰符2000点", () => {
  const t = new Table(3);
  assert.deepEqual(t.g.scores, [35000, 35000, 35000]);
  t.tsumo(1, 5, 30); // 子の満貫ツモ：親4000・子2000
  assert.deepEqual(t.g.scores, [31000, 41000, 33000]);
  assert.equal(t.g.round, 1);
  t.draw([true, false, false]);
  assert.deepEqual(t.g.scores, [33000, 40000, 32000]);
  assert.equal(t.g.round, 2); // 親（1番）がノーテン
  assert.equal(t.g.log.at(-1)?.label, "東2局 0本場");
  assert.equal(t.sum(), 105000);
});

test("対局終了：順位と pt（25000持ち30000返し・ウマ10-20）", () => {
  const t = new Table(4);
  t.do({ type: "edit", baseSeq: t.g.seq, scores: [42300, 31200, 18500, 7000], round: 7, honba: 0, pot: 1000 });
  t.do({ type: "game_end", baseSeq: t.g.seq });
  assert.equal(t.room.game, null);
  const put = t.ops.find((o) => o.type === "put");
  assert.ok(put && put.type === "put");
  const r: GameResult = put.result;
  // 供託1000は1位へ。1位：(43300-30000)/1000 + 20 + オカ20 = +53.3
  assert.deepEqual(
    r.entries.map((e) => [e.name, e.points, e.rank, e.ptT]),
    [
      ["A", 43300, 1, 533],
      ["B", 31200, 2, 112],
      ["C", 18500, 3, -215],
      ["D", 7000, 4, -430],
    ],
  );
  assert.equal(r.entries.reduce((s, e) => s + e.ptT, 0), 0);
  assert.equal(t.room.lastResultId, r.id);
  assert.equal(t.room.resultsRev, 1);
});

test("同点は起家に近い人が上の順位", () => {
  const st = standing([25000, 30000, 30000, 15000], defaultRules(4));
  assert.deepEqual(st.rank, [3, 1, 2, 4]);
  assert.deepEqual(st.ptT, [-150, 400, 100, -350]);
});

test("3人麻雀の pt（35000持ち40000返し・ウマ20）", () => {
  const st = standing([50000, 35000, 20000], defaultRules(3));
  // 1位：+10 +20 +オカ15 = +45、2位：-5、3位：-20-20 = -40
  assert.deepEqual(st.ptT, [450, -50, -400]);
});

test("終了の目安", () => {
  const t = new Table(4);
  assert.equal(endHint(t.g), null);
  assert.equal(endReason(t.g), null);
  t.do({ type: "edit", baseSeq: t.g.seq, scores: [50000, 25000, 26000, -1000], round: 2, honba: 0, pot: 0 });
  assert.match(endHint(t.g) ?? "", /飛び/);
  assert.equal(endReason(t.g), "tobi");
  t.do({ type: "edit", baseSeq: t.g.seq, scores: [25000, 25000, 25000, 25000], round: 8, honba: 0, pot: 0 });
  assert.match(endHint(t.g) ?? "", /規定の局/);
  assert.equal(endReason(t.g), "finished");
});

test("結果だけを手入力で記録できる", () => {
  let room = newRoom("r", "テスト", ctx.now);
  for (const name of ["A", "B", "C"]) room = applyAction(room, { type: "player_add", name }, ctx).room;
  const out = applyAction(
    room,
    {
      type: "result_add",
      mode: 3,
      rules: defaultRules(3),
      at: ctx.now - 1000,
      entries: room.players.map((p, i) => ({ playerId: p.id, points: [20000, 50000, 35000][i] })),
    },
    ctx,
  );
  const put = out.resultOps[0];
  assert.ok(put.type === "put");
  assert.deepEqual(
    put.result.entries.map((e) => e.rank),
    [3, 1, 2],
  );
  assert.equal(put.result.source, "manual");
});

test("入力の誤りは受け付けない", () => {
  const t = new Table(4);
  assert.throws(() => t.ron(1, 1, 1, 30), ActionError); // 放銃者＝和了者
  assert.throws(() => t.ron(1, 2, 1, 20), ActionError); // 1翻20符は無い
  assert.throws(() => t.do({ type: "riichi", seat: 9, on: true }), ActionError);
  assert.throws(() => t.do({ type: "game_start", seats: t.g.seats, rules: defaultRules(4) }), ActionError);
  let room = newRoom("r", "", ctx.now);
  room = applyAction(room, { type: "player_add", name: "A" }, ctx).room;
  assert.throws(() => applyAction(room, { type: "player_add", name: " A " }, ctx), ActionError);
  assert.throws(() => applyAction(room, { type: "player_add", name: "   " }, ctx), ActionError);
});

test("対局者ごとにリーチの声を決められる", () => {
  let room = newRoom("r", "", ctx.now);
  room = applyAction(room, { type: "player_add", name: "A" }, ctx).room;
  room = applyAction(room, { type: "player_add", name: "B" }, ctx).room;
  const [a, b] = room.players;
  assert.equal(a.voice, undefined); // はじめは決めていない

  room = applyAction(room, { type: "player_voice", id: a.id, voice: "girl" }, ctx).room;
  room = applyAction(room, { type: "player_voice", id: b.id, voice: "senior" }, ctx).room;
  assert.equal(room.players[0].voice, "girl");
  assert.equal(room.players[1].voice, "senior");

  // 名前などを変えても、声はそのまま
  room = applyAction(room, { type: "player_update", id: a.id, name: "A2", kana: "", memo: "", color: a.color }, ctx).room;
  assert.equal(room.players[0].voice, "girl");

  // 同じ声をもう一度選んでも、変わらない
  assert.equal(applyAction(room, { type: "player_voice", id: a.id, voice: "girl" }, ctx).changed, false);

  // 「決めない」に戻せる
  room = applyAction(room, { type: "player_voice", id: a.id, voice: null }, ctx).room;
  assert.equal(room.players[0].voice, undefined);
  assert.equal("voice" in room.players[0], false);

  // 無い種類・無い人は受け付けない
  assert.throws(() => applyAction(room, { type: "player_voice", id: a.id, voice: "robot" } as unknown as Action, ctx), ActionError);
  assert.throws(() => applyAction(room, { type: "player_voice", id: "nobody", voice: "m" }, ctx), ActionError);

  // 声だけの4つ（物静かな女の子・冷めた青年・凄みのある老人・猫っぽい女の子）も選べる
  for (const voice of ["quiet", "cool", "old", "cat"] as const) {
    room = applyAction(room, { type: "player_voice", id: a.id, voice }, ctx).room;
    assert.equal(room.players[0].voice, voice);
  }
});

test("声の種類ごとに、画面の選択肢と音のファイルがそろっている", async () => {
  const { existsSync, readFileSync } = await import("node:fs");
  const { PLAYER_VOICES } = await import("../lib/room.ts");
  const source = readFileSync(new URL("../components/useRiichiSound.ts", import.meta.url), "utf8");
  assert.equal(PLAYER_VOICES.length, 8);
  assert.equal(new Set(PLAYER_VOICES).size, 8);
  for (const v of PLAYER_VOICES) {
    // 設定・対局者の画面に出す選択肢がある
    assert.ok(source.includes(`{ value: "${v}", label: `), `選択肢が無い: ${v}`);
    // 鳴らすファイルが決めてあり、実物がある
    assert.ok(source.includes(`${v}: "/sounds/riichi-${v}.mp3"`), `ファイルの指定が無い: ${v}`);
    assert.ok(existsSync(new URL(`../public/sounds/riichi-${v}.mp3`, import.meta.url)), `音のファイルが無い: riichi-${v}.mp3`);
  }
});

test("卓の真ん中に置いた時は、席ごとに違う声を割り当てる", () => {
  // 誰も決めていない：4席とも違う声。最初の席は、端末の設定の声
  assert.deepEqual(spreadVoices([undefined, undefined, undefined, undefined], "f"), ["f", "m", "girl", "senior"]);
  assert.deepEqual(spreadVoices([undefined, undefined, undefined, undefined]), ["m", "f", "girl", "senior"]);
  // 決めている人はその声のまま。決めていない人には、残っている声を配る
  assert.deepEqual(spreadVoices(["senior", undefined, "girl", undefined], "m"), ["senior", "m", "girl", "f"]);
  // 端末の設定の声を、もう誰かが決めていたら、その声は配らない
  assert.deepEqual(spreadVoices([undefined, "m", undefined, undefined], "m"), ["f", "m", "girl", "senior"]);
  // 同じ声を決めた人が2人いても、その人たちの声は変えない。ほかの人には違う声
  assert.deepEqual(spreadVoices(["m", "m", undefined, undefined], "m"), ["m", "m", "f", "girl"]);
  // 3人麻雀
  assert.deepEqual(spreadVoices([undefined, "f", undefined], "senior"), ["senior", "f", "m"]);
  // 声だけの声を決めた人がいても、その声のまま。決めていない人には、効果音つきの声から先に配る
  assert.deepEqual(spreadVoices(["cat", undefined, "old", undefined], "m"), ["cat", "m", "old", "f"]);
  // 端末の設定が声だけの声なら、最初の席はその声。残りは効果音つきの声から
  assert.deepEqual(spreadVoices([undefined, undefined, undefined, undefined], "cool"), ["cool", "m", "f", "girl"]);
  // どの場合も、決めていない席どうしが同じ声にならない
  for (const first of ["m", "f", "girl", "senior", "quiet", "cool", "old", "cat"] as const) {
    const v = spreadVoices([undefined, undefined, undefined, undefined], first);
    assert.equal(new Set(v).size, 4);
    assert.equal(v[0], first);
  }
});

test("対局の結果を消すと集計から外れ、元に戻せる", async () => {
  const { computeStats, filterResults } = await import("../lib/stats.ts");
  const all = { mode: "all" as const, from: null, to: null };

  // 2回対局して、成績を2件ためる
  const t = new Table(4);
  t.ron(1, 0, 3, 40); // B が A から 5,200
  t.do({ type: "game_end", baseSeq: t.g.seq, note: "" });
  const seats = t.room.players.slice(0, 4).map((p) => p.id);
  t.do({ type: "game_start", seats, rules: defaultRules(4) });
  t.ron(2, 0, 3, 40); // C が A から 5,200
  t.do({ type: "game_end", baseSeq: t.g.seq, note: "" });

  const results: GameResult[] = t.ops.filter((o) => o.type === "put").map((o) => (o as { result: GameResult }).result);
  assert.equal(results.length, 2);
  const before = computeStats(filterResults(results, all), t.room.players);
  assert.equal(before.find((s) => s.name === "A")?.games, 2);

  // 1件目を消す（保存側に「消した」印を付ける指示が出て、成績の版が進む）
  const rev = t.room.resultsRev;
  const out = t.do({ type: "result_set_deleted", id: results[0].id, deleted: true });
  assert.deepEqual(out.resultOps, [{ type: "patch", id: results[0].id, patch: { deleted: true } }]);
  assert.equal(t.room.resultsRev, rev + 1);

  const stored = results.map((r) => (r.id === results[0].id ? { ...r, deleted: true } : r));
  const live = filterResults(stored, all);
  assert.deepEqual(live.map((r) => r.id), [results[1].id]);
  const after = computeStats(live, t.room.players);
  assert.equal(after.find((s) => s.name === "A")?.games, 1);
  assert.equal(after.find((s) => s.name === "C")?.rankCounts[0], 1); // 残った2件目は C が1位
  assert.equal(after.find((s) => s.name === "B")?.rankCounts[0], 0); // 消した1件目の B の1位は数えない
  assert.equal(filterResults(stored, all, true).length, 2); // 「消した結果も表示する」では出る

  // 元に戻す
  const back = t.do({ type: "result_set_deleted", id: results[0].id, deleted: false });
  assert.deepEqual(back.resultOps, [{ type: "patch", id: results[0].id, patch: { deleted: false } }]);
});
