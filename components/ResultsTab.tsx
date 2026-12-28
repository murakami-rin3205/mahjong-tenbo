"use client";
// 成績（ランキング・対局の履歴）。たまった成績を、条件でしぼって並べ替える。
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { fmt, fmtDate, fmtDateTime, fmtPt, toDateInput, toLocalInput } from "@/lib/format";
import { standing } from "@/lib/room";
import { rulesSummary } from "@/lib/rules";
import { computeStats, filterResults, resultsToCsv, sortStats } from "@/lib/stats";
import type { PlayerStat, ResultFilter, StatKey } from "@/lib/stats";
import type { GameResult, Mode, Room } from "@/lib/types";
import { ResultDeleteDialog } from "./ResultDelete";
import type { Notify } from "./ResultDelete";
import { ColorDot, Delta, Field, Modal, parsePoints, PointsInput, Seg } from "./ui";
import type { RoomApi } from "./useRoom";

type Period = "all" | "today" | "7d" | "month" | "custom";

function periodRange(period: Period, fromDate: string, toDate: string): { from: number | null; to: number | null } {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  switch (period) {
    case "today":
      return { from: startOfToday, to: null };
    case "7d":
      return { from: startOfToday - 6 * 86_400_000, to: null };
    case "month":
      return { from: new Date(now.getFullYear(), now.getMonth(), 1).getTime(), to: null };
    case "custom": {
      const f = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : null;
      const t = toDate ? new Date(`${toDate}T00:00:00`).getTime() + 86_400_000 : null;
      return { from: f !== null && Number.isFinite(f) ? f : null, to: t !== null && Number.isFinite(t) ? t : null };
    }
    default:
      return { from: null, to: null };
  }
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

interface Column {
  key: StatKey;
  label: string;
  /** はじめに押した時の並び（小さい順が良い項目は asc） */
  first: "asc" | "desc";
  render: (s: PlayerStat) => ReactNode;
  only4?: boolean;
}

const COLUMNS: Column[] = [
  { key: "games", label: "対局数", first: "desc", render: (s) => s.games },
  {
    key: "totalPtT",
    label: "合計",
    first: "desc",
    render: (s) => <b className={s.totalPtT > 0 ? "plus" : s.totalPtT < 0 ? "minus" : ""}>{fmtPt(s.totalPtT)}</b>,
  },
  {
    key: "avgPtT",
    label: "平均",
    first: "desc",
    render: (s) => <span className={s.avgPtT > 0 ? "plus" : s.avgPtT < 0 ? "minus" : ""}>{fmtPt(Math.round(s.avgPtT))}</span>,
  },
  { key: "avgRank", label: "平均順位", first: "asc", render: (s) => s.avgRank.toFixed(2) },
  { key: "rank1", label: "1位", first: "desc", render: (s) => s.rankCounts[0] },
  { key: "rank2", label: "2位", first: "desc", render: (s) => s.rankCounts[1] },
  { key: "rank3", label: "3位", first: "desc", render: (s) => s.rankCounts[2] },
  { key: "rank4", label: "4位", first: "desc", render: (s) => s.rankCounts[3], only4: true },
  { key: "topRate", label: "トップ率", first: "desc", render: (s) => pct(s.topRate) },
  { key: "rentaiRate", label: "連対率", first: "desc", render: (s) => pct(s.rentaiRate) },
  { key: "lastRate", label: "ラス率", first: "asc", render: (s) => pct(s.lastRate) },
  { key: "maxPoints", label: "最高点", first: "desc", render: (s) => fmt(s.maxPoints) },
  { key: "avgPoints", label: "平均点", first: "desc", render: (s) => fmt(Math.round(s.avgPoints / 100) * 100) },
  { key: "tobi", label: "飛び", first: "asc", render: (s) => s.tobi },
];

function Ranking({ stats, mode }: { stats: PlayerStat[]; mode: "all" | 3 | 4 }) {
  const [key, setKey] = useState<StatKey>("totalPtT");
  const [dir, setDir] = useState<"asc" | "desc">("desc");
  const sorted = useMemo(() => sortStats(stats, key, dir), [stats, key, dir]);
  const columns = COLUMNS.filter((c) => !(c.only4 && mode === 3));
  const pick = (c: Column | { key: StatKey; first: "asc" | "desc" }) => {
    if (c.key === key) setDir(dir === "asc" ? "desc" : "asc");
    else {
      setKey(c.key);
      setDir(c.first);
    }
  };
  const arrow = (k: StatKey) => (k === key ? (dir === "asc" ? "▲" : "▼") : "");

  if (stats.length === 0) return <p className="muted">この条件に当てはまる成績がありません。</p>;

  // スマホ用（カード表示）：並べ替えは見出しの代わりに、選ぶ欄で行う
  const sortOptions: { key: StatKey; label: string; first: "asc" | "desc" }[] = [
    { key: "name", label: "名前", first: "asc" },
    ...columns.map((c) => ({ key: c.key, label: c.label, first: c.first })),
  ];
  const dirLabel = key === "name" ? (dir === "asc" ? "あいうえお順" : "逆の順") : dir === "desc" ? "大きい順" : "小さい順";
  // カードの1行目・2行目にもともと出ている項目以外で並べた時は、その項目を右に出す
  const extra = ["name", "totalPtT", "games", "avgRank"].includes(key) ? null : (columns.find((c) => c.key === key) ?? null);

  return (
    <>
      <div className="rank-narrow">
        <div className="rank-sort">
          <label className="rank-sort-label" htmlFor="rank-sort">
            並べ替え
          </label>
          <select
            id="rank-sort"
            className="input"
            value={key}
            onChange={(e) => {
              const o = sortOptions.find((x) => x.key === e.target.value);
              if (o) {
                setKey(o.key);
                setDir(o.first);
              }
            }}
          >
            {sortOptions.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
          <button type="button" className="btn rank-dir" onClick={() => setDir(dir === "asc" ? "desc" : "asc")} aria-label={`並び順を逆にする（いまは${dirLabel}）`}>
            {dirLabel} {dir === "asc" ? "▲" : "▼"}
          </button>
        </div>
        <ol className="rank-cards">
          {sorted.map((s, i) => (
            <li key={s.playerId}>
              <details className="rank-card">
                <summary>
                  <span className="rank-no num">{i + 1}</span>
                  <span className="rank-main">
                    <span className="rank-name">
                      <ColorDot color={s.color} />
                      <span className="rank-name-text">{s.name}</span>
                    </span>
                    <span className="rank-sub">
                      {s.games}戦・平均順位 {s.avgRank.toFixed(2)}
                    </span>
                  </span>
                  <span className="rank-total">
                    <b className={`num ${s.totalPtT > 0 ? "plus" : s.totalPtT < 0 ? "minus" : ""}`}>{fmtPt(s.totalPtT)}</b>
                    <span className={`rank-key num${extra ? " on" : ""}`}>{extra ? <>{extra.label} {extra.render(s)}</> : "合計"}</span>
                  </span>
                  <span className="rank-chevron" aria-hidden="true" />
                </summary>
                <dl className="rank-detail">
                  {columns.map((c) => (
                    <div key={c.key} className={c.key === key ? "sorted" : undefined}>
                      <dt>{c.label}</dt>
                      <dd className="num">{c.render(s)}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            </li>
          ))}
        </ol>
        <p className="muted small">名前を押すと、くわしい成績が開きます。</p>
      </div>
      <p className="muted small rank-wide">見出しを押すと、その項目で並べ替えます。もう一度押すと逆順になります。</p>
      <div className="table-wrap rank-wide">
        <table className="rank-table">
          <thead>
            <tr>
              <th className="c">#</th>
              <th className="sticky">
                <button type="button" className={`th-btn${key === "name" ? " on" : ""}`} onClick={() => pick({ key: "name", first: "asc" })}>
                  名前 {arrow("name")}
                </button>
              </th>
              {columns.map((c) => (
                <th key={c.key} className="r" aria-sort={c.key === key ? (dir === "asc" ? "ascending" : "descending") : "none"}>
                  <button type="button" className={`th-btn${c.key === key ? " on" : ""}`} onClick={() => pick(c)}>
                    {c.label} {arrow(c.key)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((s, i) => (
              <tr key={s.playerId}>
                <td className="c muted">{i + 1}</td>
                <th className="sticky">
                  <ColorDot color={s.color} />
                  {s.name}
                </th>
                {columns.map((c) => (
                  <td key={c.key} className={`r num${c.key === key ? " sorted" : ""}`}>
                    {c.render(s)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function ResultDetail({ result, onClose }: { result: GameResult; onClose: () => void }) {
  const bySeat = [...result.entries].sort((a, b) => a.seat - b.seat);
  return (
    <Modal title={`${fmtDateTime(result.at)} の記録`} onClose={onClose} wide>
      <p className="muted small">{rulesSummary(result.rules)}</p>
      {result.log.length === 0 ? (
        <p className="note">この成績は結果だけを入力したものなので、局ごとの記録はありません。</p>
      ) : (
        <ol className="log">
          {result.log.map((l, i) => (
            <li key={i}>
              <div className="log-head">
                <span className="log-label">{l.label}</span>
              </div>
              <div className="log-text">{l.text}</div>
              <div className="log-deltas">
                {l.deltas.map((d, seat) =>
                  d === 0 ? null : (
                    <span key={seat} className="log-delta">
                      {bySeat[seat]?.name} <Delta value={d} />
                    </span>
                  ),
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </Modal>
  );
}

function ManualAdd({ room, api, onClose }: { room: Room; api: RoomApi; onClose: () => void }) {
  const players = room.players.filter((p) => !p.deleted);
  const [mode, setMode] = useState<Mode>(4);
  const [ids, setIds] = useState<string[]>(["", "", "", ""]);
  const [points, setPoints] = useState<string[]>(["", "", "", ""]);
  const [at, setAt] = useState(() => toLocalInput(Date.now()));
  const [note, setNote] = useState("");
  const rules = room.defaults[mode];

  const rowIds = ids.slice(0, mode);
  const parsed = points.slice(0, mode).map(parsePoints);
  const complete = rowIds.every(Boolean) && new Set(rowIds).size === mode && parsed.every((p) => p !== null && p % 100 === 0);
  const st = complete ? standing(parsed as number[], rules) : null;
  const total = parsed.reduce<number>((a, b) => a + (b ?? 0), 0);
  const expected = rules.startPoints * mode;
  const atMs = new Date(at).getTime();

  const save = async () => {
    if (!complete) return;
    const ok = await api.dispatch({
      type: "result_add",
      mode,
      rules,
      at: Number.isFinite(atMs) ? atMs : Date.now(),
      entries: rowIds.map((playerId, i) => ({ playerId, points: parsed[i] as number })),
      note,
    });
    if (ok) onClose();
  };

  return (
    <Modal
      title="結果だけを入力する"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>
            やめる
          </button>
          <button type="button" className="btn primary" disabled={!complete || api.pending} onClick={save}>
            成績に記録する
          </button>
        </>
      }
    >
      <p className="note">アプリを使わずに打った対局の、最終の点数だけを記録します。</p>
      <Field label="人数">
        <Seg
          value={mode}
          options={[
            { value: 4, label: "4人麻雀" },
            { value: 3, label: "3人麻雀" },
          ]}
          onChange={setMode}
        />
      </Field>
      <Field label="対局した日時">
        <input className="input" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} aria-label="対局した日時" />
      </Field>
      <Field label="最終の点数（起家から順に）" hint={`マイナスの点数は「±」を押して入れます。同点の時は、上の行の人が上の順位になります。計算に使うルール：${rulesSummary(rules)}`}>
        {Array.from({ length: mode }, (_, i) => (
          <div key={i} className="manual-row">
            <select
              className="input"
              value={ids[i]}
              aria-label={`${i + 1}人目の対局者`}
              onChange={(e) => setIds((x) => x.map((v, j) => (j === i ? e.target.value : v)))}
            >
              <option value="">対局者を選ぶ</option>
              {players.map((p) => (
                <option key={p.id} value={p.id} disabled={rowIds.includes(p.id) && ids[i] !== p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <PointsInput
              value={points[i]}
              onChange={(v) => setPoints((x) => x.map((p, j) => (j === i ? v : p)))}
              ariaLabel={`${i + 1}人目の点数`}
              allowNegative
            />
            <span className="unit">点</span>
            <span className="manual-pt">
              {st ? (
                <>
                  {st.rank[i]}位 <b className={st.ptT[i] > 0 ? "plus" : st.ptT[i] < 0 ? "minus" : ""}>{fmtPt(st.ptT[i])}</b>
                </>
              ) : null}
            </span>
          </div>
        ))}
      </Field>
      {parsed.every((p) => p !== null) ? (
        <div className={`sum-check${total === expected ? " ok" : " ng"}`}>
          合計 {fmt(total)}点
          {total === expected ? "：持ち点の合計と合っています" : `：持ち点の合計 ${fmt(expected)}点と ${fmt(Math.abs(total - expected))}点ずれています（このままでも記録できます）`}
        </div>
      ) : null}
      {players.length < mode ? <p className="note">先に「対局者」の画面で、{mode}人以上を登録してください。</p> : null}
      <Field label="メモ（任意）">
        <input className="input" value={note} maxLength={100} onChange={(e) => setNote(e.target.value)} aria-label="メモ" />
      </Field>
    </Modal>
  );
}

export function ResultsTab({
  room,
  results,
  loaded,
  api,
  notify,
}: {
  room: Room;
  results: GameResult[];
  loaded: boolean;
  api: RoomApi;
  notify: Notify;
}) {
  const [view, setView] = useState<"ranking" | "history">("ranking");
  const [mode, setMode] = useState<"all" | 3 | 4>("all");
  const [period, setPeriod] = useState<Period>("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState(() => toDateInput(Date.now()));
  const [order, setOrder] = useState<"new" | "old" | "top">("new");
  const [showDeleted, setShowDeleted] = useState(false);
  const [adding, setAdding] = useState(false);
  const [detail, setDetail] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  /** 「結果を消す」から来た時に、消し方の案内を出す */
  const [guide, setGuide] = useState(false);
  const historyRef = useRef<HTMLDivElement>(null);

  const filter: ResultFilter = useMemo(() => ({ mode, ...periodRange(period, fromDate, toDate) }), [mode, period, fromDate, toDate]);
  const live = useMemo(() => filterResults(results, filter), [results, filter]);
  const stats = useMemo(() => computeStats(live, room.players), [live, room.players]);
  const history = useMemo(() => {
    const list = filterResults(results, filter, showDeleted);
    const top = (r: GameResult) => Math.max(...r.entries.map((e) => e.points));
    return [...list].sort((a, b) => (order === "new" ? b.at - a.at : order === "old" ? a.at - b.at : top(b) - top(a) || b.at - a.at));
  }, [results, filter, showDeleted, order]);
  const deletedCount = results.filter((r) => r.deleted).length;
  const detailResult = detail ? results.find((r) => r.id === detail) : undefined;
  const deletingResult = deleting ? results.find((r) => r.id === deleting && !r.deleted) : undefined;
  const canDelete = results.some((r) => !r.deleted);

  const changeView = (v: "ranking" | "history") => {
    setView(v);
    setGuide(false);
  };
  const startDelete = () => {
    setView("history");
    setGuide(true);
  };
  // 案内を出した時は、対局の一覧が見える位置まで動かす
  useEffect(() => {
    if (guide && view === "history") historyRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [guide, view]);

  const downloadCsv = () => {
    const csv = resultsToCsv([...live].sort((a, b) => a.at - b.at), fmtDateTime);
    const blob = new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `麻雀成績_${fmtDate(Date.now()).replace(/\//g, "")}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const restore = async (r: GameResult) => {
    if (await api.dispatch({ type: "result_set_deleted", id: r.id, deleted: false })) notify("対局の結果を元に戻しました。");
  };

  return (
    <div className="stack">
      <section className="card">
        <div className="row-between wrap">
          <Seg
            value={view}
            options={[
              { value: "ranking", label: "ランキング" },
              { value: "history", label: "対局の履歴" },
            ]}
            onChange={changeView}
            label="表示の切り替え"
          />
          <div className="btn-row results-tools">
            <button type="button" className="btn small" onClick={() => setAdding(true)}>
              結果だけを入力
            </button>
            <button type="button" className="btn small" onClick={startDelete} disabled={!canDelete}>
              結果を消す
            </button>
            <button type="button" className="btn small" onClick={downloadCsv} disabled={live.length === 0}>
              CSVで書き出す
            </button>
          </div>
        </div>

        <div className="filters">
          <Field label="人数">
            <Seg
              value={mode}
              options={[
                { value: "all", label: "すべて" },
                { value: 4, label: "4人" },
                { value: 3, label: "3人" },
              ]}
              onChange={setMode}
            />
          </Field>
          <Field label="期間">
            <Seg
              value={period}
              options={[
                { value: "all", label: "すべて" },
                { value: "today", label: "今日" },
                { value: "7d", label: "7日間" },
                { value: "month", label: "今月" },
                { value: "custom", label: "日付指定" },
              ]}
              onChange={setPeriod}
            />
          </Field>
          {period === "custom" ? (
            <div className="date-range">
              <input className="input" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} aria-label="開始日" />
              <span>〜</span>
              <input className="input" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} aria-label="終了日" />
            </div>
          ) : null}
        </div>
        <p className="count-line">
          {loaded ? (
            <>
              対象の対局：<b>{live.length}</b>回
            </>
          ) : (
            "成績を読み込んでいます…"
          )}
        </p>

        {view === "ranking" ? (
          <Ranking stats={stats} mode={mode} />
        ) : (
          <div ref={historyRef} className="history-area">
            {guide && history.some((r) => !r.deleted) ? (
              <p className="note guide" role="status">
                消したい対局の「この結果を消す」を押してください。消す前に、もう一度確認の画面が出ます。
              </p>
            ) : null}
            <div className="row-between wrap">
              <Field label="並び順">
                <Seg
                  value={order}
                  options={[
                    { value: "new", label: "新しい順" },
                    { value: "old", label: "古い順" },
                    { value: "top", label: "1位の点数が高い順" },
                  ]}
                  onChange={setOrder}
                />
              </Field>
              {deletedCount > 0 ? (
                <label className="check">
                  <input type="checkbox" checked={showDeleted} onChange={(e) => setShowDeleted(e.target.checked)} />
                  消した結果も表示する（{deletedCount}件）
                </label>
              ) : null}
            </div>
            {history.length === 0 ? (
              <p className="muted">この条件に当てはまる成績がありません。</p>
            ) : (
              <ul className="history">
                {history.map((r) => (
                  <li key={r.id} className={r.deleted ? "is-deleted" : ""}>
                    <div className="history-head">
                      <span className="history-date">{fmtDateTime(r.at)}</span>
                      <span className="tag">{r.mode}人</span>
                      {r.source === "manual" ? <span className="tag gray">結果のみ入力</span> : null}
                      {r.deleted ? <span className="tag red">消した結果</span> : null}
                      {r.note ? <span className="history-note">{r.note}</span> : null}
                    </div>
                    <div className={`history-entries n${r.mode}`}>
                      {[...r.entries]
                        .sort((a, b) => a.rank - b.rank)
                        .map((e) => (
                          <div key={e.playerId} className="history-entry">
                            <span className={`rank-badge r${e.rank}`}>{e.rank}位</span>
                            <span className="history-name">{e.name}</span>
                            <span className="num">{fmt(e.points)}</span>
                            <span className={`num pt ${e.ptT > 0 ? "plus" : e.ptT < 0 ? "minus" : ""}`}>{fmtPt(e.ptT)}</span>
                          </div>
                        ))}
                    </div>
                    <div className="btn-row">
                      <button type="button" className="btn small" onClick={() => setDetail(r.id)}>
                        局ごとの記録
                      </button>
                      {r.deleted ? (
                        <button type="button" className="btn small" disabled={api.pending} onClick={() => restore(r)}>
                          元に戻す
                        </button>
                      ) : (
                        <button type="button" className="btn small danger-line" onClick={() => setDeleting(r.id)}>
                          この結果を消す
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {adding ? <ManualAdd room={room} api={api} onClose={() => setAdding(false)} /> : null}
      {detailResult ? <ResultDetail result={detailResult} onClose={() => setDetail(null)} /> : null}
      {deletingResult ? <ResultDeleteDialog result={deletingResult} api={api} notify={notify} onClose={() => setDeleting(null)} /> : null}
    </div>
  );
}
