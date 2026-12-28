"use client";
// 対局を始める画面（人数・席順・ルールを決める）。
import { useEffect, useState } from "react";
import { fmt, fmtPt } from "@/lib/format";
import { rulesSummary, WINDS } from "@/lib/rules";
import type { GameResult, Mode, Room, Rules } from "@/lib/types";
import { ResultDeleteDialog } from "./ResultDelete";
import type { Notify } from "./ResultDelete";
import { RulesEditor } from "./RulesEditor";
import { ColorDot, Seg } from "./ui";
import type { RoomApi } from "./useRoom";

/** 直前の対局の結果 */
function LastResult({ result, onDelete }: { result: GameResult; onDelete: () => void }) {
  const entries = [...result.entries].sort((a, b) => a.rank - b.rank);
  return (
    <section className="card last-result">
      <h3 className="card-title">直前の対局の結果</h3>
      <table className="result-table">
        <tbody>
          {entries.map((e) => (
            <tr key={e.playerId}>
              <td>
                <span className={`rank-badge r${e.rank}`}>{e.rank}位</span>
              </td>
              <td>{e.name}</td>
              <td className="r num">{fmt(e.points)}</td>
              <td className={`r num ${e.ptT > 0 ? "plus" : e.ptT < 0 ? "minus" : ""}`}>{fmtPt(e.ptT)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row-between wrap">
        <p className="muted small">成績に記録しました。「成績」の画面で、これまでの合計や順位を確認できます。</p>
        <button type="button" className="btn small danger-line" onClick={onDelete}>
          この結果を消す
        </button>
      </div>
    </section>
  );
}

export function GameSetup({ room, results, api, notify }: { room: Room; results: GameResult[]; api: RoomApi; notify: Notify }) {
  const active = room.players.filter((p) => !p.deleted);
  const [mode, setMode] = useState<Mode>(room.lastSetup?.mode ?? 4);
  const [seats, setSeats] = useState<(string | null)[]>(() => {
    const prev = room.lastSetup?.seats ?? [];
    const m = room.lastSetup?.mode ?? 4;
    return Array.from({ length: m }, (_, i) => (prev[i] && active.some((p) => p.id === prev[i]) ? prev[i] : null));
  });
  const [rules, setRules] = useState<Rules>(() => structuredClone(room.defaults[room.lastSetup?.mode ?? 4]));
  const [showRules, setShowRules] = useState(false);
  const [newName, setNewName] = useState("");
  const [autoSeat, setAutoSeat] = useState<string | null>(null);

  const [deleting, setDeleting] = useState(false);

  // 消した結果は「直前の対局の結果」に出さない
  const lastResult = room.lastResultId ? results.find((r) => r.id === room.lastResultId && !r.deleted) : undefined;

  const changeMode = (m: Mode) => {
    setMode(m);
    setRules(structuredClone(room.defaults[m]));
    setSeats((s) => Array.from({ length: m }, (_, i) => s[i] ?? null));
  };

  const seatPlayer = (id: string) =>
    setSeats((s) => {
      if (s.includes(id)) return s;
      const i = s.indexOf(null);
      if (i < 0) return s;
      const next = [...s];
      next[i] = id;
      return next;
    });

  // 追加したばかりの人を、空いている席に座らせる
  useEffect(() => {
    if (!autoSeat) return;
    const p = room.players.find((x) => !x.deleted && x.name === autoSeat);
    if (p) {
      seatPlayer(p.id);
      setAutoSeat(null);
    }
  }, [autoSeat, room.players]);

  // ほかの人が対局者を削除した時は、席から外す
  useEffect(() => {
    setSeats((s) => (s.some((id) => id && !room.players.some((p) => p.id === id && !p.deleted)) ? s.map((id) => (id && room.players.some((p) => p.id === id && !p.deleted) ? id : null)) : s));
  }, [room.players]);

  const shuffle = () =>
    setSeats((s) => {
      const ids = s.filter((x): x is string => x !== null);
      for (let i = ids.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [ids[i], ids[j]] = [ids[j], ids[i]];
      }
      return Array.from({ length: mode }, (_, i) => ids[i] ?? null);
    });

  const addPlayer = async () => {
    const name = newName.trim();
    if (!name) return;
    if (await api.dispatch({ type: "player_add", name })) {
      setNewName("");
      setAutoSeat(name);
    }
  };

  const filled = seats.every((s) => s !== null);
  const start = () => {
    if (!filled) return;
    void api.dispatch({ type: "game_start", seats: seats as string[], rules });
  };

  const waiting = active.filter((p) => !seats.includes(p.id));

  return (
    <div className="setup">
      {lastResult ? <LastResult result={lastResult} onDelete={() => setDeleting(true)} /> : null}
      {lastResult && deleting ? <ResultDeleteDialog result={lastResult} api={api} notify={notify} onClose={() => setDeleting(false)} /> : null}

      <section className="card">
        <h2 className="card-title big">新しい対局を始める</h2>

        <div className="setup-block">
          <div className="field-label">人数</div>
          <Seg
            value={mode}
            options={[
              { value: 4, label: "4人麻雀" },
              { value: 3, label: "3人麻雀" },
            ]}
            onChange={changeMode}
            label="人数"
          />
        </div>

        <div className="setup-block">
          <div className="field-label">席順（起家から順に選ぶ）</div>
          <div className={`slots n${mode}`}>
            {seats.map((id, i) => {
              const p = id ? room.players.find((x) => x.id === id) : null;
              return (
                <button
                  key={i}
                  type="button"
                  className={`slot${p ? " filled" : ""}`}
                  onClick={() => p && setSeats((s) => s.map((x, j) => (j === i ? null : x)))}
                  aria-label={p ? `${WINDS[i]}家 ${p.name}（押すと外す）` : `${WINDS[i]}家 未選択`}
                >
                  <span className={`wind${i === 0 ? " dealer" : ""}`}>{WINDS[i]}</span>
                  {p ? (
                    <span className="slot-name">
                      <ColorDot color={p.color} />
                      {p.name}
                    </span>
                  ) : (
                    <span className="muted">{i === 0 ? "起家を選ぶ" : "未選択"}</span>
                  )}
                  {p ? <span className="slot-x" aria-hidden="true">×</span> : null}
                </button>
              );
            })}
          </div>
          <div className="row-between">
            <span className="muted small">名前を押すと、空いている席に順に入ります。席を押すと外れます。</span>
            <button type="button" className="btn small" onClick={shuffle} disabled={seats.filter(Boolean).length < 2}>
              席をシャッフル
            </button>
          </div>

          {waiting.length > 0 ? (
            <div className="chips" role="group" aria-label="対局者">
              {waiting.map((p) => (
                <button key={p.id} type="button" className="chip" onClick={() => seatPlayer(p.id)} disabled={filled}>
                  <ColorDot color={p.color} />
                  {p.name}
                </button>
              ))}
            </div>
          ) : active.length === 0 ? (
            <p className="note">まだ対局者が登録されていません。下の欄に名前を入れて追加してください。</p>
          ) : null}

          <form
            className="add-inline"
            onSubmit={(e) => {
              e.preventDefault();
              void addPlayer();
            }}
          >
            <input
              className="input"
              value={newName}
              maxLength={20}
              placeholder="新しい対局者の名前"
              aria-label="新しい対局者の名前"
              onChange={(e) => setNewName(e.target.value)}
            />
            <button type="submit" className="btn" disabled={!newName.trim() || api.pending}>
              追加
            </button>
          </form>
        </div>

        <div className="setup-block">
          <div className="row-between">
            <div className="field-label">ルール</div>
            <button type="button" className="btn small" onClick={() => setShowRules((v) => !v)} aria-expanded={showRules}>
              {showRules ? "閉じる" : "変更する"}
            </button>
          </div>
          <p className="rules-summary">{rulesSummary(rules)}</p>
          {showRules ? <RulesEditor rules={rules} onChange={setRules} /> : null}
        </div>

        <button type="button" className="btn big primary block" disabled={!filled || api.pending} onClick={start}>
          {filled ? "対局を始める" : `対局者を${mode}人選んでください`}
        </button>
      </section>
    </div>
  );
}
