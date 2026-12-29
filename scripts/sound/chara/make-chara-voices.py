# キャラクターふうの「リーチ」の声（声だけ・効果音なし）を仕上げる。
#
#   python scripts/sound/chara/make-chara-voices.py            … 候補をぜんぶ作る（out フォルダ）
#   python scripts/sound/chara/make-chara-voices.py --install  … 作ったうえで、アプリに入れる4つを public/sounds に写す
#      → scripts/sound/chara/out/chara-quiet.wav / .mp3 （物静かな女の子）
#                                 chara-cool.wav  / .mp3 （冷めた青年）
#                                 chara-old.wav   / .mp3 （凄みのある老人）
#                                 chara-cat.wav   / .mp3 （猫っぽい元気な女の子）
#      --install を付けた時だけ、public/sounds/riichi-quiet / cool / old / cat.mp3 に写す（下の APP で候補を選ぶ）。
#      今ある効果音入りの4つ（riichi-m / f / girl / senior.mp3）には触らない。
#
# 声のもと（raw フォルダ）は、音声を作るサービスの手持ちの声に、話し方の指示を付けて読ませたもの。
# ゲームや動画の音声は一切使っていない（録音も取り込みもしていない）。年齢・声の高さ・話し方を
# 似た雰囲気に寄せた、別人の声。
# ここでは、前後の無音を切る → 声の高さ・声の太さ・速さを整える → スマホのスピーカーで聞こえるように
# 音色と大きさを整える、を行う。
# 必要なもの: python（numpy）と ffmpeg（高さの加工と mp3 にするため）。
import glob
import os
import subprocess
import sys
import wave

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import analyze  # noqa: E402  同じフォルダの analyze.py（声の高さの測り方を共通にする）

SR = 48000
RAW = os.path.join(HERE, "raw")
WORK = os.path.join(HERE, "work")
OUT = os.path.join(HERE, "out")

# 人物ごとの仕上げ方
#   file    声のもと（raw フォルダ）
#   cut     使う区間（秒）。None なら声の出ている所を自動で切り出す
#   pitch   声の高さの倍率（声の太さは変えない）。1 より小さい＝低く
#   size    声の太さ（のどの大きさ）の倍率。1 より小さい＝太く大人びる、大きい＝細く幼くなる
#   tempo   速さの倍率。1 より小さい＝ゆっくり
#   rough   しわがれ（0〜1）
#   low     250Hz より下を下げる量（dB）。スマホのスピーカーでは出ない高さなので、ここを下げて、そのぶん全体を大きくする
#   bright  言葉の聞き取りに効く高さ（hz のあたり）を持ち上げる量（dB）
#   drive   張り（ひずみで倍音を足す量）。低い声・小さい声ほど、スマホで聞こえるように多めにする
#   loud    仕上がりの大きさ（dB）。スマホで聞こえる高さ（300〜6000Hz）の、いちばん大きい0.5秒で測る。
#           いまアプリで鳴っている効果音入りの4つは、同じ測り方で -12dB 前後
VOICES = {
    "quiet": {"label": "物静かな女の子", "file": "q-quiet-01.wav", "cut": None, "pitch": 1.08, "size": 1.03, "tempo": 0.92, "rough": 0.0,
              "low": -12.0, "bright": (3000, 7.0), "drive": 2.2, "loud": -16.0},
    "cool": {"label": "冷めた青年", "file": "q-cool-01.wav", "cut": None, "pitch": 0.68, "size": 0.97, "tempo": 0.95, "rough": 0.0,
             "low": -6.0, "bright": (2800, 4.0), "drive": 2.0, "loud": -13.0},
    "cool2": {"label": "冷めた青年（別の読み方・ゆっくり）", "file": "q-cool-03.wav", "cut": None, "pitch": 0.76, "size": 0.97, "tempo": 1.0, "rough": 0.0,
              "low": -6.0, "bright": (2800, 4.0), "drive": 2.0, "loud": -13.0},
    "old": {"label": "凄みのある老人", "file": "q-old-01.wav", "cut": None, "pitch": 0.56, "size": 0.92, "tempo": 0.88, "rough": 0.5,
            "low": -6.0, "bright": (2500, 4.0), "drive": 2.2, "loud": -13.0},
    "old2": {"label": "凄みのある老人（別の読み方・短め）", "file": "q-old-02.wav", "cut": None, "pitch": 0.60, "size": 0.92, "tempo": 0.85, "rough": 0.5,
             "low": -6.0, "bright": (2500, 4.0), "drive": 2.2, "loud": -13.0},
    "cat": {"label": "猫っぽい元気な女の子", "file": "q-cat-01.wav", "cut": (0.0, 0.86), "pitch": 1.12, "size": 1.10, "tempo": 1.0, "rough": 0.0,
            "low": -2.0, "bright": (3400, 2.0), "drive": 1.3, "loud": -12.5},
    "cat2": {"label": "猫っぽい元気な女の子（別の読み方・高め）", "file": "q-cat-02.wav", "cut": None, "pitch": 1.55, "size": 1.12, "tempo": 1.0, "rough": 0.0,
             "low": -2.0, "bright": (3400, 2.0), "drive": 1.3, "loud": -12.5},
}

# アプリに入れる声（アプリでの名前 → 上の候補）。候補を替える時は、ここを変えて --install を付けて実行する
APP = {"quiet": "quiet", "cool": "cool", "old": "old", "cat": "cat"}
APP_SOUNDS = os.path.join(HERE, "..", "..", "..", "public", "sounds")


def find_ffmpeg():
    if os.environ.get("FFMPEG"):
        return os.environ["FFMPEG"]
    for p in glob.glob("C:/dev/*/node_modules/ffmpeg-static/ffmpeg.exe"):
        return p
    return "ffmpeg"


def read_wav(path):
    with wave.open(path, "rb") as w:
        sr, ch, width, n = w.getframerate(), w.getnchannels(), w.getsampwidth(), w.getnframes()
        raw = w.readframes(n)
    assert width == 2, f"16bit の wav だけ読める: {path}"
    x = np.frombuffer(raw, dtype="<i2").astype(np.float64) / 32768.0
    if ch > 1:
        x = x.reshape(-1, ch).mean(axis=1)
    return sr, x


def write_wav(path, x, sr=SR):
    data = (np.clip(x, -1, 1) * 32767).astype("<i2")
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(data.tobytes())


def envelope(x, ms=10):
    win = max(1, int(SR * ms / 1000))
    return np.sqrt(np.convolve(x * x, np.ones(win) / win, mode="same"))


def speech_span(x, floor=0.05):
    """声の出ている区間（秒）。前後の無音を落とす"""
    env = envelope(x, 12)
    on = np.where(env > env.max() * floor)[0]
    return on[0] / SR, on[-1] / SR


def fade(x, in_ms=0, out_ms=0):
    y = x.copy()
    a, b = int(SR * in_ms / 1000), int(SR * out_ms / 1000)
    if a:
        y[:a] *= np.linspace(0, 1, a)
    if b:
        y[-b:] *= np.linspace(1, 0, b)
    return y


def spectrum_filter(x, curve):
    spec = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    return np.fft.irfft(spec * curve(f), len(x))


def highpass(x, hz, steep=2):
    return spectrum_filter(x, lambda f: 1 / np.sqrt(1 + (hz / np.maximum(f, 1e-6)) ** (2 * steep)))


def lowpass(x, hz, steep=2):
    return spectrum_filter(x, lambda f: 1 / np.sqrt(1 + (f / hz) ** (2 * steep)))


def bell(f, hz, gain_db, width=1.0):
    """hz のあたりだけを持ち上げる（下げる）山の形"""
    return 10 ** (gain_db / 20 * np.exp(-0.5 * (np.log2(np.maximum(f, 1e-6) / hz) / width) ** 2))


def low_shelf(f, hz, gain_db):
    """hz より下を、なだらかに gain_db だけ上げ下げする"""
    return 10 ** (gain_db / 20 / (1 + (np.maximum(f, 1e-6) / hz) ** 4))


def saturate(x, drive):
    return np.tanh(drive * x) / np.tanh(drive)


def compress(x, thresh=0.25, ratio=3.0, ms=8):
    """大きい所を抑えて、小さい所との差を縮める"""
    env = envelope(x, ms) + 1e-9
    return x * np.maximum(env / thresh, 1.0) ** (1 / ratio - 1)


def phone_loudness(x, seconds=0.5):
    """スマホのスピーカーで聞こえる高さ（300〜6000Hz）の、いちばん大きい区間の大きさ（dB）"""
    spec = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    spec[(f < 300) | (f > 6000)] = 0
    y = np.fft.irfft(spec, len(x))
    n = int(SR * seconds)
    if len(y) <= n:
        rms = np.sqrt((y**2).mean())
    else:
        c = np.concatenate([[0.0], np.cumsum(y**2)])
        rms = np.sqrt(((c[n:] - c[:-n]) / n).max())
    return 20 * np.log10(max(rms, 1e-9))


def median_pitch(x):
    """声の高さの中央値（Hz）。測り方は analyze.py と同じ"""
    return analyze.median_pitch(x, SR)


def roughen(x, amount, rng):
    """しわがれ：声帯のふるえを1回おきに弱めるような揺れと、息まじりのかすれを足す"""
    hz = median_pitch(x)
    if hz <= 0:
        return x
    t = np.arange(len(x)) / SR
    wobble = 1 + 0.02 * np.cumsum(rng.standard_normal(len(x))) / np.sqrt(SR)  # ふるえの間隔のゆらぎ
    sub = np.sin(2 * np.pi * (hz / 2) * t * wobble)  # もとの高さの半分の揺れ
    y = x * (1 - 0.3 * amount * (0.5 + 0.5 * sub))
    breath = lowpass(highpass(rng.standard_normal(len(x)), 1200), 5200)
    y = y + breath * envelope(x, 12) * 0.25 * amount
    return y


def shape(ffmpeg, key, conf):
    sr, x = read_wav(os.path.join(RAW, conf["file"]))
    assert sr == SR, f"{conf['file']} は {sr}Hz（{SR}Hz のはず）"
    a, b = conf["cut"] if conf["cut"] else speech_span(x)
    a, b = max(0.0, a - 0.03), min(len(x) / SR, b + 0.08)
    x = fade(x[int(a * SR) : int(b * SR)], in_ms=4, out_ms=40)
    src = os.path.join(WORK, f"{key}-cut.wav")
    write_wav(src, x / max(np.abs(x).max(), 1e-9) * 0.9)

    pitch, size, tempo = conf["pitch"], conf["size"], conf["tempo"]
    chain = []
    if abs(pitch / size - 1) > 1e-3 or abs(tempo - 1) > 1e-3 or abs(size - 1) > 1e-3:
        # 声の太さを保ったまま高さを変える。太さを size 倍にするぶん、先に高さを 1/size しておく
        chain.append(f"rubberband=pitch={pitch / size:.5f}:tempo={tempo / size:.5f}:formant=preserved:pitchq=quality")
    if abs(size - 1) > 1e-3:
        # 再生の速さを size 倍にする＝高さも太さも size 倍（速さは上の tempo で先に戻してある）
        chain.append(f"asetrate={int(round(SR * size))}")
        chain.append(f"aresample={SR}")
    dst = os.path.join(WORK, f"{key}-shaped.wav")
    if chain:
        subprocess.run([ffmpeg, "-y", "-loglevel", "error", "-i", src, "-af", ",".join(chain), "-ar", str(SR), "-ac", "1", "-c:a", "pcm_s16le", dst], check=True)
        _, y = read_wav(dst)
    else:
        y = x.copy()

    rng = np.random.default_rng(len(key) * 1000 + int(conf["pitch"] * 100))
    if conf["rough"]:
        y = roughen(y, conf["rough"], rng)
    y = highpass(y, 90)
    s, e = speech_span(y, 0.03)
    y = fade(y[max(0, int((s - 0.02) * SR)) : int((e + 0.06) * SR)], in_ms=4, out_ms=45)
    # 音色：スマホで出ない低い所を下げ、言葉の聞き取りに効く高さを持ち上げ、張りを足す
    b_hz, b_db = conf["bright"]
    y = spectrum_filter(y, lambda f: low_shelf(f, 250, conf["low"]) * bell(f, b_hz, b_db, 0.9))
    if conf.get("squash", True):  # 大きい所と小さい所の差を縮める（False にすると、もとの強弱のまま）
        y = compress(y / max(np.abs(y).max(), 1e-9))
    y = saturate(y / max(np.abs(y).max(), 1e-9), conf["drive"])
    y = fade(y, in_ms=4, out_ms=45)
    # 大きさ：スマホで聞こえる高さの大きさを loud にそろえる。山は 0.89 までに丸める（丸めると少し下がるので、数回くり返す）
    z = y
    for _ in range(4):
        y = y * 10 ** ((conf["loud"] - phone_loudness(z)) / 20)
        z = 0.89 * np.tanh(y / 0.89)
    conf["_pushed"] = float(np.abs(y).max())  # 丸める前の山（1 を大きく超えるほど、音がひずむ）
    return z


def main():
    os.makedirs(WORK, exist_ok=True)
    os.makedirs(OUT, exist_ok=True)
    ffmpeg = find_ffmpeg()
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    install = "--install" in sys.argv[1:]
    db = lambda a: 20 * np.log10(max(a, 1e-9))
    for key, conf in VOICES.items():
        if args and key not in args:
            continue
        y = shape(ffmpeg, key, conf)
        wav = os.path.join(OUT, f"chara-{key}.wav")
        write_wav(wav, y)
        mp3 = os.path.join(OUT, f"chara-{key}.mp3")
        subprocess.run([ffmpeg, "-y", "-loglevel", "error", "-i", wav, "-ac", "1", "-ar", "44100", "-codec:a", "libmp3lame", "-b:a", "128k", mp3], check=True)
        print(
            f"[{key}] {conf['label']}  {conf['file']} → 長さ {len(y) / SR:.2f}秒  高さ {median_pitch(y):.0f}Hz"
            f"  スマホで聞こえる大きさ {phone_loudness(y):.1f}dB  全体の平均 {db(np.sqrt((y**2).mean())):.1f}dB  山 {db(np.abs(y).max()):.1f}dB"
            f"  丸める前の山 {conf['_pushed']:.2f}"
        )
    if install:  # アプリの音として写す（今ある効果音入りの4つには触らない）
        import shutil

        for name, key in APP.items():
            dst = os.path.normpath(os.path.join(APP_SOUNDS, f"riichi-{name}.mp3"))
            shutil.copyfile(os.path.join(OUT, f"chara-{key}.mp3"), dst)
            print(f"アプリへ: chara-{key}.mp3 → {dst}  {os.path.getsize(dst)} bytes")


if __name__ == "__main__":
    main()
