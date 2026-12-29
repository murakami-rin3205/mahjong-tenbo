"use client";
// 卓の真ん中にスマホを置いて、みんなで見るための表示。
// それぞれの席の点数とボタンを、その席に座っている人の向きで出す（対面は逆さ、左右は横向き）。
import { useEffect } from "react";
import { fmt } from "@/lib/format";
import { roundName, WINDS } from "@/lib/rules";
import type { Game, Room } from "@/lib/types";
import { ColorDot, Delta } from "./ui";
import type { Face } from "./ui";

export function CenterTable({
  room,
  game,
  viewer,
  ranks,
  pending,
  endLabel,
  canUndo,
  onRiichi,
  onWin,
  onDraw,
  onUndo,
  onEnd,
  onExit,
  bgmPlaying,
  onStopBgm,
}: {
  room: Room;
  game: Game;
  /** 画面の下の辺に座っている人の席 */
  viewer: number;
  ranks: number[];
  pending: boolean;
  /** 対局を終える条件を満たした時に、終了のボタンに出す言葉（飛び／全局終了）。まだなら null */
  endLabel: string | null;
  canUndo: boolean;
  onRiichi: (seat: number, on: boolean) => void;
  onWin: (kind: "tsumo" | "ron", seat: number, face: Face) => void;
  onDraw: () => void;
  onUndo: () => void;
  onEnd: () => void;
  onExit: () => void;
  /** リーチ中の曲が、この端末で流れているか（流れている間だけ、止めるボタンを出す） */
  bgmPlaying: boolean;
  onStopBgm: () => void;
}) {
  const n = game.seats.length;
  const dealer = game.round % n;
  // 下の辺の人から反時計回りに 右 → 上 → 左（3人の時は上が空く）
  const faces: Face[] = n === 4 ? ["bottom", "right", "top", "left"] : ["bottom", "right", "left"];
  const round = roundName(game.round, game.rules.mode);

  // この表示の間は、後ろの画面がスクロールしないようにする
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  return (
    <div className={`ct n${n}`} role="region" aria-label="卓の真ん中に置く表示">
      {faces.map((face, offset) => {
        const seat = (viewer + offset) % n;
        const p = room.players.find((x) => x.id === game.seats[seat]);
        const name = p?.name ?? "?";
        const isDealer = seat === dealer;
        const riichi = game.riichi[seat];
        const score = game.scores[seat];
        // 1位の人には2位との差、ほかの人にはトップとの差を出す
        const others = game.scores.filter((_, s) => s !== seat);
        const best = Math.max(...others);
        const first = ranks[seat] === 1;
        return (
          <div key={seat} className={`ct-seat pos-${face}`}>
            <div className={`ct-panel${isDealer ? " is-dealer" : ""}${riichi ? " is-riichi" : ""}`}>
              <div className="ct-info">
                <div className="ct-round">
                  {round} {game.honba}本場・供託 <span className="num">{fmt(game.pot)}</span>
                </div>
                <div className="ct-head">
                  <span className={`wind${isDealer ? " dealer" : ""}`}>{WINDS[(seat - dealer + n) % n]}</span>
                  <span className="ct-name">
                    <ColorDot color={p?.color ?? "#999"} />
                    <span className="ct-name-text">{name}</span>
                  </span>
                  <span className={`rank-badge r${ranks[seat]}`}>{ranks[seat]}位</span>
                </div>
                <div className={`ct-score num${score < 0 ? " minus" : ""}`}>{fmt(score)}</div>
                <div className="ct-diff">
                  <span className="diff-label">{first ? "2位と" : "トップと"}</span>
                  <Delta value={score - best} />
                </div>
              </div>
              <div className="ct-btns">
                <button
                  type="button"
                  className={`riichi-btn${riichi ? " on" : ""}`}
                  aria-pressed={riichi}
                  aria-label={riichi ? `${name}のリーチを取り消す` : `${name}がリーチする`}
                  disabled={pending}
                  onClick={() => onRiichi(seat, !riichi)}
                >
                  <span className="stick" aria-hidden="true" />
                  {riichi ? "リーチ中" : "リーチ"}
                </button>
                <button type="button" className="btn primary" aria-label={`${name}がツモ`} onClick={() => onWin("tsumo", seat, face)}>
                  ツモ
                </button>
                <button type="button" className="btn primary" aria-label={`${name}がロン`} onClick={() => onWin("ron", seat, face)}>
                  ロン
                </button>
              </div>
            </div>
          </div>
        );
      })}

      <div className="ct-center">
        <div className="ct-center-info">
          <div className="ct-center-round">{round}</div>
          <div className="ct-center-sub">{game.honba}本場</div>
          <div className="ct-center-sub">
            供託 <b className="num">{fmt(game.pot)}</b>
          </div>
        </div>
        <div className="ct-center-btns">
          <button type="button" className="btn dark" onClick={onDraw}>
            流局
          </button>
          <button type="button" className="btn" disabled={!canUndo} onClick={onUndo}>
            元に戻す
          </button>
          {bgmPlaying ? (
            <button type="button" className="btn bgm-stop" onClick={onStopBgm}>
              <span aria-hidden="true">♪</span> 曲を止める
            </button>
          ) : null}
          {endLabel ? (
            <button type="button" className="btn end" onClick={onEnd}>
              {endLabel}・終了
            </button>
          ) : null}
          <button type="button" className="btn on-dark" onClick={onExit}>
            手元に戻す
          </button>
        </div>
      </div>
    </div>
  );
}
