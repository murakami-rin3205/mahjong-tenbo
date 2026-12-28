# 持ち込みの音声（効果音と声が入った完成品の wav）を、アプリで鳴らす mp3 にする。
#
#   python scripts/sound/use-custom-sound.py [ffmpeg.exe の場所]
#      scripts/sound/custom/ の wav → public/sounds/riichi-*.mp3
#
# 音の中身（音量・長さ・左右の広がり）は変えずに、mp3 に直すだけ。
# 別の音声に差し替える時は、custom フォルダの wav を同じ名前で置き換えて、もう一度実行する。
# 必要なもの: python と ffmpeg。
import glob
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "custom")
OUT = os.path.join(HERE, "..", "..", "public", "sounds")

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
        # 左右2つの音のまま、音の良さを保てる大きさ（160kbps）で mp3 にする
        subprocess.run(
            [ffmpeg, "-y", "-loglevel", "error", "-i", src, "-codec:a", "libmp3lame", "-b:a", "160k", mp3],
            check=True,
        )
        print(f"{name} → riichi-{key}.mp3  {os.path.getsize(mp3)} bytes")


if __name__ == "__main__":
    main()
