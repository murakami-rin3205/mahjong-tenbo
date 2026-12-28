# 持ち込みの音声（効果音と声が入った完成品の wav）を、アプリで鳴らす mp3 にする。
#
#   python scripts/sound/use-custom-sound.py [ffmpeg.exe の場所]
#      scripts/sound/custom/ の wav → public/sounds/riichi-*.mp3
#
# 長さと左右の広がりはそのまま。音量だけ、下の GAIN_DB のぶん大きくしてから mp3 に直す
# （スマホのスピーカーで小さく聞こえたため。いちばん大きい瞬間は、音が割れないようになだらかに抑える）。
# 別の音声に差し替える時は、custom フォルダの wav を同じ名前で置き換えて、もう一度実行する。
# 必要なもの: python と ffmpeg。
import glob
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "custom")
OUT = os.path.join(HERE, "..", "..", "public", "sounds")

# 音量を上げる量（dB）。0 にすると、元の音量のまま。
# 5dB で、差し替える前に使っていた音とだいたい同じ大きさになる
GAIN_DB = 5.0
# 上げた後の、音の山の上限（1.0 が目いっぱい）。mp3 にすると山が少し高くなるので、余裕を残す
CEILING = 0.84

# 元の wav → アプリの中の声の種類（m＝男性20代／f＝女性20代／girl＝元気な女性／senior＝渋い男性60代）
FILES = {
    "young_male_mix.wav": "m",
    "young_female_mix.wav": "f",
    "energetic_female_mix.wav": "girl",
    "senior_male_mix.wav": "senior",
}


def find_ffmpeg():
    if len(sys.argv) > 1:
        return sys.argv[1]
    if os.environ.get("FFMPEG"):
        return os.environ["FFMPEG"]
    for p in glob.glob("C:/dev/*/node_modules/ffmpeg-static/ffmpeg.exe"):
        return p
    return "ffmpeg"


def main():
    ffmpeg = find_ffmpeg()
    os.makedirs(OUT, exist_ok=True)
    for name, key in FILES.items():
        src = os.path.join(SRC, name)
        if not os.path.exists(src):
            sys.exit(f"{name} が {SRC} にありません。")
        mp3 = os.path.join(OUT, f"riichi-{key}.mp3")
        # 音量を上げて、山を上限でなだらかに抑える（上げない時は何もしない）
        louder = ["-af", f"volume={GAIN_DB}dB,alimiter=limit={CEILING}:attack=3:release=60:level=0:latency=1"] if GAIN_DB else []
        # 左右2つの音のまま、音の良さを保てる大きさ（160kbps）で mp3 にする
        subprocess.run(
            [ffmpeg, "-y", "-loglevel", "error", "-i", src, *louder, "-codec:a", "libmp3lame", "-b:a", "160k", mp3],
            check=True,
        )
        print(f"{name} → riichi-{key}.mp3  {os.path.getsize(mp3)} bytes")


if __name__ == "__main__":
    main()
