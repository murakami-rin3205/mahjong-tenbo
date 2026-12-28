"use client";
// ルールの入力欄（対局開始の画面と、設定の画面で使う）。
import { UMA_PRESETS } from "@/lib/rules";
import type { Rules } from "@/lib/types";
import { Field, Seg } from "./ui";

function NumberField({
  value,
  onChange,
  step,
  label,
  unit,
}: {
  value: number;
  onChange: (v: number) => void;
  step: number;
  label: string;
  unit: string;
}) {
  return (
    <label className="num-field">
      <input
        className="input num"
        type="number"
        inputMode="numeric"
        step={step}
        value={Number.isFinite(value) ? value : ""}
        aria-label={label}
        onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))}
      />
      <span className="unit">{unit}</span>
    </label>
  );
}

export function RulesEditor({ rules, onChange }: { rules: Rules; onChange: (r: Rules) => void }) {
  const set = <K extends keyof Rules>(key: K, value: Rules[K]) => onChange({ ...rules, [key]: value });
  const presets = UMA_PRESETS[rules.mode];
  const presetIndex = presets.findIndex((p) => p.uma.join() === rules.uma.join());
  const rankLabels = rules.mode === 4 ? ["1位", "2位", "3位", "4位"] : ["1位", "2位", "3位"];

  return (
    <div className="rules-editor">
      <Field label="対局の長さ">
        <Seg
          value={rules.length}
          options={[
            { value: "hanchan", label: "半荘戦（東南）" },
            { value: "tonpu", label: "東風戦（東のみ）" },
          ]}
          onChange={(v) => set("length", v)}
        />
      </Field>
      <div className="grid2">
        <Field label="持ち点">
          <NumberField value={rules.startPoints} onChange={(v) => set("startPoints", v)} step={1000} label="持ち点" unit="点" />
        </Field>
        <Field label="返し点">
          <NumberField value={rules.returnPoints} onChange={(v) => set("returnPoints", v)} step={1000} label="返し点" unit="点" />
        </Field>
      </div>
      <Field label="順位ウマ" hint="成績の pt に足す点です（単位は千点）。下の欄で自由に変えられます。">
        <div className="pick-row">
          {presets.map((p, i) => (
            <button
              key={p.label}
              type="button"
              className={`pick small${i === presetIndex ? " on" : ""}`}
              aria-pressed={i === presetIndex}
              onClick={() => set("uma", [...p.uma])}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className={`uma-grid n${rules.mode}`}>
          {rules.uma.map((u, i) => (
            <label key={i} className="uma-cell">
              <span>{rankLabels[i]}</span>
              <input
                className="input num"
                type="number"
                step={5}
                value={Number.isFinite(u) ? u : ""}
                aria-label={`${rankLabels[i]}のウマ`}
                onChange={(e) => {
                  const uma = [...rules.uma];
                  uma[i] = e.target.value === "" ? NaN : Number(e.target.value);
                  set("uma", uma);
                }}
              />
            </label>
          ))}
        </div>
      </Field>
      <Field label="飛び（0点未満）">
        <Seg
          value={rules.tobi ? "on" : "off"}
          options={[
            { value: "on", label: "終了の案内を出す" },
            { value: "off", label: "続行する" },
          ]}
          onChange={(v) => set("tobi", v === "on")}
        />
      </Field>
      {rules.mode === 3 ? (
        <Field label="ツモの払い方（3人麻雀）" hint="ツモ損あり：4人の時と同じ額を2人が払います。折半：いない1人の分を2人で半分ずつ払います。">
          <Seg
            value={rules.sanmaTsumo}
            options={[
              { value: "zon", label: "ツモ損あり" },
              { value: "split", label: "ツモ損なし（折半）" },
            ]}
            onChange={(v) => set("sanmaTsumo", v)}
          />
        </Field>
      ) : null}

      <details className="more">
        <summary>細かい設定</summary>
        <Field label="切り上げ満貫" hint="30符4翻・60符3翻を満貫として扱います。">
          <Seg
            value={rules.kiriage ? "on" : "off"}
            options={[
              { value: "off", label: "なし" },
              { value: "on", label: "あり" },
            ]}
            onChange={(v) => set("kiriage", v === "on")}
          />
        </Field>
        <Field label="13翻以上">
          <Seg
            value={rules.kazoe ? "on" : "off"}
            options={[
              { value: "on", label: "数え役満" },
              { value: "off", label: "三倍満まで" },
            ]}
            onChange={(v) => set("kazoe", v === "on")}
          />
        </Field>
        <div className="grid2">
          <Field label="1本場（ロン）">
            <NumberField value={rules.honbaRon} onChange={(v) => set("honbaRon", v)} step={100} label="1本場あたりの点数（ロン）" unit="点" />
          </Field>
          <Field label="1本場（ツモ・1人あたり）">
            <NumberField
              value={rules.honbaTsumoEach}
              onChange={(v) => set("honbaTsumoEach", v)}
              step={100}
              label="1本場あたりの点数（ツモ・1人あたり）"
              unit="点"
            />
          </Field>
        </div>
        <Field label="ノーテン罰符（場の合計）">
          <NumberField value={rules.notenTotal} onChange={(v) => set("notenTotal", v)} step={rules.mode === 4 ? 600 : 200} label="ノーテン罰符の合計" unit="点" />
        </Field>
        <Field label="2人以上がロンした時の本場">
          <Seg
            value={rules.honbaAllWinners ? "all" : "first"}
            options={[
              { value: "first", label: "放銃者に近い1人だけ" },
              { value: "all", label: "全員に払う" },
            ]}
            onChange={(v) => set("honbaAllWinners", v === "all")}
          />
        </Field>
        <Field label="終了時に残った供託">
          <Seg
            value={rules.potToTop ? "top" : "none"}
            options={[
              { value: "top", label: "1位が受け取る" },
              { value: "none", label: "誰にも渡さない" },
            ]}
            onChange={(v) => set("potToTop", v === "top")}
          />
        </Field>
      </details>
    </div>
  );
}
