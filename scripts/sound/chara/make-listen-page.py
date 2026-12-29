# 仕上げた声（out/chara-*.mp3）を、ボタンで聞き比べられる1枚の HTML にする。
#
#   python scripts/sound/chara/make-listen-page.py <出力する .html の場所>
#
# 音は HTML の中に埋め込むので、出来た HTML 1つだけで聞ける（ほかのファイルは要らない）。
import base64
import html
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "out")

# 並べる順と、画面に出す説明
CARDS = [
    {
        "title": "物静かな女の子",
        "aim": "感情を出さない、眠そうな小声。語尾を静かに下げる。",
        "line": "「リーチ。」",
        "takes": [("quiet", "候補A", "淡々とつぶやく")],
    },
    {
        "title": "冷めた青年",
        "aim": "低く乾いた声で、静かに短く言い切る。",
        "line": "「リーチ。」",
        "takes": [("cool", "候補A", "短く言い切る"), ("cool2", "候補B", "ゆっくり・さらに低め")],
    },
    {
        "title": "凄みのある老人",
        "aim": "低くしわがれた声で、唸るように言う。",
        "line": "「リーチ……！」",
        "takes": [("old", "候補A", "長めに唸る"), ("old2", "候補B", "短めに言い切る")],
    },
    {
        "title": "猫っぽい元気な女の子",
        "aim": "高く明るい声で、語尾を跳ねさせる。",
        "line": "「リーチにゃ！」",
        "takes": [("cat", "候補A", "明るく元気に"), ("cat2", "候補B", "高めの声で一息に")],
    },
]

PAGE = """<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>リーチの声 試聴</title>
<style>
  :root { --ink:#1c2321; --sub:#5b6663; --line:#dfe5e2; --bg:#f4f6f5; --card:#ffffff; --accent:#1f7a4d; --accent-ink:#ffffff; --on:#e8f3ec; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--ink); font-family:"Noto Sans JP","Yu Gothic UI","Meiryo",system-ui,sans-serif; line-height:1.7; }
  main { max-width:760px; margin:0 auto; padding:32px 20px 48px; }
  h1 { font-size:24px; margin:0 0 6px; font-weight:700; }
  .lead { color:var(--sub); margin:0 0 24px; font-size:14px; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:18px 20px; margin-bottom:14px; }
  .card h2 { font-size:18px; margin:0; font-weight:700; }
  .aim { color:var(--sub); font-size:13px; margin:2px 0 12px; }
  .say { display:inline-block; margin-left:10px; font-size:13px; font-weight:400; color:var(--sub); }
  .takes { display:flex; flex-wrap:wrap; gap:10px; }
  button.take { display:flex; align-items:center; gap:12px; min-height:56px; padding:8px 16px 8px 12px; border:1px solid var(--line); border-radius:8px; background:#fff; color:var(--ink); font:inherit; cursor:pointer; text-align:left; flex:1 1 240px; }
  button.take:hover { border-color:var(--accent); }
  button.take:focus-visible { outline:3px solid #9cc9b0; outline-offset:2px; }
  button.take.playing { background:var(--on); border-color:var(--accent); }
  .mark { flex:none; width:36px; height:36px; border-radius:50%; background:var(--accent); color:var(--accent-ink); display:grid; place-items:center; font-size:14px; }
  .name { font-weight:700; font-size:15px; display:block; line-height:1.3; }
  .note { font-size:12px; color:var(--sub); display:block; line-height:1.4; }
  .foot { color:var(--sub); font-size:12px; margin-top:22px; border-top:1px solid var(--line); padding-top:14px; }
  .foot p { margin:0 0 6px; }
</style>
</head>
<body>
<main>
  <h1>リーチの声 試聴</h1>
  <p class="lead">ボタンを押すと声が鳴ります（声だけ・効果音なし）。候補が2つある人物は、聞き比べて良い方を選んでください。</p>
__CARDS__
  <div class="foot">
    <p>どの声も、音声を作るサービスの手持ちの声に話し方の指示を付けて作った、独自の声です。ゲームや動画の音声は使っていません。</p>
    <p>年齢・声の高さ・話し方を似た雰囲気に寄せたもので、元のキャラクターと同じ声ではありません。</p>
  </div>
</main>
<script>
  var current = null, currentBtn = null;
  document.querySelectorAll("button.take").forEach(function (btn) {
    var audio = new Audio(btn.dataset.src);
    audio.addEventListener("ended", function () { btn.classList.remove("playing"); });
    btn.addEventListener("click", function () {
      if (current) { current.pause(); current.currentTime = 0; }
      if (currentBtn) { currentBtn.classList.remove("playing"); }
      current = audio; currentBtn = btn;
      btn.classList.add("playing");
      audio.currentTime = 0;
      audio.play();
    });
  });
</script>
</body>
</html>
"""


def main():
    if len(sys.argv) < 2:
        sys.exit("出力する .html の場所を指定してください")
    cards = []
    for card in CARDS:
        takes = []
        for key, name, note in card["takes"]:
            with open(os.path.join(OUT, f"chara-{key}.mp3"), "rb") as f:
                src = "data:audio/mpeg;base64," + base64.b64encode(f.read()).decode("ascii")
            takes.append(
                f'      <button class="take" type="button" data-key="{key}" data-src="{src}">'
                f'<span class="mark" aria-hidden="true">&#9654;</span>'
                f'<span><span class="name">{html.escape(name)}</span><span class="note">{html.escape(note)}</span></span></button>'
            )
        cards.append(
            '  <section class="card">\n'
            f'    <h2>{html.escape(card["title"])}<span class="say">{html.escape(card["line"])}</span></h2>\n'
            f'    <p class="aim">ねらい：{html.escape(card["aim"])}</p>\n'
            '    <div class="takes">\n' + "\n".join(takes) + "\n    </div>\n"
            "  </section>"
        )
    out = PAGE.replace("__CARDS__", "\n".join(cards))
    with open(sys.argv[1], "w", encoding="utf-8", newline="\n") as f:
        f.write(out)
    print(f"{sys.argv[1]}  {len(out.encode('utf-8'))} bytes")


if __name__ == "__main__":
    main()
