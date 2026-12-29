// リーチ中に流す曲の決まりごと（設定の形・曲の選び方・ファイルの確かめ方・表示の作り方）。
// 画面にも端末にも依存しない。曲そのものはアプリに入れず、使う人が自分の端末のファイルを選ぶ。

export type BgmVolume = "low" | "mid" | "high";

export const BGM_VOLUMES: { value: BgmVolume; label: string }[] = [
  { value: "low", label: "小さめ" },
  { value: "mid", label: "ふつう" },
  { value: "high", label: "大きめ" },
];

/** 曲の大きさ（1 が、ファイルそのままの大きさ） */
export const BGM_GAIN: Record<BgmVolume, number> = { low: 0.25, mid: 0.5, high: 0.85 };

/** リーチの声が鳴っている間は、曲をこの倍率まで下げる */
export const BGM_DUCK = 0.35;

/** 選べるファイルの大きさの上限（40MB。ふつうの曲の mp3・m4a なら十分に収まる） */
export const BGM_MAX_BYTES = 40 * 1024 * 1024;

/** 1台の端末に保存できる曲の数 */
export const BGM_MAX_SONGS = 20;

/** 流し始める位置の上限（秒） */
export const BGM_MAX_START = 900;

/** はじめの版（1曲だけ保存できた頃）に保存した曲の ID */
export const LEGACY_SONG_ID = "riichi";

/** 「どの曲を流すか」の特別な値。これ以外は、曲の ID */
export const BGM_RANDOM = "random";
export const BGM_NONE = "none";

export interface BgmSetting {
  /** リーチ中に曲を流すか（曲を入れていない間は、流れない） */
  on: boolean;
  volume: BgmVolume;
  /** 曲を決めていない人のリーチで流す曲。"random"（毎回ちがう曲）か、曲の ID */
  pick: string;
  /** 曲ごとの、流し始める位置（秒）。入っていない曲は、頭から流す */
  starts: Record<string, number>;
  /** 対局者ごとの曲（対局者の ID → "random"／"none"／曲の ID）。決めていない人は入れない */
  players: Record<string, string>;
}

export const DEFAULT_BGM: BgmSetting = { on: true, volume: "mid", pick: BGM_RANDOM, starts: {}, players: {} };

function cleanStart(v: unknown): number {
  const n = typeof v === "number" && Number.isFinite(v) ? Math.round(v) : 0;
  return Math.min(Math.max(n, 0), BGM_MAX_START);
}

/** 保存してあった設定を、使える形に直す（壊れた値は、はじめの値にする） */
export function normalizeBgmSetting(raw: unknown): BgmSetting {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const volume = BGM_VOLUMES.some((v) => v.value === r.volume) ? (r.volume as BgmVolume) : DEFAULT_BGM.volume;

  const starts: Record<string, number> = {};
  if (r.starts && typeof r.starts === "object") {
    for (const [id, v] of Object.entries(r.starts)) {
      const n = cleanStart(v);
      if (n > 0) starts[id] = n;
    }
  }
  // はじめの版（曲は1つ、位置も1つ）の設定を引き継ぐ
  const legacy = cleanStart(r.startAt);
  if (legacy > 0 && !(LEGACY_SONG_ID in starts)) starts[LEGACY_SONG_ID] = legacy;

  const players: Record<string, string> = {};
  if (r.players && typeof r.players === "object") {
    for (const [id, v] of Object.entries(r.players)) {
      if (typeof v === "string" && v) players[id] = v;
    }
  }
  return {
    on: typeof r.on === "boolean" ? r.on : DEFAULT_BGM.on,
    volume,
    pick: typeof r.pick === "string" && r.pick ? r.pick : BGM_RANDOM,
    starts,
    players,
  };
}

/** 端末に保存してあった文字列から、設定を読む */
export function parseBgmSetting(text: string | null): BgmSetting {
  if (!text) return DEFAULT_BGM;
  try {
    return normalizeBgmSetting(JSON.parse(text));
  } catch {
    return DEFAULT_BGM;
  }
}

/**
 * そのリーチで流す曲を決める。流さない時は null。
 * - その人が曲を決めていれば、その曲（「流さない」なら null、「ランダム」なら毎回ちがう曲）
 * - 決めていない人（決めた曲が外されていた人も）は、端末の設定どおり
 * - ランダムの時は、2曲以上あれば、いま流れている曲（current）とは別の曲にする
 */
export function pickBgmSong(opts: {
  setting: BgmSetting;
  /** この端末に入っている曲の ID */
  songIds: string[];
  /** リーチした人の ID */
  playerId?: string;
  /** いま流れている曲の ID（流れていなければ null） */
  current: string | null;
  /** 0 以上 1 未満の数を返す関数（テストで結果を決めるため。ふだんは Math.random） */
  random?: () => number;
}): string | null {
  const { setting, songIds, playerId, current } = opts;
  if (songIds.length === 0) return null;
  const random = opts.random ?? Math.random;
  const pickRandom = () => {
    const pool = songIds.length > 1 ? songIds.filter((id) => id !== current) : songIds;
    return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))];
  };
  const choice = playerId ? setting.players[playerId] : undefined;
  if (choice === BGM_NONE) return null;
  if (choice === BGM_RANDOM) return pickRandom();
  if (choice && songIds.includes(choice)) return choice;
  if (songIds.includes(setting.pick)) return setting.pick;
  return pickRandom();
}

/** 曲を外した時に、その曲を指していた設定を片づける */
export function removeSongFromSetting(setting: BgmSetting, songId: string): BgmSetting {
  const starts = { ...setting.starts };
  delete starts[songId];
  const players: Record<string, string> = {};
  for (const [id, v] of Object.entries(setting.players)) {
    if (v !== songId) players[id] = v;
  }
  return { ...setting, pick: setting.pick === songId ? BGM_RANDOM : setting.pick, starts, players };
}

const SOUND_FILE = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|weba)$/i;

/** 選んだファイルが曲として使えそうかを確かめる。使えない時は、画面に出す説明を返す */
export function checkBgmFile(file: { name: string; type: string; size: number }): string | null {
  if (!file.type.startsWith("audio/") && !SOUND_FILE.test(file.name)) {
    return "音楽のファイルではないようです。mp3 か m4a のファイルを選んでください。";
  }
  if (file.size <= 0) return "中身のないファイルです。別のファイルを選んでください。";
  if (file.size > BGM_MAX_BYTES) return "ファイルが大きすぎます（40MB まで）。mp3 か m4a のファイルを選んでください。";
  return null;
}

const SOUND_TYPES: Record<string, string> = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  wav: "audio/wav",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  flac: "audio/flac",
  weba: "audio/webm",
};

/**
 * 曲のファイルの種類。端末が音の種類を教えてくれない時（空や「不明」で届く時）は、名前の終わりから決める
 * （種類が分からないままだと、iPhone で再生できないことがあるため）。
 */
export function songMimeType(name: string, type: string): string {
  if (type.startsWith("audio/")) return type;
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? "";
  return SOUND_TYPES[ext] ?? type;
}

/** 選ぶ欄に出す曲の名前（ファイルの名前から、終わりの「.mp3」などを取ったもの） */
export function songTitle(name: string): string {
  return name.replace(/\.[a-z0-9]{2,5}$/i, "") || name;
}

/**
 * 実際に流し始める位置（秒）。
 * 曲の長さが分かっていて、決めた位置が終わりの5秒前より後ろなら、頭から流す。
 */
export function effectiveStart(startAt: number, seconds: number | null): number {
  if (!(startAt > 0)) return 0;
  if (seconds !== null && startAt > seconds - 5) return 0;
  return startAt;
}

/** その曲を流し始める位置（秒） */
export function startOfSong(setting: BgmSetting, songId: string, seconds: number | null): number {
  return effectiveStart(setting.starts[songId] ?? 0, seconds);
}

/** 「3分43秒」のような、長さの表示 */
export function formatSongLength(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? `${m}分${String(s).padStart(2, "0")}秒` : `${s}秒`;
}

/** 「3.4MB」のような、大きさの表示 */
export function formatSongSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
  return `${Math.max(1, Math.round(bytes / 1024))}KB`;
}
