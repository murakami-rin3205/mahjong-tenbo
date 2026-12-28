"use client";
// 対局者の登録・編集。
import { useMemo, useState } from "react";
import { fmtPt } from "@/lib/format";
import { PLAYER_COLORS } from "@/lib/room";
import { computeStats } from "@/lib/stats";
import type { GameResult, Player, Room } from "@/lib/types";
import { ColorDot, Field, Modal } from "./ui";
import type { RoomApi } from "./useRoom";

function EditPlayer({ player, room, api, onClose }: { player: Player; room: Room; api: RoomApi; onClose: () => void }) {
  const [name, setName] = useState(player.name);
  const [kana, setKana] = useState(player.kana);
  const [memo, setMemo] = useState(player.memo);
  const [color, setColor] = useState(player.color);
  const inGame = room.game?.seats.includes(player.id) ?? false;

  const save = async () => {
    if (await api.dispatch({ type: "player_update", id: player.id, name, kana, memo, color })) onClose();
  };
  const remove = async () => {
    if (!window.confirm(`${player.name} さんを一覧から外しますか？\n（これまでの成績は残ります。あとで元に戻せます）`)) return;
    if (await api.dispatch({ type: "player_set_deleted", id: player.id, deleted: true })) onClose();
  };

  return (
    <Modal
      title="対局者の編集"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>
            やめる
          </button>
          <button type="button" className="btn primary" disabled={!name.trim() || api.pending} onClick={save}>
            保存する
          </button>
        </>
      }
    >
      <Field label="名前">
        <input className="input" value={name} maxLength={20} onChange={(e) => setName(e.target.value)} aria-label="名前" />
      </Field>
      <Field label="よみ・あだ名（任意）">
        <input className="input" value={kana} maxLength={30} onChange={(e) => setKana(e.target.value)} aria-label="よみ・あだ名" />
      </Field>
      <Field label="メモ（任意）">
        <input className="input" value={memo} maxLength={100} onChange={(e) => setMemo(e.target.value)} aria-label="メモ" placeholder="例：大学の同期、土曜だけ参加" />
      </Field>
      <Field label="目印の色">
        <div className="color-row" role="group" aria-label="目印の色">
          {PLAYER_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              className={`color-pick${c.toLowerCase() === color.toLowerCase() ? " on" : ""}`}
              style={{ background: c }}
              aria-label={`色 ${c}`}
              aria-pressed={c.toLowerCase() === color.toLowerCase()}
              onClick={() => setColor(c)}
            />
          ))}
        </div>
      </Field>
      <button type="button" className="link-btn danger" onClick={remove} disabled={inGame}>
        {inGame ? "対局中のため、一覧から外せません" : "この人を一覧から外す"}
      </button>
    </Modal>
  );
}

export function PlayersTab({ room, results, api }: { room: Room; results: GameResult[]; api: RoomApi }) {
  const [name, setName] = useState("");
  const [kana, setKana] = useState("");
  const [memo, setMemo] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const stats = useMemo(() => new Map(computeStats(results, room.players).map((s) => [s.playerId, s])), [results, room.players]);
  const active = room.players.filter((p) => !p.deleted);
  const removed = room.players.filter((p) => p.deleted);
  const editingPlayer = editing ? room.players.find((p) => p.id === editing) : undefined;

  const add = async () => {
    if (!name.trim()) return;
    if (await api.dispatch({ type: "player_add", name, kana, memo })) {
      setName("");
      setKana("");
      setMemo("");
    }
  };

  return (
    <div className="stack">
      <section className="card">
        <h2 className="card-title big">対局者を登録する</h2>
        <form
          className="player-form"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <Field label="名前（必須）">
            <input className="input" value={name} maxLength={20} onChange={(e) => setName(e.target.value)} aria-label="名前" placeholder="例：山田" />
          </Field>
          <Field label="よみ・あだ名（任意）">
            <input className="input" value={kana} maxLength={30} onChange={(e) => setKana(e.target.value)} aria-label="よみ・あだ名" />
          </Field>
          <Field label="メモ（任意）">
            <input className="input" value={memo} maxLength={100} onChange={(e) => setMemo(e.target.value)} aria-label="メモ" />
          </Field>
          <button type="submit" className="btn primary" disabled={!name.trim() || api.pending}>
            登録する
          </button>
        </form>
      </section>

      <section className="card">
        <h2 className="card-title">登録している対局者（{active.length}人）</h2>
        {active.length === 0 ? (
          <p className="muted">まだ登録がありません。上の欄から登録してください。</p>
        ) : (
          <ul className="player-list">
            {active.map((p) => {
              const s = stats.get(p.id);
              return (
                <li key={p.id}>
                  <div className="player-main">
                    <div className="player-name">
                      <ColorDot color={p.color} />
                      {p.name}
                      {p.kana ? <span className="muted small">（{p.kana}）</span> : null}
                      {room.game?.seats.includes(p.id) ? <span className="tag">対局中</span> : null}
                    </div>
                    {p.memo ? <div className="muted small">{p.memo}</div> : null}
                    <div className="player-stat">
                      {s ? (
                        <>
                          {s.games}戦・合計 <b className={s.totalPtT > 0 ? "plus" : s.totalPtT < 0 ? "minus" : ""}>{fmtPt(s.totalPtT)}</b>・平均順位{" "}
                          {s.avgRank.toFixed(2)}
                        </>
                      ) : (
                        <span className="muted">まだ成績がありません</span>
                      )}
                    </div>
                  </div>
                  <button type="button" className="btn small" onClick={() => setEditing(p.id)}>
                    編集
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {removed.length > 0 ? (
          <details className="more">
            <summary>一覧から外した人（{removed.length}人）</summary>
            <ul className="player-list">
              {removed.map((p) => (
                <li key={p.id}>
                  <div className="player-name muted">
                    <ColorDot color={p.color} />
                    {p.name}
                  </div>
                  <button
                    type="button"
                    className="btn small"
                    disabled={api.pending}
                    onClick={() => api.dispatch({ type: "player_set_deleted", id: p.id, deleted: false })}
                  >
                    元に戻す
                  </button>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      {editingPlayer ? <EditPlayer player={editingPlayer} room={room} api={api} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}
