# 声の wav を数値で確かめる（Claude は音を耳で聞けないので、長さ・高さ・音量を数字で見る）。
#
#   python scripts/sound/chara/analyze.py <wav> [<wav> ...]
#
# 出すもの: 長さ、声が出ている区間、声の高さ（中央値と動き）、音量（平均と山）。
import sys
import wave

import numpy as np


def read_wav(path):
    with wave.open(path, "rb") as w:
        sr, ch, width, n = w.getframerate(), w.getnchannels(), w.getsampwidth(), w.getnframes()
        raw = w.readframes(n)
    if width == 2:
        x = np.frombuffer(raw, dtype="<i2").astype(np.float64) / 32768.0
    elif width == 3:
        b = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 3).astype(np.int32)
        v = b[:, 0] | (b[:, 1] << 8) | (b[:, 2] << 16)
        v = np.where(v >= 1 << 23, v - (1 << 24), v)
        x = v.astype(np.float64) / float(1 << 23)
    elif width == 4:
        x = np.frombuffer(raw, dtype="<i4").astype(np.float64) / float(1 << 31)
    else:
        x = (np.frombuffer(raw, dtype=np.uint8).astype(np.float64) - 128.0) / 128.0
    if ch > 1:
        x = x.reshape(-1, ch).mean(axis=1)
    return sr, x


def frames(x, size, hop):
    n = 1 + max(0, (len(x) - size) // hop)
    idx = np.arange(size)[None, :] + hop * np.arange(n)[:, None]
    return x[idx]


def pitch_track(x, sr, lo=70.0, hi=650.0):
    """自己相関で、区切りごとの声の高さ（Hz）を出す。声帯が鳴っていない所は 0。"""
    size, hop = int(sr * 0.04), int(sr * 0.01)
    if len(x) < size:
        return np.zeros(0), hop
    win = np.hanning(size)
    fr = frames(x, size, hop)
    fr = (fr - fr.mean(axis=1, keepdims=True)) * win[None, :]
    out = np.zeros(len(fr))
    lag_lo, lag_hi = int(sr / hi), min(int(sr / lo), size // 2)
    level = np.sqrt((fr**2).mean(axis=1))
    gate = max(level.max() * 0.08, 1e-4)
    # 窓をかけると、長い周期ほど山が低く出て、1オクターブ高く測ってしまう。窓そのものの形で割って直す
    wac = np.fft.irfft(np.abs(np.fft.rfft(win, 2 * size)) ** 2)[:size]
    wac = wac / wac[0]
    for i, f in enumerate(fr):
        if level[i] < gate:
            continue
        spec = np.fft.rfft(f, 2 * size)
        ac = np.fft.irfft(np.abs(spec) ** 2)[:size]
        if ac[0] <= 0:
            continue
        ac = ac / ac[0] / np.maximum(wac, 1e-3)
        k = int(np.argmax(ac[lag_lo:lag_hi])) + lag_lo
        # 倍の周期を拾っていないか（半分の周期にも同じくらいの山があれば、そちらを取る）
        half = k // 2
        if half >= lag_lo and ac[half - 2 : half + 3].max() > 0.85 * ac[k]:
            k = half - 2 + int(np.argmax(ac[half - 2 : half + 3]))
        if ac[k] > 0.45:
            out[i] = sr / k
    return out, hop


def median_pitch(x, sr, lo=70.0, hi=650.0):
    """声の高さの中央値（Hz）。声帯の音が見つからなければ 0"""
    f0, _ = pitch_track(x, sr, lo, hi)
    v = f0[f0 > 0]
    return float(np.median(v)) if len(v) else 0.0


def report(path):
    sr, x = read_wav(path)
    dur = len(x) / sr
    size, hop = int(sr * 0.02), int(sr * 0.01)
    lv = np.sqrt((frames(x, size, hop) ** 2).mean(axis=1)) if len(x) >= size else np.zeros(1)
    on = np.where(lv > max(lv.max() * 0.06, 1e-4))[0]
    start, end = (on[0] * hop / sr, (on[-1] * hop + size) / sr) if len(on) else (0.0, 0.0)
    f0, phop = pitch_track(x, sr)
    v = f0[f0 > 0]
    rms = float(np.sqrt((x**2).mean())) if len(x) else 0.0
    peak = float(np.abs(x).max()) if len(x) else 0.0
    db = lambda a: 20 * np.log10(max(a, 1e-9))
    print(f"== {path}")
    print(f"  長さ {dur:.2f}秒 / {sr}Hz / 声の区間 {start:.2f}〜{end:.2f}秒（{end - start:.2f}秒）")
    if len(v):
        print(
            f"  高さ 中央 {np.median(v):.0f}Hz（下 {np.percentile(v, 10):.0f}〜上 {np.percentile(v, 90):.0f}）"
            f" / 声帯が鳴っている時間 {len(v) * phop / sr:.2f}秒"
        )
        third = max(1, len(v) // 3)
        print(f"  抑揚 出だし {np.median(v[:third]):.0f}Hz → 終わり {np.median(v[-third:]):.0f}Hz")
    else:
        print("  高さ 測れず（声帯の音が見つからない）")
    print(f"  音量 平均 {db(rms):.1f}dB / 山 {db(peak):.1f}dB")
    # 声の区間を 0.1 秒ごとの音量で並べる（どこで言い直しているかを見る）
    step = int(sr * 0.1)
    bars = [float(np.sqrt((x[i : i + step] ** 2).mean())) for i in range(0, len(x), step)]
    top = max(bars) if bars else 1.0
    print("  音量の並び " + "".join(" .:-=+*#%@"[min(9, int(9 * b / top))] if top > 0 else " " for b in bars))


if __name__ == "__main__":
    for p in sys.argv[1:]:
        report(p)
