"use client";
// 対局中の画面（卓・操作ボタン・この対局の記録）。
import { useEffect, useMemo, useState } from "react";
import { fmt, fmtTime } from "@/lib/format";
import { endHint, endReason, standing } from "@/lib/room";
import { roundName, rulesSummary, WINDS } from "@/lib/rules";
import type { Game, Room } from "@/lib/types";
import { ChomboDialog, DrawDialog, EditDialog, EndDialog, TransferDialog, UndoDialog, WinDialog } from "./GameDialogs";
import type { DialogKind } from "./GameDialogs";
import { ColorDot, Delta, Modal } from "./ui";
import type { AwakeState } from "./useKeepAwake";
import { playRiichiSound, preloadRiichiSound } from "./useRiichiSound";
import type { RiichiVoice } from "./useRiichiSound";
import type { RoomApi } from "./useRoom";

function useViewer(roomId: string, game: Game): [number, (seat: number) => void] {
  const key = `mj:view:${roomId}`;
  const [playerId, setPlayerId] = useState<string | null>(null);
  useEffect(() => {
    try {
      setPlayerId(window.localStorage.getItem(key));
    } catch {
      /* 保存できない環境では起家の視点のまま */
    }
  }, [key]);
  const seat = Math.max(0, playerId ? game.seats.indexOf(playerId) : 0);
  const set = (s: number) => {
    const id = game.seats[s];
    setPlayerId(id);
    try {
      window.localStorage.setItem(key, id);
    } catch {
      /* 何もしない */
    }
  };
  return [seat, set];
}

export function GameTable({
  room,
  game,
  api,
  awake,
  riichiVoice,
}: {
  room: Room;
  game: Game;
  api: RoomApi;
  awake: AwakeState;
  riichiVoice: RiichiVoice;
}) {
  const n = game.seats.length;
  const dealer = game.round % n;
  const [viewer, setViewer] = useViewer(room.id, game);
  // 入力の窓を開いた時点の操作番号を覚えておく（開いている間にほかの人が操作したら、入力をやり直してもらう）
  const [opened, setOpened] = useState<{ kind: DialogKind; seq: number } | null>(null);
  const setDialog = (kind: DialogKind | null) => setOpened(kind ? { kind, seq: game.seq } : null);
  const stale = opened !== null && opened.seq !== game.seq;
  const dialog = opened && !stale ? opened.kind : null;
  const ranks = useMemo(() => standing(game.scores, game.rules).rank, [game.scores, game.rules]);
  const hint = endHint(game);
  const reason = endReason(game);
  const close = () => setDialog(null);

  // リーチの音は、先に読み込んでおく（押してすぐ鳴るように）
  useEffect(() => preloadRiichiSound(riichiVoice), [riichiVoice]);
  /** リーチする／取り消す。リーチした時は、押したこの端末で効果音と声を鳴らす */
  const toggleRiichi = (seat: number, on: boolean) => {
    const stop = on ? playRiichiSound(riichiVoice) : null;
    void api.dispatch({ type: "riichi", seat, on }).then((ok) => {
      if (!ok) stop?.(); // リーチできなかった時は、音を止める
    });
  };
  const viewerName = room.players.find((x) => x.id === game.seats[viewer])?.name ?? "人";

  // 自分（視点の人）を手前に置き、反時計回りに 下家 → 対面 → 上家
  const positions = n === 4 ? ["bottom", "right", "top", "left"] : ["bottom", "right", "left"];
  const seatAt = (offset: number) => (viewer + offset) % n;

  const seatCard = (seat: number, pos: string) => {
    const p = room.players.find((x) => x.id === game.seats[seat]);
    const wind = WINDS[(seat - dealer + n) % n];
    const isDealer = seat === dealer;
    const riichi = game.riichi[seat];
    const diff = game.scores[seat] - game.scores[viewer];
    return (
      <div key={seat} className={`seat pos-${pos}${isDealer ? " is-dealer" : ""}${riichi ? " is-riichi" : ""}`}>
        <div className="seat-info">
          <div className="seat-head">
            <span className={`wind${isDealer ? " dealer" : ""}`}>{wind}</span>
            <span className="seat-name">
              <ColorDot color={p?.color ?? "#999"} />
              <span className="seat-name-text">{p?.name ?? "?"}</span>
            </span>
            <span className={`rank-badge r${ranks[seat]}`}>{ranks[seat]}位</span>
          </div>
          <div className="seat-points">
            <div className={`seat-score num${game.scores[seat] < 0 ? " minus" : ""}`}>{fmt(game.scores[seat])}</div>
            {seat === viewer ? (
              <div className="seat-diff" title="ほかの席の「差」は、この席の点数との差です">
                <span className="diff-label">差の基準</span>
              </div>
            ) : (
              <div className="seat-diff" title={`手前の${viewerName}さんとの点数の差`}>
                <span className="diff-label">差</span>
                <Delta value={diff} />
              </div>
            )}
          </div>
        </div>
        <button
          type="button"
          className={`riichi-btn${riichi ? " on" : ""}`}
          aria-pressed={riichi}
          aria-label={riichi ? `${p?.name ?? ""}のリーチを取り消す` : `${p?.name ?? ""}がリーチする`}
          disabled={api.pending}
          onClick={() => toggleRiichi(seat, !riichi)}
        >
          <span className="stick" aria-hidden="true" />
          {riichi ? "リーチ中" : "リーチ"}
        </button>
      </div>
    );
  };

  return (
    <div className="game">
      <div className="game-table">
      <div className={`felt n${n}`}>
        {positions.map((pos, offset) => seatCard(seatAt(offset), pos))}
        <div className="center">
          <div className="center-round">{roundName(game.round, game.rules.mode)}</div>
          <div className="center-honba">{game.honba}本場</div>
          <div className="center-pot">
            <span className="stick" aria-hidden="true" />
            供託 <b className="num">{fmt(game.pot)}</b>
          </div>
        </div>
      </div>

      </div>

      {/* いつも画面の下に見えている、和了・流局のボタン */}
      <div className="game-dock">
        {hint ? (
          <div className="end-hint" role="status">
            <b>{hint}</b>
            <span className="end-hint-more">終わる時は「終了」を押してください。続ける時は、そのまま入力できます。</span>
          </div>
        ) : null}
        <div className={`actions-main${hint ? " with-end" : ""}`}>
          <button type="button" className="btn big primary" onClick={() => setDialog("tsumo")}>
            ツモ
          </button>
          <button type="button" className="btn big primary" onClick={() => setDialog("ron")}>
            ロン
          </button>
          <button type="button" className="btn big dark" onClick={() => setDialog("draw")}>
            流局
          </button>
          {hint ? (
            <button type="button" className="btn big end" aria-label={`対局を終了（${hint}）`} onClick={() => setDialog("end")}>
              <span className="end-why">{reason === "tobi" ? "飛び" : "全局終了"}</span>
              終了
            </button>
          ) : null}
        </div>
      </div>

      <div className="game-side">
      <div className="actions-sub">
        <button type="button" className="btn" onClick={() => setDialog("transfer")}>
          受け渡し
        </button>
        <button type="button" className="btn" onClick={() => setDialog("chombo")}>
          チョンボ
        </button>
        <button type="button" className="btn" onClick={() => setDialog("edit")}>
          手動修正
        </button>
        <button type="button" className="btn" disabled={game.log.length === 0} onClick={() => setDialog("undo")}>
          元に戻す
        </button>
      </div>
      <div className="actions-end">
        <span className="muted small">{rulesSummary(game.rules)}</span>
        <button type="button" className="btn ghost" onClick={() => setDialog("end")}>
          対局を終了
        </button>
      </div>

      <div className="viewer-row">
        <span className="muted">手前に表示する人（点差の基準）</span>
        <div className="chips tight" role="group" aria-label="手前に表示する人">
          {game.seats.map((id, seat) => (
            <button key={id} type="button" className={`chip small${seat === viewer ? " on" : ""}`} aria-pressed={seat === viewer} onClick={() => setViewer(seat)}>
              {room.players.find((p) => p.id === id)?.name ?? "?"}
            </button>
          ))}
        </div>
      </div>
      <p className="muted small">
        リーチは、それぞれの席の「リーチ」ボタンで入力します（1,000点が供託に移ります）。「リーチ中」をもう一度押すと取り消せます。{riichiVoice === "off" ? "" : "リーチを押した端末で、効果音と声が鳴ります（「設定」で変えられます）。"}点数の近くの「差」は、手前の席（{viewerName}さん）の点数との差です。
        {awake === "on" ? "対局中は、この画面が自動で消えないようにしています（「設定」で変えられます）。" : ""}
      </p>

      <section className="card">
        <h3 className="card-title">この対局の記録</h3>
        {game.log.length === 0 ? (
          <p className="muted">まだ記録がありません。リーチや和了を入力すると、ここに並びます。</p>
        ) : (
          <ol className="log">
            {[...game.log].reverse().map((l) => (
              <li key={l.id}>
                <div className="log-head">
                  <span className="log-label">{l.label}</span>
                  <span className="muted small">{fmtTime(l.at)}</span>
                </div>
                <div className="log-text">{l.text}</div>
                <div className="log-deltas">
                  {l.deltas.map((d, seat) =>
                    d === 0 ? null : (
                      <span key={seat} className="log-delta">
                        {room.players.find((p) => p.id === game.seats[seat])?.name} <Delta value={d} />
                      </span>
                    ),
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
      </div>

      {stale ? (
        <Modal
          title="ほかの人が操作しました"
          onClose={close}
          footer={
            <button type="button" className="btn primary" onClick={close}>
              閉じる
            </button>
          }
        >
          <p className="note">
            入力している間に、ほかの人が点数を動かしました。二重に記録しないように、入力の窓を閉じます。最新の点数を確かめて、必要ならもう一度入力してください。
          </p>
        </Modal>
      ) : null}
      {dialog === "tsumo" || dialog === "ron" ? <WinDialog kind={dialog} room={room} game={game} api={api} onClose={close} /> : null}
      {dialog === "draw" ? <DrawDialog room={room} game={game} api={api} onClose={close} /> : null}
      {dialog === "transfer" ? <TransferDialog room={room} game={game} api={api} onClose={close} /> : null}
      {dialog === "chombo" ? <ChomboDialog room={room} game={game} api={api} onClose={close} /> : null}
      {dialog === "edit" ? <EditDialog room={room} game={game} api={api} onClose={close} /> : null}
      {dialog === "undo" ? <UndoDialog room={room} game={game} api={api} onClose={close} /> : null}
      {dialog === "end" ? <EndDialog room={room} game={game} api={api} onClose={close} /> : null}
    </div>
  );
}
