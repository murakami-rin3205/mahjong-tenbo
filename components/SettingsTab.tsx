"use client";
// 設定（部屋の名前・共有・既定のルール）。
import { useEffect, useRef, useState } from "react";
import { BGM_MAX_START, BGM_VOLUMES, effectiveStart, formatSongLength, formatSongSize } from "@/lib/bgm";
import { defaultRules, rulesSummary } from "@/lib/rules";
import type { Mode, Room, Rules } from "@/lib/types";
import { RulesEditor } from "./RulesEditor";
import { Field, Seg } from "./ui";
import type { AwakeState } from "./useKeepAwake";
import { chooseBgmSong, clearBgmSong, stopBgmTest, toggleBgmTest, updateBgmSetting, useRiichiBgm } from "./useRiichiBgm";
import { RIICHI_VOICES, VOICE_GROUPS, playRiichiSound, preloadRiichiSound } from "./useRiichiSound";
import type { RiichiVoice } from "./useRiichiSound";
import type { RoomApi } from "./useRoom";

/** リーチ中に流す曲（この端末に入っている音楽のファイルを選ぶ。アプリには曲を入れていない） */
function BgmField({ notify }: { notify: (m: string, kind?: "info" | "error") => void }) {
  const bgm = useRiichiBgm();
  const { setting, song } = bgm;
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  // 設定の画面を離れたら、試しに流している曲を止める
  useEffect(() => stopBgmTest, []);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    const problem = await chooseBgmSong(file);
    setBusy(false);
    if (problem) notify(problem, "error");
    else notify("リーチ中に流す曲を決めました");
  };
  const seconds = song?.seconds ?? null;
  const tooLate = song !== null && setting.startAt > 0 && effectiveStart(setting.startAt, seconds) === 0;

  return (
    <Field
      label="リーチ中に流す曲"
      hint="曲を選んでおくと、席の「リーチ」を押した端末で曲が流れ始め、その局が終わるまで（リーチを取り消した時はそこまで）繰り返し流れます。リーチの声が鳴っている間は、曲を小さくします。曲は、この端末に入っている音楽のファイル（mp3・m4a など）から選びます。選んだ曲はこの端末の中だけに保存され、ほかの人の端末やインターネットには送られません。ほかの端末でも流したい時は、その端末でも選んでください。マナーモード（消音）の時は、流れないことがあります。この端末だけの設定です。"
    >
      <div className="bgm-song">
        {song ? (
          <>
            <span className="bgm-name">{song.name}</span>
            <span className="bgm-meta">
              {seconds !== null ? `${formatSongLength(seconds)}・` : ""}
              {formatSongSize(song.size)}
            </span>
          </>
        ) : (
          <span className="muted">{bgm.ready ? "まだ選んでいません（選ぶまで、曲は流れません）" : "読み込んでいます…"}</span>
        )}
      </div>
      {song && !song.kept ? (
        <p className="bgm-warn">この端末には曲を保存できませんでした。ページを開き直した時は、もう一度選んでください。</p>
      ) : null}
      <div className="sound-row">
        <button type="button" className="btn" disabled={busy} onClick={() => picker.current?.click()}>
          {busy ? "読み込んでいます…" : song ? "別の曲を選ぶ" : "曲のファイルを選ぶ"}
        </button>
        <button type="button" className="btn" disabled={!song || busy} onClick={toggleBgmTest}>
          {bgm.playing ? "止める" : "試しに流す"}
        </button>
        {song ? (
          <button type="button" className="btn ghost" disabled={busy} onClick={() => void clearBgmSong().then(() => notify("曲を外しました"))}>
            曲を外す
          </button>
        ) : null}
        <input
          ref={picker}
          type="file"
          accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.flac"
          hidden
          aria-label="リーチ中に流す曲のファイル"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = ""; // 同じファイルを選び直しても反応するように
            void pick(file);
          }}
        />
      </div>
      {song ? (
        <div className="bgm-opts">
          <div className="bgm-opt">
            <span className="bgm-opt-label">リーチ中に</span>
            <Seg
              label="リーチ中に曲を流すか"
              value={setting.on ? "on" : "off"}
              options={[
                { value: "on", label: "流す" },
                { value: "off", label: "流さない" },
              ]}
              onChange={(v) => updateBgmSetting({ on: v === "on" })}
            />
          </div>
          <div className="bgm-opt">
            <span className="bgm-opt-label">曲の大きさ</span>
            <Seg label="曲の大きさ" value={setting.volume} options={BGM_VOLUMES} onChange={(volume) => updateBgmSetting({ volume })} />
          </div>
          <div className="bgm-opt">
            <label className="bgm-opt-label" htmlFor="bgm-start">
              流し始める位置
            </label>
            <span className="bgm-start">
              <input
                id="bgm-start"
                className="input num"
                type="number"
                inputMode="numeric"
                min={0}
                max={BGM_MAX_START}
                step={1}
                value={setting.startAt}
                onChange={(e) => updateBgmSetting({ startAt: Number(e.target.value) || 0 })}
              />
              秒目から
            </span>
            <span className="bgm-meta">
              {tooLate ? "曲の終わりに近すぎるので、頭から流れます" : setting.startAt > 0 ? `（${formatSongLength(setting.startAt)}のところから。サビから流したい時に）` : "（0 は曲の頭から。サビから流したい時に）"}
            </span>
          </div>
        </div>
      ) : null}
    </Field>
  );
}

/** 共有用の URL と QR コード */
export function SharePanel({ notify, roomName }: { notify: (m: string, kind?: "info" | "error") => void; roomName?: string }) {
  const [url, setUrl] = useState("");
  const [qr, setQr] = useState("");
  // スマホの「共有」の画面（LINE・メールなどを選べる）が使えるか
  const [canShare, setCanShare] = useState(false);

  useEffect(() => {
    const u = `${window.location.origin}${window.location.pathname}`;
    setUrl(u);
    setCanShare(typeof navigator.share === "function");
    let cancelled = false;
    import("qrcode")
      .then((QR) => QR.toDataURL(u, { margin: 1, width: 440, errorCorrectionLevel: "M" }))
      .then((data) => {
        if (!cancelled) setQr(data);
      })
      .catch(() => {
        /* QR コードが作れなくても、URL のコピーは使える */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      notify("URL をコピーしました。");
    } catch {
      notify("コピーできませんでした。URL を長押しして選んでください。", "error");
    }
  };

  const send = async () => {
    try {
      await navigator.share({
        title: roomName ? `${roomName}｜点棒ノート` : "点棒ノート",
        text: roomName ? `麻雀の点数の共有です（${roomName}）。開くと、同じ点数を見て入力できます。` : "麻雀の点数の共有です。開くと、同じ点数を見て入力できます。",
        url,
      });
    } catch (e) {
      // 送るのをやめた時（AbortError）は何もしない
      if ((e as { name?: string } | null)?.name !== "AbortError") notify("共有の画面を開けませんでした。「コピー」を使ってください。", "error");
    }
  };

  return (
    <div className="share">
      <p className="note">
        この URL を知っている人は、だれでも同じ点数を見て、操作できます。仲間にだけ送ってください。
      </p>
      {canShare ? (
        <button type="button" className="btn primary big share-send" onClick={send} disabled={!url}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path d="M12 15V4m0 0L8 8m4-4 4 4M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          LINE などで送る
        </button>
      ) : null}
      <div className="share-url">
        <input className="input" readOnly value={url} aria-label="この部屋の URL" onFocus={(e) => e.currentTarget.select()} />
        <button type="button" className={`btn${canShare ? "" : " primary"}`} onClick={copy}>
          コピー
        </button>
      </div>
      {qr ? (
        <div className="qr">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt="この部屋の URL の QR コード" width={220} height={220} />
          <span className="muted small">スマホのカメラで読み取ると、同じ部屋が開きます。</span>
        </div>
      ) : null}
    </div>
  );
}

export function SettingsTab({
  room,
  api,
  notify,
  keepAwake,
  onKeepAwake,
  awake,
  riichiVoice,
  onRiichiVoice,
}: {
  room: Room;
  api: RoomApi;
  notify: (m: string, kind?: "info" | "error") => void;
  keepAwake: boolean;
  onKeepAwake: (on: boolean) => void;
  awake: AwakeState;
  riichiVoice: RiichiVoice;
  onRiichiVoice: (v: RiichiVoice) => void;
}) {
  const [name, setName] = useState(room.name);
  const [mode, setMode] = useState<Mode>(4);
  const [rules, setRules] = useState<Rules>(() => structuredClone(room.defaults[4]));
  const [dirty, setDirty] = useState(false);

  // ほかの人が既定のルールを変えた時は、編集中でなければ追いかける
  const saved = room.defaults[mode];
  useEffect(() => {
    if (!dirty) setRules(structuredClone(saved));
  }, [saved, dirty]);

  const changeMode = (m: Mode) => {
    setMode(m);
    setRules(structuredClone(room.defaults[m]));
    setDirty(false);
  };

  const saveName = async () => {
    if (await api.dispatch({ type: "room_rename", name })) notify("部屋の名前を変えました。");
  };
  const saveRules = async () => {
    if (await api.dispatch({ type: "defaults_set", rules })) {
      setDirty(false);
      notify("ルールを保存しました。次の対局から使われます。");
    }
  };

  return (
    <div className="stack">
      <section className="card">
        <h2 className="card-title big">この部屋を共有する</h2>
        <SharePanel notify={notify} roomName={room.name} />
      </section>

      <section className="card">
        <h2 className="card-title">部屋の名前</h2>
        <form
          className="add-inline"
          onSubmit={(e) => {
            e.preventDefault();
            void saveName();
          }}
        >
          <input className="input" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} aria-label="部屋の名前" />
          <button type="submit" className="btn" disabled={!name.trim() || name.trim() === room.name || api.pending}>
            変更する
          </button>
        </form>
      </section>

      <section className="card">
        <h2 className="card-title">この端末の設定</h2>
        <Field
          label="対局中は画面を消さない"
          hint={
            awake === "unsupported"
              ? "この端末のブラウザーは、この機能に対応していません。端末の「画面が消えるまでの時間」を長くしてお使いください。"
              : "対局中にこの画面を開いている間、スマホの画面が自動で消えなくなります。操作が30分ないと、自動でふだんの状態に戻ります。スマホが省電力モードの時は、はたらかないことがあります。この端末だけの設定です。"
          }
        >
          <Seg
            value={keepAwake ? "on" : "off"}
            options={[
              { value: "on", label: "消さない", disabled: awake === "unsupported" },
              { value: "off", label: "ふだんどおり" },
            ]}
            onChange={(v) => onKeepAwake(v === "on")}
            label="対局中は画面を消さない"
          />
        </Field>
        <Field
          label="リーチした時の音と声"
          hint="席の「リーチ」を押した端末で、リーチの声が鳴ります。「効果音つき」は効果音と声、「声だけ」は声だけが鳴ります。声は「対局者」の画面で1人ずつ決められます。決めていない人は、ここで選んだ声が鳴ります。1台を卓の真ん中に置いて使う時は、席ごとに違う声が鳴ります（決めていない人には、ほかの人と違う声を自動で割り当てます）。「鳴らさない」にすると、この端末では誰の声も鳴りません。音の大きさは、端末の音量ボタンで変えられます。マナーモード（消音）の時は、鳴らないことがあります。この端末だけの設定です。"
        >
          <div role="group" aria-label="リーチした時の音と声">
            {VOICE_GROUPS.map((g) => (
              <div key={g.group} className="voice-group">
                {g.label ? <p className="voice-group-title">{g.label}</p> : null}
                <div className="voice-grid">
                  {RIICHI_VOICES.filter((o) => o.group === g.group).map((o) => (
                    <button
                      key={o.value}
                      type="button"
                      className={`voice-btn${o.value === riichiVoice ? " on" : ""}`}
                      aria-pressed={o.value === riichiVoice}
                      onClick={() => {
                        onRiichiVoice(o.value);
                        preloadRiichiSound(o.value);
                      }}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="sound-row">
            <button type="button" className="btn" disabled={riichiVoice === "off"} onClick={() => playRiichiSound(riichiVoice)}>
              試しに鳴らす
            </button>
          </div>
        </Field>
        <BgmField notify={notify} />
      </section>

      <section className="card">
        <h2 className="card-title">ふだんのルール</h2>
        <p className="muted small">新しい対局を始める時の初期値です。対局を始める画面でも、その回だけ変えられます。対局中のルールは変わりません。</p>
        <Field label="人数">
          <Seg
            value={mode}
            options={[
              { value: 4, label: "4人麻雀" },
              { value: 3, label: "3人麻雀" },
            ]}
            onChange={changeMode}
          />
        </Field>
        <p className="rules-summary">{rulesSummary(saved)}</p>
        <RulesEditor
          rules={rules}
          onChange={(r) => {
            setRules(r);
            setDirty(true);
          }}
        />
        <div className="btn-row end">
          <button
            type="button"
            className="btn"
            onClick={() => {
              setRules(defaultRules(mode));
              setDirty(true);
            }}
          >
            一般的なルールに戻す
          </button>
          <button type="button" className="btn primary" disabled={!dirty || api.pending} onClick={saveRules}>
            ルールを保存
          </button>
        </div>
      </section>

      <section className="card">
        <h2 className="card-title">使い方のメモ</h2>
        <ul className="notes">
          <li>同じ URL を開いている全員の画面が、数秒で同じ点数になります。だれのスマホからでも入力できます。</li>
          <li>入力を間違えた時は、対局の画面の「元に戻す」で1つずつ取り消せます。点数を直接直す時は「手動修正」を使います。</li>
          <li>対局を終了すると、順位と成績（pt）が計算されて「成績」にたまります。</li>
          <li>成績の pt は「（点数 − 返し点）÷ 1,000 ＋ 順位ウマ」で、1位にはオカ（返し点と持ち点の差の人数分）が足されます。同点の時は起家に近い人が上の順位です。</li>
        </ul>
      </section>
    </div>
  );
}
