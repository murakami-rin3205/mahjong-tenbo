// Postgres への保存を確かめる（ふだんのテストには含めない。DATABASE_URL を指定して手動で実行する）
//   DATABASE_URL=postgres://... node tests/store-pg.check.ts
import assert from "node:assert/strict";
import { createRoom, dispatch, getRoom, getRoomIfChanged, listResults, storeMode } from "../lib/store.ts";
import { ActionError, ConflictError } from "../lib/room.ts";
import { defaultRules } from "../lib/rules.ts";

assert.equal(storeMode(), "postgres", "DATABASE_URL を指定してください");

const created = await createRoom("保存の確認");
const id = created.id;
let room = await getRoom(id);
assert.ok(room);
assert.equal(room.name, "保存の確認");
assert.equal(room.version, 1);

for (const name of ["A", "B", "C", "D"]) room = await dispatch(id, { type: "player_add", name });
assert.ok(room);
assert.equal(room.players.length, 4);
assert.equal(room.version, 5);

// 変わっていなければ中身は返らない
assert.deepEqual(await getRoomIfChanged(id, 5), { room: null });
assert.equal((await getRoomIfChanged(id, 4))?.room?.version, 5);
assert.equal(await getRoomIfChanged("zzzzzzzzzzzz", 1), null);
assert.equal(await getRoom("zzzzzzzzzzzz"), null);
assert.equal(await dispatch("zzzzzzzzzzzz", { type: "room_rename", name: "x" }), null);

room = await dispatch(id, { type: "game_start", seats: room.players.map((p) => p.id), rules: defaultRules(4) });
assert.ok(room?.game);
room = await dispatch(id, { type: "riichi", seat: 1, on: true });
// 同じ操作をもう一度送っても、変わらないので版は増えない
const v = room!.version;
room = await dispatch(id, { type: "riichi", seat: 1, on: true });
assert.equal(room!.version, v);

room = await dispatch(id, {
  type: "win",
  baseSeq: room!.game!.seq,
  kind: "ron",
  winners: [{ seat: 1, hand: { han: 3, fu: 40, yakuman: 0 } }],
  loser: 3,
});
assert.deepEqual(room!.game!.scores, [25000, 30200, 25000, 19800]);

// 古い操作番号は受け付けない／入力の誤りは保存されない
await assert.rejects(() => dispatch(id, { type: "abort", baseSeq: 0 }), ConflictError);
await assert.rejects(() => dispatch(id, { type: "transfer", baseSeq: room!.game!.seq, from: 0, to: 0, amount: 100 }), ActionError);
assert.deepEqual((await getRoom(id))!.game!.scores, [25000, 30200, 25000, 19800]);

// 同時に届いた操作は1つずつ処理され、片方だけが通る
const seq = room!.game!.seq;
const both = await Promise.allSettled([
  dispatch(id, { type: "abort", baseSeq: seq }),
  dispatch(id, { type: "abort", baseSeq: seq }),
]);
assert.equal(both.filter((r) => r.status === "fulfilled").length, 1);
assert.equal(both.filter((r) => r.status === "rejected").length, 1);
room = await getRoom(id);
assert.equal(room!.game!.honba, 1);

// 対局終了 → 成績がたまる
room = await dispatch(id, { type: "game_end", baseSeq: room!.game!.seq, note: "確認" });
assert.equal(room!.game, null);
let results = await listResults(id);
assert.equal(results.length, 1);
assert.equal(results[0].id, room!.lastResultId);
assert.deepEqual(
  results[0].entries.map((e) => e.rank),
  [2, 1, 3, 4],
);

// 論理削除とメモ
room = await dispatch(id, { type: "result_set_deleted", id: results[0].id, deleted: true });
room = await dispatch(id, { type: "result_note", id: results[0].id, note: "書き直し" });
results = await listResults(id);
assert.equal(results[0].deleted, true);
assert.equal(results[0].note, "書き直し");
assert.equal(results[0].entries.length, 4);
await assert.rejects(() => dispatch(id, { type: "result_set_deleted", id: "nothing", deleted: true }), ActionError);
// 失敗した操作では、成績の版も増えていない
assert.equal((await getRoom(id))!.resultsRev, room!.resultsRev);

console.log("Postgres への保存：すべて確認できました");
process.exit(0);
