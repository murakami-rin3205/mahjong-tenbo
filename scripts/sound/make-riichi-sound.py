# リーチの時に鳴らす「効果音＋声」を作る。
#
#   1. scripts\sound\tts.ps1 で、声のもと（raw\*.wav）を作る
#   2. python scripts/sound/make-riichi-sound.py [ffmpeg.exe の場所]
#      → public/sounds/riichi-m.mp3（男性の声）、riichi-f.mp3（女性の声）
#
# 効果音は、このファイルの中で波形を計算して作っている（素材の借りものは無い）。
# 声を差し替えたい時は、下の VOICES のファイル名を変えて作り直す。
# 必要なもの: python（numpy）と ffmpeg（mp3 にするため）。
import glob
import os
import subprocess
import sys
import wave

import numpy as np

SR = 44100
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "..", "public", "sounds")
rng = np.random.default_rng(20261228)

# 声のもと（tts.ps1 が作ったもの）と、高さの上げ幅（半音）
VOICES = {
    "m": {"file": "ichiro-long.wav", "up": 1.0},
    "f": {"file": "ayumi-shout.wav", "up": 0.5},
}

T0 = 0.30  # いちばん大きい音（ジャーン）が鳴る時刻
VOICE_AT = T0 + 0.11  # 声が入る時刻（ジャーン！の直後）
LENGTH = 2.5  # 全体の長さ（秒）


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


def reverb(x, seconds=1.0, mix=0.2, tail=1.2):
    """広い場所で鳴っているような響き"""
    n = int(SR * tail)
    t = np.arange(n) / SR
    ir = rng.standard_normal(n) * np.exp(-6.9 * t / seconds)
    ir[: int(SR * 0.012)] = 0  # 最初の響きは少し遅らせる
    ir = lowpass(highpass(ir, 250, 2), 6500, 2)
    ir /= np.sqrt((ir**2).sum())
    wet = np.fft.irfft(np.fft.rfft(x, len(x) + n) * np.fft.rfft(ir, len(x) + n), len(x) + n)
    out = np.zeros(len(x) + n)
    out[: len(x)] += x
    out += wet * mix
    return out


# ── 効果音 ─────────────────────────────────────────────────────────────


def saw_note(freq, seconds, voices=5, spread=0.006, top=11000):
    """厚みのあるシンセの音（少しずつ高さをずらした のこぎり波 を重ねる）"""
    t = t_axis(seconds)
    out = np.zeros(len(t))
    for v in range(voices):
        f = freq * (1 + spread * (v - (voices - 1) / 2) / max(1, (voices - 1) / 2))
        phase = rng.uniform(0, 2 * np.pi)
        harmonics = min(48, int(top / f))
        for h in range(1, harmonics + 1):
            out += np.sin(2 * np.pi * f * h * t + phase * h) / h
    return out / voices


def brass_hit(freqs, seconds, decay):
    """金管風の和音を1回鳴らす（鳴り始めが明るく、だんだん丸くなる）"""
    t = t_axis(seconds)
    raw = sum(saw_note(f, seconds) for f in freqs) / len(freqs)
    bright = raw
    dark = lowpass(raw, 1400, 2)
    k = np.exp(-t / (decay * 0.45))  # 明るさの減り方
    tone = bright * k + dark * (1 - k)
    amp = np.minimum(t / 0.006, 1.0) * np.exp(-t / decay)
    return fade(tone * amp, out_ms=30)


def riser(seconds):
    """せり上がる音（シュワーッ）"""
    t = t_axis(seconds)
    x = t / seconds
    noise = highpass(rng.standard_normal(len(t)), 1800, 2)
    sweep_f = 280 * (12 ** x)  # 280Hz → 3.4kHz
    sweep = np.sin(2 * np.pi * np.cumsum(sweep_f) / SR)
    return noise * x**3 * 0.55 + sweep * x**2 * 0.35


def boom(seconds=0.7):
    """ドン（衝撃）。スマホの小さいスピーカーでも聞こえるように、低すぎる音に頼らない"""
    t = t_axis(seconds)
    f = 95 + 260 * np.exp(-t / 0.03)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.13)
    knock = np.sin(2 * np.pi * np.cumsum(240 + 500 * np.exp(-t / 0.012)) / SR) * np.exp(-t / 0.05) * 0.7
    snap = lowpass(highpass(rng.standard_normal(len(t)), 900, 2), 5000, 2) * np.exp(-t / 0.035) * 0.9
    return fade(body + knock + snap, out_ms=60)


def crash(seconds=1.6):
    """シャーン（シンバル風）"""
    t = t_axis(seconds)
    noise = highpass(rng.standard_normal(len(t)), 3800, 3)
    amp = np.exp(-t / 0.16) + 0.42 * np.exp(-t / 0.6)
    return fade(noise * amp, out_ms=200)


def shing(seconds=1.6):
    """キーン（金属のきらめき）"""
    t = t_axis(seconds)
    out = np.zeros(len(t))
    partials = [2093.0, 2794.0, 3136.0, 4186.0, 5274.0, 6272.0, 7902.0, 9397.0]
    for i, f in enumerate(partials):
        f *= 1 + rng.uniform(-0.004, 0.004)
        out += np.sin(2 * np.pi * f * t + rng.uniform(0, 6.28)) * np.exp(-t / (0.75 - 0.07 * i)) / (1 + 0.45 * i)
    glide = 1700 + 1900 * np.minimum(t / 0.07, 1.0)
    out += np.sin(2 * np.pi * np.cumsum(glide) / SR) * np.exp(-t / 0.35) * 0.6
    return fade(out * np.minimum(t / 0.002, 1.0), out_ms=300)


def sparkle(notes, step=0.055, ring=0.32):
    """キラキラキラ（高い音が駆け上がる）"""
    out = np.zeros(int((step * len(notes) + ring * 4) * SR))
    for i, f in enumerate(notes):
        t = t_axis(ring * 4)
        tone = (np.sin(2 * np.pi * f * t) + 0.35 * np.sin(2 * np.pi * 2 * f * t) + 0.12 * np.sin(2 * np.pi * 3.01 * f * t)) * np.exp(-t / ring)
        tone *= np.minimum(t / 0.002, 1.0)
        place(out, tone, i * step, 0.8 + 0.2 * i / len(notes))
    return out


def note(name):
    """音名（例 E4, G#5）を周波数にする"""
    names = {"C": -9, "C#": -8, "D": -7, "D#": -6, "E": -5, "F": -4, "F#": -3, "G": -2, "G#": -1, "A": 0, "A#": 1, "B": 2}
    key, octave = name[:-1], int(name[-1])
    return 440.0 * 2 ** ((names[key] + (octave - 4) * 12) / 12)


def make_sfx():
    """パ・パ・パーン！ の3連打に、せり上がり・衝撃・きらめきを重ねる"""
    out = np.zeros(int(LENGTH * SR))
    place(out, fade(riser(T0), out_ms=8), 0.0, 0.5)

    b_major = [note(n) for n in ("B3", "D#4", "F#4", "B4", "D#5")]
    e_major = [note(n) for n in ("E3", "B3", "E4", "G#4", "B4", "E5", "G#5")]
    place(out, brass_hit(b_major, 0.13, 0.08), T0 - 0.24, 0.85)
    place(out, brass_hit(b_major, 0.13, 0.08), T0 - 0.12, 0.95)
    # 本命の和音：鳴り始めは強く、声が入る頃には後ろへ下がって、長い余韻だけ残す
    place(out, brass_hit(e_major, 2.0, 0.16), T0, 1.0)
    place(out, brass_hit(e_major, 2.0, 0.75), T0, 0.34)

    place(out, boom(), T0, 0.8)
    place(out, crash(), T0, 0.3)
    place(out, shing(), T0, 0.15)
    place(out, sparkle([note(n) for n in ("E6", "G#6", "B6", "E7", "G#7", "B7", "E8")]), T0 + 0.07, 0.1)
    # 余韻にもう一度、小さくきらめきを入れる
    place(out, sparkle([note(n) for n in ("B6", "E7", "G#7", "B7")], step=0.07), T0 + 0.8, 0.05)
    return highpass(out, 110, 2)


# ── 声 ─────────────────────────────────────────────────────────────────


def make_voice(path, up):
    x, sr = read_wav(path)
    # 前後の無音を切る（出だしの「リ」は小さい音なので、切りすぎない）
    env = np.abs(x)
    idx = np.where(env > 0.005 * env.max())[0]
    x = x[max(0, idx[0] - int(sr * 0.03)) : idx[-1] + int(sr * 0.06)]
    x = resample(x, SR / sr)  # 44.1kHz にそろえる
    x = resample(x, 2 ** (-up / 12))  # 少し高く・速くして、勢いを出す
    x /= np.abs(x).max()

    # 低いこもりを切り、言葉の聞き取りやすい高さを持ち上げる
    x = highpass(x, 110, 2)
    x = eq(x, lambda f: bell(f, 3000, 5.0, 0.9) * bell(f, 250, -2.5, 0.8))
    x = compress(x, thresh=0.18, ratio=5.0)
    x = saturate(x / np.abs(x).max(), 2.2)  # 張り上げた声のような ひずみ を少し足す
    # もとの音声は 8kHz までしか無いので、高い成分を作って足す（こもりを取る）
    air = highpass(np.tanh(6 * highpass(x, 2500, 2)), 6500, 3)
    x = x + 0.22 * air

    # 少しずらした声を重ねて、大勢で叫んでいるような厚みを出す
    n = len(x)
    out = np.zeros(n + int(SR * 0.08))
    place(out, x, 0.0, 1.0)
    place(out, resample(x, 1.017), 0.013, 0.42)
    place(out, resample(x, 0.985), 0.024, 0.38)
    out /= np.abs(out).max()

    # こだまを1回だけ小さく入れて、響きを足す（かけすぎると言葉が聞き取りにくくなる）
    echoed = np.zeros(len(out) + int(SR * 0.5))
    place(echoed, out, 0.0, 1.0)
    place(echoed, lowpass(out, 2600, 2), 0.26, 0.11)
    wet = reverb(echoed, seconds=0.9, mix=0.07)
    return wet / np.abs(wet).max()


# ── 重ねて仕上げる ─────────────────────────────────────────────────────


def mix(sfx, voice):
    n = len(sfx)
    v = np.zeros(n)
    place(v, voice, VOICE_AT, 1.0)
    bed = sfx / np.abs(sfx).max() * 0.8
    # 声が鳴っている間は、効果音を下げて、言葉を前に出す
    duck = envelope(v, 40)
    duck = duck / (duck.max() + 1e-9)
    bed = bed * (1 - 0.6 * np.minimum(duck * 2.0, 1.0))
    out = bed + v * 0.95
    # スマホのスピーカーで聞こえる高さを中心にまとめる
    out = eq(highpass(out, 100, 2), lambda f: bell(f, 2800, 2.5, 1.0))
    out = saturate(out / np.abs(out).max() * 1.2, 1.8)  # 全体をまとめて、音量をかせぐ
    out = fade(out, in_ms=2, out_ms=350)
    report(bed, v * 0.95)
    # mp3 にすると山が少し高くなるので、余裕を残す（音が割れないように）
    return out / np.abs(out).max() * 0.78


def band_rms(x, lo, hi, start, end):
    seg = x[int(start * SR) : int(end * SR)]
    spec = np.fft.rfft(seg)
    f = np.fft.rfftfreq(len(seg), 1 / SR)
    spec[(f < lo) | (f > hi)] = 0
    return np.sqrt((np.fft.irfft(spec, len(seg)) ** 2).mean())


def report(bed, v):
    """声が効果音に埋もれていないかの目安（言葉の聞き取りに効く 500〜4000Hz で比べる）"""
    a = band_rms(v, 500, 4000, VOICE_AT, VOICE_AT + 0.55)
    b = band_rms(bed, 500, 4000, VOICE_AT, VOICE_AT + 0.55)
    print(f"  声と効果音の差（500〜4000Hz、声の区間）: {20 * np.log10(a / b):+.1f} dB")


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
    for key, conf in VOICES.items():
        voice = make_voice(os.path.join(HERE, "raw", conf["file"]), conf["up"])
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
        print(f"riichi-{key}.mp3  {os.path.getsize(mp3)} bytes  {len(out) / SR:.2f}s  peak {np.abs(out).max():.2f}  rms {rms:.3f}")


if __name__ == "__main__":
    main()
