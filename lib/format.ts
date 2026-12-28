// 表示用の書式。

/** 3桁カンマ */
export function fmt(n: number): string {
  const s = Math.abs(Math.round(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return n < 0 ? `−${s}` : s;
}

/** 符号つき（+1,000 / −1,000 / ±0） */
export function signed(n: number): string {
  if (n === 0) return "±0";
  return n > 0 ? `+${fmt(n)}` : fmt(n);
}

/** pt（10倍の整数）を「+52.3」の形にする */
export function fmtPt(ptT: number): string {
  const v = Math.round(ptT);
  const abs = Math.abs(v);
  const body = `${Math.floor(abs / 10).toLocaleString("ja-JP")}.${abs % 10}`;
  if (v === 0) return "±0.0";
  return v > 0 ? `+${body}` : `−${body}`;
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

/** YYYY/MM/DD */
export function fmtDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
}

/** YYYY/MM/DD HH:MM */
export function fmtDateTime(ms: number): string {
  const d = new Date(ms);
  return `${fmtDate(ms)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** HH:MM */
export function fmtTime(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** <input type="datetime-local"> 用の値 */
export function toLocalInput(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** <input type="date"> 用の値 */
export function toDateInput(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
