"use client";
// 点数計算機（翻・符から点数を出す／符を数える／点数早見表）。対局の点数には影響しない。
import { useMemo, useState } from "react";
import { fmt } from "@/lib/format";
import { calcFu, EMPTY_FU, meldCount } from "@/lib/fu";
import type { FuInput } from "@/lib/fu";
import { isValidHand, tableCell } from "@/lib/scoring";
import type { Mode, Room, Rules } from "@/lib/types";
import { EMPTY_HAND, HandPicker } from "./HandPicker";
import type { HandDraft } from "./HandPicker";
import { Field, Seg } from "./ui";

const MELDS: { key: keyof FuInput; label: string; fu: number }[] = [
  { key: "minkoSimple", label: "明刻（2〜8）", fu: 2 },
  { key: "minkoTerminal", label: "明刻（1・9・字牌）", fu: 4 },
  { key: "ankoSimple", label: "暗刻（2〜8）", fu: 4 },
  { key: "ankoTerminal", label: "暗刻（1・9・字牌）", fu: 8 },
  { key: "minkanSimple", label: "明槓（2〜8）", fu: 8 },
  { key: "minkanTerminal", label: "明槓（1・9・字牌）", fu: 16 },
  { key: "ankanSimple", label: "暗槓（2〜8）", fu: 16 },
  { key: "ankanTerminal", label: "暗槓（1・9・字牌）", fu: 32 },
];

function FuHelper({ onUse }: { onUse: (fu: number) => void }) {
  const [input, setInput] = useState<FuInput>(EMPTY_FU);
  const result = useMemo(() => calcFu(input), [input]);
  const set = <K extends keyof FuInput>(key: K, value: FuInput[K]) => setInput((x) => ({ ...x, [key]: value }));
  const melds = meldCount(input);
  const step = (key: keyof FuInput, d: number) =>
    setInput((x) => {
      const cur = x[key] as number;
      const next = cur + d;
      if (next < 0 || (d > 0 && meldCount(x) >= 4)) return x;
      return { ...x, [key]: next };
    });

  return (
    <div className="fu-helper">
      <Field label="手の形">
        <Seg
          value={input.special}
          options={[
            { value: "none", label: "ふつうの手" },
            { value: "pinfu", label: "平和" },
            { value: "chiitoi", label: "七対子" },
          ]}
          onChange={(v) => set("special", v)}
        />
      </Field>
      {input.special !== "chiitoi" ? (
        <Field label="和了り方">
          <Seg
            value={input.win}
            options={[
              { value: "menzenRon", label: "門前でロン" },
              { value: "tsumo", label: "ツモ" },
              { value: "openRon", label: "鳴いてロン" },
            ]}
            onChange={(v) => set("win", v)}
          />
        </Field>
      ) : null}
      {input.special === "none" ? (
        <>
          <Field label="雀頭（アタマ）">
            <Seg
              value={input.head}
              options={[
                { value: "none", label: "役牌以外" },
                { value: "yakuhai", label: "役牌 +2" },
                { value: "double", label: "連風牌 +4" },
              ]}
              onChange={(v) => set("head", v)}
            />
          </Field>
          <Field label="待ち">
            <Seg
              value={input.singleWait ? "single" : "other"}
              options={[
                { value: "other", label: "両面・シャンポン" },
                { value: "single", label: "単騎・嵌張・辺張 +2" },
              ]}
              onChange={(v) => set("singleWait", v === "single")}
            />
          </Field>
          <Field label={`刻子・槓子の数（順子は0符なので数えません）：${melds} / 4`}>
            <div className="meld-grid">
              {MELDS.map((m) => (
                <div key={m.key} className="meld-row">
                  <span>
                    {m.label} <span className="muted small">{m.fu}符</span>
                  </span>
                  <span className="stepper">
                    <button type="button" className="btn small" onClick={() => step(m.key, -1)} disabled={(input[m.key] as number) === 0} aria-label={`${m.label}を減らす`}>
                      −
                    </button>
                    <b className="num">{input[m.key] as number}</b>
                    <button type="button" className="btn small" onClick={() => step(m.key, 1)} disabled={melds >= 4} aria-label={`${m.label}を増やす`}>
                      ＋
                    </button>
                  </span>
                </div>
              ))}
            </div>
          </Field>
        </>
      ) : null}
      <div className="fu-result">
        <div className="fu-parts">
          {result.parts.map((p, i) => (
            <span key={i}>
              {p.label} {p.fu}
            </span>
          ))}
        </div>
        <div className="fu-total">
          {result.raw !== result.fu ? <span className="muted">合計 {result.raw}符 → 切り上げて </span> : null}
          <b>{result.fu}符</b>
        </div>
        <div className="btn-row">
          <button type="button" className="btn small primary" onClick={() => onUse(result.fu)}>
            この符を上の計算に使う
          </button>
          <button type="button" className="btn small" onClick={() => setInput(EMPTY_FU)}>
            はじめから
          </button>
        </div>
      </div>
    </div>
  );
}

function ScoreTable({ rules, dealer }: { rules: Rules; dealer: boolean }) {
  const fus = [20, 25, 30, 40, 50, 60, 70];
  const hans = [1, 2, 3, 4];
  return (
    <div className="table-wrap">
      <table className="score-table">
        <thead>
          <tr>
            <th>符＼翻</th>
            {hans.map((h) => (
              <th key={h}>{h}翻</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {fus.map((fu) => (
            <tr key={fu}>
              <th>{fu}符</th>
              {hans.map((han) => {
                const hand = { han, fu, yakuman: 0 };
                const ronOk = isValidHand(hand, "ron");
                const tsumoOk = isValidHand(hand, "tsumo");
                const c = tableCell(han, fu, dealer, rules);
                return (
                  <td key={han} className={c.limit ? "limit" : ""}>
                    <div className="num">{ronOk ? fmt(c.ron) : "—"}</div>
                    <div className="num sub">
                      {tsumoOk ? (dealer ? `${fmt(c.tsumo.fromChild)}オール` : `${fmt(c.tsumo.fromChild)}-${fmt(c.tsumo.fromDealer)}`) : "—"}
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">
        上の段がロン、下の段がツモ（{dealer ? "全員が同じ額を払う" : "子が払う額-親が払う額"}）。色のついたマスは満貫です。跳満 {fmt(dealer ? 18000 : 12000)}・倍満{" "}
        {fmt(dealer ? 24000 : 16000)}・三倍満 {fmt(dealer ? 36000 : 24000)}・役満 {fmt(dealer ? 48000 : 32000)}。
      </p>
    </div>
  );
}

export function CalcTab({ room }: { room: Room }) {
  const [mode, setMode] = useState<Mode>(room.game?.rules.mode ?? 4);
  const [dealer, setDealer] = useState(false);
  const [kind, setKind] = useState<"ron" | "tsumo">("ron");
  const [hand, setHand] = useState<HandDraft>(EMPTY_HAND);
  // 対局中ならその対局のルール、そうでなければ部屋の既定のルールで計算する
  const rules = room.game && room.game.rules.mode === mode ? room.game.rules : room.defaults[mode];

  return (
    <div className="stack">
      <section className="card">
        <h2 className="card-title big">点数計算</h2>
        <p className="muted small">翻と符から点数を調べます。ここでの操作は、対局中の点数には影響しません。</p>
        <div className="calc-switches">
          <Seg
            value={mode}
            options={[
              { value: 4, label: "4人麻雀" },
              { value: 3, label: "3人麻雀" },
            ]}
            onChange={setMode}
            label="人数"
          />
          <Seg
            value={dealer ? "dealer" : "child"}
            options={[
              { value: "child", label: "子" },
              { value: "dealer", label: "親" },
            ]}
            onChange={(v) => setDealer(v === "dealer")}
            label="親か子か"
          />
          <Seg
            value={kind}
            options={[
              { value: "ron", label: "ロン" },
              { value: "tsumo", label: "ツモ" },
            ]}
            onChange={setKind}
            label="和了り方"
          />
        </div>
        <HandPicker value={hand} onChange={setHand} kind={kind} isDealer={dealer} rules={rules} />
        {mode === 3 ? (
          <p className="muted small">3人麻雀のツモは「{rules.sanmaTsumo === "zon" ? "ツモ損あり" : "ツモ損なし（折半）"}」で計算しています（設定で変えられます）。</p>
        ) : null}
      </section>

      <section className="card">
        <details className="more open-card">
          <summary>符を数える</summary>
          <FuHelper onUse={(fu) => setHand((h) => ({ han: h.han !== null && h.han <= 4 ? h.han : null, fu, yakuman: 0 }))} />
        </details>
      </section>

      <section className="card">
        <details className="more open-card">
          <summary>点数早見表（{dealer ? "親" : "子"}・{mode}人麻雀）</summary>
          <ScoreTable rules={rules} dealer={dealer} />
        </details>
      </section>
    </div>
  );
}
