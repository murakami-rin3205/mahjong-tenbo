"use client";
// 対局者の登録・編集。
import { useMemo, useState } from "react";
import { BGM_NONE, BGM_RANDOM, songTitle } from "@/lib/bgm";
import { fmtPt } from "@/lib/format";
import { PLAYER_COLORS } from "@/lib/room";
import { computeStats } from "@/lib/stats";
import type { GameResult, Player, PlayerVoice, Room } from "@/lib/types";
import { ColorDot, Field, Modal } from "./ui";
import { setBgmPlayerChoice, useRiichiBgm } from "./useRiichiBgm";
import { PLAYER_VOICE_OPTIONS, VOICE_GROUPS, playRiichiSound, preloadRiichiSound } from "./useRiichiSound";
import type { RiichiVoice } from "./useRiichiSound";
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

export function PlayersTab({
  room,
  results,
  api,
  riichiVoice,
}: {
  room: Room;
  results: GameResult[];
  api: RoomApi;
  /** この端末の設定の声（声を決めていない人は、この声が鳴る） */
  riichiVoice: RiichiVoice;
}) {
  const [name, setName] = useState("");
  const [kana, setKana] = useState("");
  const [memo, setMemo] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  // リーチ中に流す曲（この端末に入れた曲と、1人ずつの曲。この端末だけの設定）
  const bgm = useRiichiBgm();
  /** その人の曲の欄に出す値。決めていた曲が外されていた時は、「決めない」に戻して見せる */
  const bgmChoice = (playerId: string): string => {
    const c = bgm.setting.players[playerId];
    if (!c) return "";
    return c === BGM_RANDOM || c === BGM_NONE || bgm.songs.some((s) => s.id === c) ? c : "";
  };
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
          <p className="muted small">
            「リーチの声」で、その人がリーチした時に鳴る声を1人ずつ決められます（全員の画面に反映されます）。「決めない」の人は、鳴らす端末の「設定」で選んだ声になります。1台を卓の真ん中に置いて使う時は、「決めない」の人にも、ほかの人と違う声を自動で割り当てます。
            {bgm.songs.length > 0
              ? "「リーチ中の曲」で、その人がリーチした時に流す曲を1人ずつ決められます（この端末に入れた曲から選びます。この端末だけの設定で、ほかの人の画面には反映されません）。「決めない」の人は、「設定」の画面で決めた曲になります。"
              : ""}
          </p>
        )}
        {active.length === 0 ? null : (
          <ul className="player-list">
            {active.map((p) => {
              const s = stats.get(p.id);
              return (
                <li key={p.id} className="with-voice">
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
                  <div className="player-voice">
                    <label htmlFor={`voice-${p.id}`}>リーチの声</label>
                    <select
                      id={`voice-${p.id}`}
                      className="input"
                      value={p.voice ?? ""}
                      disabled={api.pending}
                      onChange={(e) => {
                        const voice = (e.target.value || null) as PlayerVoice | null;
                        if (voice) preloadRiichiSound(voice);
                        void api.dispatch({ type: "player_voice", id: p.id, voice });
                      }}
                    >
                      <option value="">決めない</option>
                      {VOICE_GROUPS.filter((g) => g.label).map((g) => (
                        <optgroup key={g.group} label={g.label}>
                          {PLAYER_VOICE_OPTIONS.filter((o) => o.group === g.group).map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn small"
                      disabled={(p.voice ?? riichiVoice) === "off"}
                      aria-label={`${p.name}さんのリーチの声を試しに鳴らす`}
                      onClick={() => playRiichiSound(p.voice ?? riichiVoice)}
                    >
                      試す
                    </button>
                  </div>
                  {bgm.songs.length > 0 ? (
                    <div className="player-voice player-bgm">
                      <label htmlFor={`bgm-${p.id}`}>リーチ中の曲</label>
                      <select id={`bgm-${p.id}`} className="input" value={bgmChoice(p.id)} onChange={(e) => setBgmPlayerChoice(p.id, e.target.value || null)}>
                        <option value="">決めない（設定どおり）</option>
                        <option value={BGM_RANDOM}>ランダム（毎回ちがう曲）</option>
                        <option value={BGM_NONE}>流さない</option>
                        <optgroup label="この端末に入れた曲">
                          {bgm.songs.map((s) => (
                            <option key={s.id} value={s.id}>
                              {songTitle(s.name)}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                    </div>
                  ) : null}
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
