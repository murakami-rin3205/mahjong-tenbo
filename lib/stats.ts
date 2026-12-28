// たまった成績を、対局者ごとに集計する。
import type { GameResult, Player } from "./types.ts";

export interface ResultFilter {
  mode: "all" | 3 | 4;
  /** この日時以降（ミリ秒）。指定なしは null */
  from: number | null;
  /** この日時より前（ミリ秒）。指定なしは null */
  to: number | null;
}

export interface PlayerStat {
  playerId: string;
  name: string;
  color: string;
  games: number;
  /** 合計 pt（10倍の整数） */
  totalPtT: number;
  /** 平均 pt（10倍。小数あり） */
  avgPtT: number;
  avgRank: number;
  /** 1位〜4位の回数 */
  rankCounts: number[];
  /** 1位の割合（0〜1） */
  topRate: number;
  /** 2位以内の割合 */
  rentaiRate: number;
  /** 最下位の割合 */
  lastRate: number;
  /** 0点未満で終わった回数 */
  tobi: number;
  maxPoints: number;
  minPoints: number;
  avgPoints: number;
}

export function filterResults(results: GameResult[], filter: ResultFilter, includeDeleted = false): GameResult[] {
  return results.filter((r) => {
    if (r.deleted && !includeDeleted) return false;
    if (filter.mode !== "all" && r.mode !== filter.mode) return false;
    if (filter.from !== null && r.at < filter.from) return false;
    if (filter.to !== null && r.at >= filter.to) return false;
    return true;
  });
}

export function computeStats(results: GameResult[], players: Player[]): PlayerStat[] {
  const byId = new Map<string, PlayerStat & { pointsSum: number; rankSum: number }>();
  for (const r of results) {
    if (r.deleted) continue;
    for (const e of r.entries) {
      let s = byId.get(e.playerId);
      if (!s) {
        const p = players.find((x) => x.id === e.playerId);
        s = {
          playerId: e.playerId,
          name: p?.name ?? e.name,
          color: p?.color ?? "#6B7280",
          games: 0,
          totalPtT: 0,
          avgPtT: 0,
          avgRank: 0,
          rankCounts: [0, 0, 0, 0],
          topRate: 0,
          rentaiRate: 0,
          lastRate: 0,
          tobi: 0,
          maxPoints: -Infinity,
          minPoints: Infinity,
          avgPoints: 0,
          pointsSum: 0,
          rankSum: 0,
        };
        byId.set(e.playerId, s);
      }
      s.games += 1;
      s.totalPtT += e.ptT;
      s.rankSum += e.rank;
      s.pointsSum += e.points;
      s.rankCounts[e.rank - 1] = (s.rankCounts[e.rank - 1] ?? 0) + 1;
      if (e.rank === r.mode) s.lastRate += 1; // いったん回数として数える
      if (e.points < 0) s.tobi += 1;
      s.maxPoints = Math.max(s.maxPoints, e.points);
      s.minPoints = Math.min(s.minPoints, e.points);
    }
  }
  return [...byId.values()].map(({ pointsSum, rankSum, ...s }) => ({
    ...s,
    avgPtT: s.totalPtT / s.games,
    avgRank: rankSum / s.games,
    avgPoints: pointsSum / s.games,
    topRate: s.rankCounts[0] / s.games,
    rentaiRate: (s.rankCounts[0] + s.rankCounts[1]) / s.games,
    lastRate: s.lastRate / s.games,
  }));
}

export type StatKey =
  | "name"
  | "games"
  | "totalPtT"
  | "avgPtT"
  | "avgRank"
  | "topRate"
  | "rentaiRate"
  | "lastRate"
  | "tobi"
  | "maxPoints"
  | "minPoints"
  | "avgPoints"
  | "rank1"
  | "rank2"
  | "rank3"
  | "rank4";

function statValue(s: PlayerStat, key: StatKey): number | string {
  switch (key) {
    case "rank1":
      return s.rankCounts[0];
    case "rank2":
      return s.rankCounts[1];
    case "rank3":
      return s.rankCounts[2];
    case "rank4":
      return s.rankCounts[3];
    default:
      return s[key];
  }
}

export function sortStats(stats: PlayerStat[], key: StatKey, dir: "asc" | "desc"): PlayerStat[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...stats].sort((a, b) => {
    const x = statValue(a, key);
    const y = statValue(b, key);
    const c = typeof x === "string" || typeof y === "string" ? String(x).localeCompare(String(y), "ja") : x - y;
    // 同じ値の時は合計 pt の多い順
    return c !== 0 ? c * sign : b.totalPtT - a.totalPtT;
  });
}

/** 成績を CSV にする（Excel で開けるように BOM つきで保存する想定） */
export function resultsToCsv(results: GameResult[], fmtDateTime: (ms: number) => string): string {
  // 名前やメモが「=」などで始まると、表計算ソフトが数式として実行してしまうので、文字として扱わせる
  const safe = (s: string) => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);
  const rows: string[][] = [["日時", "人数", "順位", "名前", "点数", "pt", "メモ"]];
  for (const r of results) {
    const sorted = [...r.entries].sort((a, b) => a.rank - b.rank);
    for (const e of sorted) {
      rows.push([
        fmtDateTime(r.at),
        `${r.mode}人`,
        String(e.rank),
        safe(e.name),
        String(e.points),
        (e.ptT / 10).toFixed(1),
        safe(r.note),
      ]);
    }
  }
  return rows.map((row) => row.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\r\n");
}
