"use client";
// 対局の結果を消す前の確認（どの対局かを見せてから消す）。
import { fmt, fmtDateTime, fmtPt } from "@/lib/format";
import type { GameResult } from "@/lib/types";
import { Modal } from "./ui";
import type { RoomApi } from "./useRoom";

export type Notify = (message: string, kind?: "info" | "error") => void;

export function ResultDeleteDialog({
  result,
  api,
  notify,
  onClose,
}: {
  result: GameResult;
  api: RoomApi;
  notify: Notify;
  onClose: () => void;
}) {
  const entries = [...result.entries].sort((a, b) => a.rank - b.rank);
  const remove = async () => {
    if (await api.dispatch({ type: "result_set_deleted", id: result.id, deleted: true })) {
      notify("対局の結果を消しました。");
      onClose();
    }
  };
  return (
    <Modal
      title="この対局の結果を消す"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>
            やめる
          </button>
          <button type="button" className="btn danger" disabled={api.pending} onClick={remove}>
            この結果を消す
          </button>
        </>
      }
    >
      <div className="history-head">
        <span className="history-date">{fmtDateTime(result.at)}</span>
        <span className="tag">{result.mode}人</span>
        {result.source === "manual" ? <span className="tag gray">結果のみ入力</span> : null}
        {result.note ? <span className="history-note">{result.note}</span> : null}
      </div>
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
      <p className="note">
        消すと、ランキングの集計と対局の履歴から外れます。まちがえて消した時は、「対局の履歴」で「消した結果も表示する」にチェックを入れると元に戻せます。
      </p>
    </Modal>
  );
}
