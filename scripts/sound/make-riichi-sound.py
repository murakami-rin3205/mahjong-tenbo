# リーチの時に鳴らす「効果音＋声」を、計算と加工で作る（以前の作り方。いまのアプリの音は別物）。
#
# いまアプリで鳴っている音は、scripts/sound/custom の音声を use-custom-sound.py で mp3 にしたもの。
# このスクリプトは、その前に使っていた作り方を残してある（効果音や声を作り直したくなった時の土台）。
#
#   python scripts/sound/make-riichi-sound.py [ffmpeg.exe の場所]
#      → scripts/sound/work/out/riichi-m.mp3（20代の男性）、riichi-f.mp3（20代の女性）、
#         riichi-girl.mp3（女の子）、riichi-senior.mp3（60代の渋い男性）
#      アプリの音（public/sounds）は上書きしない。使う時は、出来た mp3 を自分で写す。
#
# 効果音は、このファイルの中で波形を計算して作っている（素材の借りものは無い）。
# 声のもと（raw/hf-taro.wav＝男性、hf-hana.wav＝女性）は、音声を作るサービスで
# 「リーチ！！　リーチ！！」と読ませたもの（1つのファイルに、言い方が2回入っている）。
# ここで、声の高さ・長さ・声の太さを人物ごとに整えて4人分の声にしてから、効果音と重ねる。
# 声を差し替えたい時は、下の VOICES を変えて作り直す。
# 必要なもの: python（numpy）と ffmpeg（mp3 にするため）。
import glob
import os
import subprocess
import sys
import wave

import numpy as np

SR = 44100
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "work", "out")  # アプリの音（public/sounds）は上書きしない
rng = np.random.default_rng(20261228)

# 人物ごとの声の作り方
#   file    声のもと（raw フォルダ）
#   take    使う区間（秒）。「リーチ」1回ぶん
#   run     その区間の中で、声帯が鳴っている「リー」の所（秒）
#   hz      もとの声の高さを探す範囲
#   center  仕上がりの声の高さ（Hz）
#   tune    抑揚を作り直す時に書く。「リー」の中の位置（0〜1）と、center からの上げ下げ（半音）の組。
#           もとの読み方は語尾が上がるので、高く入って語尾で下がる形にする
#   sway    tune を書かない時の、もとの抑揚の残し方（1＝そのまま、0＝平ら）。
#           大きく作り直すと出だしの「リ」が別の音に聞こえた声は、こちらで弱めるだけにする
#   stretch 「リー」の長さの倍率
#   size    声の太さ（のどの大きさ）。1より小さい＝太く大人びる、大きい＝細く幼くなる
#   rough   しわがれ（0〜1）
#   tail    語尾の「イ」を残す長さ（秒）。もとの読み方は語尾が「リーチー」と伸びるので、短く切る
VOICES = {
    "m": {
        "file": "hf-taro.wav", "take": (1.66, 2.13), "run": (0.03, 0.245), "hz": (150, 350),
        "center": 245, "tune": [(0, 0.5), (0.4, 1.2), (1, -3.0)], "stretch": 1.6, "size": 1.0, "rough": 0.0,
        "presence": (3000, 2.5), "body": (220, -1.0), "drive": 1.25,
    },
    "f": {
        "file": "hf-hana.wav", "take": (2.58, 3.2), "run": (0.04, 0.335), "hz": (150, 420),
        "center": 285, "sway": 0.5, "stretch": 1.5, "size": 1.0, "rough": 0.0, "tail": 0.001,
        "presence": (3300, 2.5), "body": (250, -1.5), "drive": 1.2,
    },
    "girl": {
        "file": "hf-hana.wav", "take": (0.93, 1.56), "run": (0.04, 0.3), "hz": (150, 420),
        "center": 400, "sway": 0.3, "stretch": 1.4, "size": 1.2, "rough": 0.0, "tail": 0.001,
        "presence": (3600, 2.0), "body": (300, -2.0), "drive": 1.15,
    },
    "senior": {
        "file": "hf-taro.wav", "take": (0.43, 0.88), "run": (0.07, 0.235), "hz": (100, 300),
        "center": 125, "tune": [(0, 0.0), (0.35, 0.6), (1, -3.0)], "stretch": 1.7, "size": 0.95, "rough": 0.4,
        "presence": (2500, 2.0), "body": (190, 2.5), "drive": 1.5,
    },
}

T0 = 0.30  # いちばん大きい音（ドーン）が鳴る時刻
VOICE_AT = T0 + 0.14  # 声が入る時刻（ドーン！の直後）
LENGTH = 2.6  # 全体の長さ（秒）


# ── 基本の部品 ─────────────────────────────────────────────────────────


def t_axis(seconds):
    return np.arange(int(seconds * SR)) / SR


def read_wav(path):
    with wave.open(path) as w:
        sr, ch, n = w.getframerate(), w.getnchannels(), w.getnframes()
        x = np.frombuffer(w.readframes(n), dtype="<i2").astype(np.float64) / 32768
    if ch == 2:
        x = x.reshape(-1, 2).mean(axis=1)
    return x, sr


def write_wav(path, x, sr=SR):
    data = (np.clip(x, -1, 1) * 32767).astype("<i2")
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(data.tobytes())


def resample(x, ratio):
    """長さを ratio 倍にする（ratio < 1 で短く＝高くなる）"""
    n = len(x)
    m = max(1, int(round(n * ratio)))
    spec = np.fft.rfft(x)
    out = np.zeros(m // 2 + 1, dtype=complex)
    k = min(len(spec), len(out))
    out[:k] = spec[:k]
    return np.fft.irfft(out, m) * (m / n)


def eq(x, curve):
    """curve(周波数の配列) → 倍率の配列 で、音の高さごとの大きさを変える"""
    spec = np.fft.rfft(x)
    freqs = np.fft.rfftfreq(len(x), 1 / SR)
    return np.fft.irfft(spec * curve(freqs), len(x))


def lowpass(x, hz, steep=4):
    return eq(x, lambda f: 1 / np.sqrt(1 + (f / hz) ** (2 * steep)))


def highpass(x, hz, steep=4):
    return eq(x, lambda f: 1 / np.sqrt(1 + (hz / np.maximum(f, 1e-6)) ** (2 * steep)))


def bell(f, hz, gain_db, width=1.0):
    """hz のあたりだけを持ち上げる（下げる）山の形"""
    return 10 ** (gain_db / 20 * np.exp(-0.5 * (np.log2(np.maximum(f, 1e-6) / hz) / width) ** 2))


def saturate(x, drive):
    return np.tanh(drive * x) / np.tanh(drive)


def envelope(x, ms=10):
    """音の大きさのなめらかな輪郭"""
    win = max(1, int(SR * ms / 1000))
    return np.sqrt(np.convolve(x * x, np.ones(win) / win, mode="same"))


def compress(x, thresh=0.25, ratio=4.0, ms=8):
    """大きい所を抑えて、全体を前に出す"""
    env = envelope(x, ms) + 1e-9
    over = np.maximum(env / thresh, 1.0)
    gain = over ** (1 / ratio - 1)
    return x * gain


def place(canvas, x, at, gain=1.0):
    """canvas の at 秒の位置に x を足す"""
    i = int(at * SR)
    if i < 0:
        x = x[-i:]
        i = 0
    n = min(len(x), len(canvas) - i)
    if n > 0:
        canvas[i : i + n] += x[:n] * gain


def fade(x, in_ms=0, out_ms=0):
    y = x.copy()
    a, b = int(SR * in_ms / 1000), int(SR * out_ms / 1000)
    if a:
        y[:a] *= np.linspace(0, 1, a)
    if b:
        y[-b:] *= np.linspace(1, 0, b)
    return y


def reverb(x, seconds=1.0, mix=0.2, tail=1.2, low=250, high=6500):
    """広い場所で鳴っているような響き"""
    n = int(SR * tail)
    t = np.arange(n) / SR
    ir = rng.standard_normal(n) * np.exp(-6.9 * t / seconds)
    ir[: int(SR * 0.012)] = 0  # 最初の響きは少し遅らせる
    ir = lowpass(highpass(ir, low, 2), high, 2)
    ir /= np.sqrt((ir**2).sum())
    wet = np.fft.irfft(np.fft.rfft(x, len(x) + n) * np.fft.rfft(ir, len(x) + n), len(x) + n)
    out = np.zeros(len(x) + n)
    out[: len(x)] += x
    out += wet * mix
    return out


def sweep(f):
    """高さが時間で変わる音（f は時刻ごとの周波数の配列）"""
    return np.sin(2 * np.pi * np.cumsum(f) / SR)


# ── 効果音（重め） ─────────────────────────────────────────────────────


def saw_note(freq, seconds, voices=5, spread=0.006, top=9000):
    """厚みのあるシンセの音（少しずつ高さをずらした のこぎり波 を重ねる）"""
    t = t_axis(seconds)
    out = np.zeros(len(t))
    for v in range(voices):
        f = freq * (1 + spread * (v - (voices - 1) / 2) / max(1, (voices - 1) / 2))
        phase = rng.uniform(0, 2 * np.pi)
        harmonics = min(64, int(top / f))
        for h in range(1, harmonics + 1):
            out += np.sin(2 * np.pi * f * h * t + phase * h) / h
    return out / voices


def brass_hit(freqs, seconds, decay, dark=1100, weights=None):
    """金管風の和音を1回鳴らす（鳴り始めが明るく、だんだん丸くなる）"""
    t = t_axis(seconds)
    weights = weights or [1.0] * len(freqs)
    raw = sum(saw_note(f, seconds) * w for f, w in zip(freqs, weights)) / sum(weights)
    k = np.exp(-t / (decay * 0.45))  # 明るさの減り方
    tone = lowpass(raw, 5200, 2) * k + lowpass(raw, dark, 2) * (1 - k)
    amp = np.minimum(t / 0.008, 1.0) * np.exp(-t / decay)
    return fade(tone * amp, out_ms=30)


def riser(seconds):
    """せり上がる音（ゴォォ…）。低い所から持ち上がる"""
    t = t_axis(seconds)
    x = t / seconds
    noise = lowpass(highpass(rng.standard_normal(len(t)), 260, 2), 2600, 2)
    tone = sweep(90 * (9 ** x))  # 90Hz → 810Hz
    growl = saturate(sweep(45 * (4 ** x)), 4.0)  # 低いうなり（ひずませて、小さいスピーカーでも聞こえる高さを足す）
    return noise * x**3 * 0.5 + tone * x**2 * 0.4 + growl * x**2 * 0.35


def taiko(seconds=1.1, low=58, high=210, decay=0.34):
    """ドォン（大太鼓）。胴の低い鳴りに、皮の鳴りとバチの当たりを重ねる"""
    t = t_axis(seconds)
    f = low + (high - low) * np.exp(-t / 0.05)
    body = sweep(f) * np.exp(-t / decay)
    skin = sweep(f * 2.31) * 0.5 * np.exp(-t / (decay * 0.5)) + sweep(f * 3.42) * 0.3 * np.exp(-t / (decay * 0.32))
    skin += sweep(f * 4.7) * 0.18 * np.exp(-t / (decay * 0.2))
    stick = lowpass(highpass(rng.standard_normal(len(t)), 350, 2), 2800, 2) * np.exp(-t / 0.018) * 0.9
    x = body * 0.75 + skin * 1.25 + stick
    # ひずませて倍音を足す（低い音が出ないスマホのスピーカーでも、重さが伝わるように）
    x = saturate(x / np.abs(x).max() * 1.1, 3.2)
    return fade(x, out_ms=90)


def gong(seconds=2.3, base=110.0):
    """ゴォーン（銅鑼）。低い金属の、長い余韻"""
    t = t_axis(seconds)
    out = np.zeros(len(t))
    ratios = [1.0, 1.52, 2.0, 2.63, 3.41, 4.07, 4.98, 6.1, 7.4, 9.2, 11.3]
    for i, r in enumerate(ratios):
        f = base * r * (1 + rng.uniform(-0.006, 0.006))
        life = 1.5 / (1 + 0.32 * i)  # 高い音ほど早く消える
        bloom = 1 - np.exp(-t / (0.004 + 0.012 * i))  # 高い音は少し遅れて広がる
        beat = 1 + 0.12 * np.sin(2 * np.pi * (1.3 + 0.7 * i) * t + rng.uniform(0, 6.28))  # うなり
        out += np.sin(2 * np.pi * f * t + rng.uniform(0, 6.28)) * np.exp(-t / life) * bloom * beat / (1 + 0.42 * i)
    out = saturate(out / np.abs(out).max() * 0.9, 2.0)
    return fade(out, out_ms=400)


def crash(seconds=1.4):
    """ジャーン（シンバル）。重めに、暗い音色で"""
    t = t_axis(seconds)
    noise = lowpass(highpass(rng.standard_normal(len(t)), 2300, 3), 9000, 2)
    amp = np.exp(-t / 0.14) + 0.4 * np.exp(-t / 0.5)
    return fade(noise * amp, out_ms=200)


def shing(seconds=1.4):
    """キーン（金属のきらめき）。ごく小さく足す"""
    t = t_axis(seconds)
    out = np.zeros(len(t))
    partials = [2093.0, 2794.0, 3136.0, 4186.0, 5274.0, 6272.0]
    for i, f in enumerate(partials):
        f *= 1 + rng.uniform(-0.004, 0.004)
        out += np.sin(2 * np.pi * f * t + rng.uniform(0, 6.28)) * np.exp(-t / (0.6 - 0.07 * i)) / (1 + 0.5 * i)
    return fade(out * np.minimum(t / 0.002, 1.0), out_ms=300)


def note(name):
    """音名（例 E4, G#5）を周波数にする"""
    names = {"C": -9, "C#": -8, "D": -7, "D#": -6, "E": -5, "F": -4, "F#": -3, "G": -2, "G#": -1, "A": 0, "A#": 1, "B": 2}
    key, octave = name[:-1], int(name[-1])
    return 440.0 * 2 ** ((names[key] + (octave - 4) * 12) / 12)


def make_sfx():
    """ドン・ドン・ドォーン！ 太鼓と低い金管の3連打に、銅鑼の余韻を重ねる"""
    out = np.zeros(int(LENGTH * SR))
    place(out, fade(riser(T0), out_ms=8), 0.0, 0.5)

    # 低い金管の和音（下の音を太く、上の音はひかえめ）
    b_chord = [note(n) for n in ("B2", "F#3", "B3", "D#4", "F#4", "B4")]
    e_chord = [note(n) for n in ("E2", "B2", "E3", "B3", "E4", "G#4", "B4", "E5")]
    b_w = [1.0, 1.0, 1.0, 0.9, 0.7, 0.5]
    e_w = [1.0, 1.0, 1.0, 1.0, 0.9, 0.8, 0.6, 0.4]
    place(out, brass_hit(b_chord, 0.14, 0.09, dark=1500, weights=b_w), T0 - 0.24, 1.0)
    place(out, brass_hit(b_chord, 0.14, 0.09, dark=1500, weights=b_w), T0 - 0.12, 1.1)
    # 本命の和音：鳴り始めは強く、声が入る頃には後ろへ下がって、長い余韻だけ残す
    place(out, brass_hit(e_chord, 2.2, 0.2, dark=1500, weights=e_w), T0, 1.3)
    place(out, brass_hit(e_chord, 2.2, 0.9, dark=900, weights=e_w), T0, 0.5)

    # 太鼓：前打ち2つ → 大きな1打
    place(out, taiko(0.5, low=80, high=240, decay=0.12), T0 - 0.24, 0.3)
    place(out, taiko(0.5, low=75, high=240, decay=0.13), T0 - 0.12, 0.38)
    place(out, taiko(), T0, 0.62)
    # 銅鑼の余韻
    place(out, gong(), T0, 0.26)
    place(out, crash(), T0, 0.3)
    place(out, shing(), T0, 0.09)
    return highpass(out, 55, 2)


# ── 声 ─────────────────────────────────────────────────────────────────


def f0_track(x, lo, hi, hop=0.004, win=0.03):
    """声の高さを、短い区間ごとに測る。→（時刻[秒]、高さ[Hz]。声帯が鳴っていない所は 0）"""
    n_win, n_hop = int(SR * win), int(SR * hop)
    a, b = int(SR / hi), int(SR / lo)
    loud = envelope(x, 10).max()
    times, pitches = [], []
    for i in range(0, len(x) - n_win, n_hop):
        seg = x[i : i + n_win]
        seg = seg - seg.mean()
        times.append((i + n_win / 2) / SR)
        if np.sqrt((seg**2).mean()) < 0.05 * loud:
            pitches.append(0.0)
            continue
        ac = np.correlate(seg, seg, "full")[n_win - 1 :]
        ac = ac[: b + 1] / (ac[0] + 1e-12) * n_win / (n_win - np.arange(b + 1))
        k = a + int(np.argmax(ac[a : b + 1]))
        # 倍の周期を拾っていないか（半分の周期にも同じくらいの山があれば、そちらを取る）
        half = k // 2
        if half >= a and ac[half - 2 : half + 3].max() > 0.85 * ac[k]:
            k = half - 2 + int(np.argmax(ac[half - 2 : half + 3]))
        pitches.append(SR / k if ac[k] > 0.5 else 0.0)
    return np.array(times), np.array(pitches)


def run_pitch(x, run, hz):
    """「リー」の区間の、声の高さの流れ（抜けた所は前後からつなぐ）"""
    times, pitches = f0_track(x, *hz)
    inside = (times >= run[0]) & (times <= run[1])
    t, p = times[inside], pitches[inside]
    good = p > 0
    p = np.interp(t, t[good], p[good])
    # 1点だけ飛んだ値をならす
    pad = np.pad(p, 2, mode="edge")
    p = np.array([np.median(pad[i : i + 5]) for i in range(len(p))])
    return t, p


def pitch_marks(x, t, p):
    """声帯が1回ふるえるごとの位置（波の山）を、順に拾う"""
    smooth = lowpass(x, 900, 2)
    period = lambda i: SR / np.interp(i / SR, t, p)
    a, b = int(t[0] * SR), int(t[-1] * SR)
    mid_a, mid_b = a + (b - a) // 4, b - (b - a) // 4
    start = mid_a + int(np.argmax(smooth[mid_a:mid_b]))
    marks = [start]
    m = start
    while True:  # 後ろへ
        per = period(m)
        nxt = m + per
        if nxt > b:
            break
        lo, hi = int(nxt - 0.3 * per), int(nxt + 0.3 * per)
        m = lo + int(np.argmax(smooth[lo:hi]))
        marks.append(m)
    m = start
    while True:  # 前へ
        per = period(m)
        prv = m - per
        if prv < a:
            break
        lo, hi = int(prv - 0.3 * per), int(prv + 0.3 * per)
        m = lo + int(np.argmax(smooth[lo:hi]))
        marks.insert(0, m)
    return np.array(marks)


def psola(x, marks, target, stretch, rough=0.0):
    """声帯のふるえ1回ぶんずつを並べ直して、声の高さと長さを変える（声の太さ＝母音の音色は変えない）。
    target(位置 0〜1, もとの高さ) → 仕上げたい高さ"""
    gaps = np.diff(marks)
    periods = np.concatenate([[gaps[0]], (gaps[:-1] + gaps[1:]) / 2, [gaps[-1]]]).astype(int)
    length_in = marks[-1] - marks[0]
    head = min(int(0.045 * SR), length_in // 3)  # 出だしの「リ」は伸ばさない
    length_out = int(head + (length_in - head) * stretch)
    margin = int(periods.max()) + 4
    buf = np.zeros(length_out + 4 * margin)

    def grain(k, at, gain):
        per = max(int(periods[k]), 8)
        g = x[marks[k] - per : marks[k] + per] * np.hanning(2 * per)
        i = margin + int(round(at)) - per
        buf[i : i + 2 * per] += g * gain
        return per

    s, j = 0.0, 0
    last_per_out = float(periods[-1])
    while s < length_out - 0.5 * last_per_out:
        t_in = marks[0] + (s if s < head else head + (s - head) / stretch)
        k = int(np.argmin(np.abs(marks - t_in)))
        per = max(int(periods[k]), 8)
        per_out = SR / target(s / length_out, SR / per)
        gain = per_out / per  # 並べる間隔が変わっても、大きさが変わらないように
        if rough:
            gain *= 1 + 0.1 * rough * rng.standard_normal()  # ふるえの大きさのゆらぎ
            if j % 2:
                gain *= 1 - 0.16 * rough  # 1回おきに弱める（しわがれ）
        grain(k, s, gain)
        s += per_out * (1 + 0.018 * rough * rng.standard_normal())  # ふるえの間隔のゆらぎ
        last_per_out = per_out
        j += 1
    # 最後の1回は、もとの音の最後のふるえにそろえて、続き（「チ」）へなめらかにつなぐ
    end = max(s, 1.0)
    grain(len(marks) - 1, end, 1.0)

    first, last = max(int(periods[0]), 8), max(int(periods[-1]), 8)
    rise = np.hanning(2 * first)[:first]
    buf[margin - first : margin] += x[marks[0] - first : marks[0]] * (1 - rise)
    fall = np.hanning(2 * last)[last:]
    e = margin + int(round(end))
    buf[e : e + last] += x[marks[-1] : marks[-1] + last] * (1 - fall)
    return np.concatenate([x[: marks[0] - first], buf[margin - first : e + last], x[marks[-1] + last :]])


def shape_voice(conf, verbose=True):
    """声のもとから「リーチ」1回ぶんを切り出して、人物に合わせた高さ・長さ・太さにする"""
    global rng
    rng = np.random.default_rng(int(conf["center"]))  # 作り直すたびに同じ声になるように、乱数を声ごとに決め直す
    x, sr = read_wav(os.path.join(HERE, "raw", conf["file"]))
    assert sr == SR
    a, b = conf["take"]
    x = x[int(a * SR) : int(b * SR)].copy()
    x = fade(x, in_ms=3, out_ms=45)
    # 出だしをやわらかく立ち上げる（強く始まると「ブ」のような音が付いて聞こえる）
    i = int(max(0.0, conf["run"][0] - 0.012) * SR)
    x[:i] *= 0.0
    n = int(0.022 * SR)
    x[i : i + n] *= np.linspace(0, 1, n) ** 1.5
    if conf.get("tail"):  # 語尾の「イー」が長い読み方は、短く切る
        t, p = f0_track(x, *conf["hz"])
        later = np.where((t > conf["run"][1] + 0.08) & (p > 0))[0]
        if len(later):
            cut = int((t[later[0]] + conf["tail"]) * SR)
            x = fade(x[:cut], out_ms=30)
    if conf.get("hiss"):  # 「チ」の息の音が強い読み方は、弱める
        i = int((conf["run"][1] + 0.03) * SR)
        ramp = np.ones(len(x))
        ramp[i:] = conf["hiss"]
        ramp[i - 441 : i] = np.linspace(1, conf["hiss"], 441)
        x = x * ramp

    t, p = run_pitch(x, conf["run"], conf["hz"])
    marks = pitch_marks(x, t, p)
    middle = float(np.median(p))
    size = conf["size"]
    centre = conf["center"] / size  # あとで太さを変える時に高さも動くので、そのぶんを先に引いておく

    tune = conf.get("tune")

    def target(pos, hz_in):
        if tune:  # 抑揚を作り直す
            return centre * 2 ** (np.interp(pos, [u for u, _ in tune], [st for _, st in tune]) / 12)
        return centre * (hz_in / middle) ** conf["sway"]  # もとの抑揚を弱めて使う

    y = psola(x, marks, target, conf["stretch"] * size, conf["rough"])
    if size != 1.0:
        y = resample(y, 1 / size)  # のどの大きさを変える（1より大きい＝細く幼い声、小さい＝太い声）
    if conf["rough"]:  # 息まじりのかすれを少し足す
        breath = lowpass(highpass(rng.standard_normal(len(y)), 1200, 2), 5000, 2)
        y = y + breath * envelope(y, 12) * 0.22 * conf["rough"]
    y = y / np.abs(y).max()
    if verbose:
        tt, pp = f0_track(y, conf["center"] * 0.55, conf["center"] * 1.8)
        v = pp[pp > 0]
        print(
            f"  もとの高さ {middle:.0f}Hz（{p.min():.0f}〜{p.max():.0f}）→ 仕上がり {np.median(v):.0f}Hz（{v.min():.0f}〜{v.max():.0f}）"
            f"  ふるえ {len(marks)}回  声の出ている長さ {len(v) * 0.004:.2f}秒  全体 {len(y) / SR:.2f}秒"
        )
    return y


def polish(x, conf):
    """聞き取りやすく整える。もとが人の声に近いので、加工は控えめにする
    （声を重ねる・こだまや響きを足す・高い成分を作って足す、は言葉が聞き取りにくくなったのでやめた）"""
    x = highpass(x, 90, 2)
    p_hz, p_db = conf["presence"]
    b_hz, b_db = conf["body"]
    x = eq(x, lambda f: bell(f, p_hz, p_db, 0.9) * bell(f, b_hz, b_db, 0.8))
    x = compress(x, thresh=0.25, ratio=2.0)
    x = saturate(x / np.abs(x).max(), conf["drive"])  # 張りを少し足す
    # 響きは付けない（効果音の余韻が後ろで鳴るので、声はそのままの方が言葉がはっきり聞こえる）
    return fade(x, in_ms=2, out_ms=20) / np.abs(x).max()


# ── 重ねて仕上げる ─────────────────────────────────────────────────────


def mix(sfx, voice):
    n = len(sfx)
    v = np.zeros(n)
    place(v, voice, VOICE_AT, 1.0)
    bed = sfx / np.abs(sfx).max() * 0.8
    # 声が鳴っている間は、効果音を下げて、言葉を前に出す
    duck = envelope(v, 40)
    duck = np.minimum(duck / (duck.max() + 1e-9) * 2.5, 1.0)
    # 声の出だし（小さい「リ」）が太鼓に埋もれないように、声が入る少し前から下げ始める
    ahead = duck.copy()
    for ms in range(10, 90, 10):
        k = int(SR * ms / 1000)
        ahead[:-k] = np.maximum(ahead[:-k], duck[k:])
    win = int(SR * 0.03)
    ahead = np.convolve(ahead, np.ones(win) / win, mode="same")
    bed = bed * (1 - 0.68 * ahead)
    out = bed + v * 0.95
    # 低い所の重さを少し足し、言葉の聞き取りに効く高さも持ち上げる
    out = eq(highpass(out, 50, 2), lambda f: bell(f, 2800, 2.5, 1.0) * bell(f, 170, 2.0, 0.9))
    out = saturate(out / np.abs(out).max() * 1.25, 1.9)  # 全体をまとめて、音量をかせぐ
    out = fade(out, in_ms=2, out_ms=400)
    report(bed, v * 0.95)
    # mp3 にすると山が少し高くなるので、余裕を残す（音が割れないように）
    return out / np.abs(out).max() * 0.78


def band_rms(x, lo, hi, start=0.0, end=None):
    seg = x[int(start * SR) : int((end if end else len(x) / SR) * SR)]
    spec = np.fft.rfft(seg)
    f = np.fft.rfftfreq(len(seg), 1 / SR)
    spec[(f < lo) | (f > hi)] = 0
    return np.sqrt((np.fft.irfft(spec, len(seg)) ** 2).mean())


def report(bed, v):
    """声が効果音に埋もれていないかの目安（言葉の聞き取りに効く 500〜4000Hz で比べる）"""
    a = band_rms(v, 500, 4000, VOICE_AT, VOICE_AT + 0.55)
    b = band_rms(bed, 500, 4000, VOICE_AT, VOICE_AT + 0.55)
    print(f"  声と効果音の差（500〜4000Hz、声の区間）: {20 * np.log10(a / b):+.1f} dB")


def tone_report(name, x):
    """音の重さの目安：低い所（60〜300Hz）、中ほど（300〜1500Hz）、高い所の割合と、音の重心"""
    spec = np.abs(np.fft.rfft(x)) ** 2
    f = np.fft.rfftfreq(len(x), 1 / SR)
    total = spec.sum()
    share = lambda lo, hi: 100 * spec[(f >= lo) & (f < hi)].sum() / total
    centre = (spec * f).sum() / total
    phone = band_rms(x, 300, 6000)
    print(
        f"  {name}: 60〜300Hz {share(60, 300):.0f}%  300〜1500Hz {share(300, 1500):.0f}%  1500Hz〜 {share(1500, 22050):.0f}%"
        f"  重心 {centre:.0f}Hz  スマホで聞こえる高さの大きさ {20 * np.log10(phone + 1e-9):.1f}dB"
    )


def find_ffmpeg():
    if len(sys.argv) > 1:
        return sys.argv[1]
    if os.environ.get("FFMPEG"):
        return os.environ["FFMPEG"]
    for p in glob.glob("C:/dev/*/node_modules/ffmpeg-static/ffmpeg.exe"):
        return p
    return "ffmpeg"


def main():
    os.makedirs(OUT, exist_ok=True)
    work = os.path.join(HERE, "work")
    os.makedirs(work, exist_ok=True)
    ffmpeg = find_ffmpeg()
    sfx = make_sfx()
    write_wav(os.path.join(work, "sfx.wav"), sfx / np.abs(sfx).max() * 0.9)
    tone_report("効果音", sfx / np.abs(sfx).max() * 0.9)
    for key, conf in VOICES.items():
        print(f"[{key}] {conf['file']}")
        shaped = shape_voice(conf)
        write_wav(os.path.join(work, f"shaped-{key}.wav"), shaped * 0.9)
        voice = polish(shaped, conf)
        write_wav(os.path.join(work, f"voice-{key}.wav"), voice * 0.9)
        out = mix(sfx, voice)
        wav = os.path.join(work, f"riichi-{key}.wav")
        write_wav(wav, out)
        mp3 = os.path.join(OUT, f"riichi-{key}.mp3")
        subprocess.run(
            [ffmpeg, "-y", "-loglevel", "error", "-i", wav, "-ac", "1", "-ar", str(SR), "-codec:a", "libmp3lame", "-b:a", "128k", mp3],
            check=True,
        )
        rms = np.sqrt((out**2).mean())
        print(f"  riichi-{key}.mp3  {os.path.getsize(mp3)} bytes  {len(out) / SR:.2f}s  peak {np.abs(out).max():.2f}  rms {rms:.3f}")
        tone_report("仕上がり", out)


if __name__ == "__main__":
    main()
