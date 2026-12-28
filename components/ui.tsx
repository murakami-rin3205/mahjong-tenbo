"use client";
// 画面の共通部品。
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";

/** 画面のどの辺に座っている人に向けて表示するか（bottom＝ふつうの向き） */
export type Face = "bottom" | "right" | "top" | "left";
import { signed } from "@/lib/format";

/**
 * スマホで文字を入力している間、窓を「キーボードに隠れていない範囲」に収める。
 * iPhone も Android も、キーボードが出ても画面の下端の位置は変わらないので、
 * 何もしないと、窓の下にある「確定」のボタンがキーボードの裏に隠れてしまう。
 * 見えている範囲（visualViewport）の高さと位置を、窓の背景（.modal-back）にそのまま入れる。
 */
function useFitAboveKeyboard(ref: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const vv = window.visualViewport;
    const back = ref.current;
    if (!vv || !back) return;
    const fit = () => {
      const hidden = window.innerHeight - vv.height; // キーボードで隠れている高さ
      const zoomed = Math.abs(vv.scale - 1) > 0.01; // 2本の指で拡大している間は、何もしない
      // 残りが狭すぎる時（横向きなど）は、かえって使いにくくなるので、そのままにする
      const on = !zoomed && hidden > 120 && vv.height >= 260;
      if (on) back.dataset.kb = "1";
      else delete back.dataset.kb;
      if (!on) {
        back.style.top = "";
        back.style.bottom = "";
        back.style.height = "";
        return;
      }
      back.style.top = `${vv.offsetTop}px`;
      back.style.bottom = "auto";
      back.style.height = `${vv.height}px`;
      // 入力している欄が、窓の中で見える位置に来るようにする
      const body = back.querySelector<HTMLElement>(".modal-body");
      const el = document.activeElement;
      if (body && el instanceof HTMLElement && body.contains(el)) {
        const a = el.getBoundingClientRect();
        const b = body.getBoundingClientRect();
        if (a.bottom > b.bottom - 8) body.scrollTop += a.bottom - b.bottom + 8;
        else if (a.top < b.top + 8) body.scrollTop -= b.top - a.top + 8;
      }
    };
    vv.addEventListener("resize", fit);
    vv.addEventListener("scroll", fit);
    fit();
    return () => {
      vv.removeEventListener("resize", fit);
      vv.removeEventListener("scroll", fit);
    };
  }, [ref]);
}

/** 下から出る入力用の窓（PC では中央） */
export function Modal({
  title,
  sub,
  onClose,
  children,
  footer,
  summary,
  wide,
  face = "bottom",
}: {
  title: string;
  /** 見出しの横に小さく出す言葉（例：東1局 0本場） */
  sub?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** 確定のボタンのすぐ上に、いつも見えている要約（スクロールしても隠れない） */
  summary?: ReactNode;
  wide?: boolean;
  /** 卓の真ん中に置いている時、窓を開いた人の席に向ける */
  face?: Face;
}) {
  const id = useId();
  const backRef = useRef<HTMLDivElement>(null);
  useFitAboveKeyboard(backRef);
  // 窓から見て「横長で、縦が短い」時（スマホの横向き・左右の席に向けた時）は、
  // 入力を左、点数の要約と確定のボタンを右に並べる
  const [low, setLow] = useState(false);
  useLayoutEffect(() => {
    const side = face === "left" || face === "right";
    const measure = () => {
      const w = side ? window.innerHeight : window.innerWidth;
      const h = side ? window.innerWidth : window.innerHeight;
      setLow(w > h && h <= 480 && w >= 540 && w < 1000);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [face]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return (
    <div
      ref={backRef}
      className={`modal-back${face === "bottom" ? "" : ` face-${face}`}${low ? " low" : ""}`}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className={`modal${wide ? " modal-wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby={id}>
        <div className="modal-head">
          <h2 id={id}>
            {title}
            {sub ? <span className="modal-sub">{sub}</span> : null}
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="閉じる">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {summary ? <div className="modal-summary">{summary}</div> : null}
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>
  );
}

/** いくつかの中から1つ選ぶ（横並びのボタン） */
export function Seg<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string; disabled?: boolean }[];
  onChange: (v: T) => void;
  label?: string;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          className={o.value === value ? "on" : ""}
          aria-pressed={o.value === value}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** 見出しつきの入力欄 */
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="field">
      <div className="field-label">{label}</div>
      {children}
      {hint ? <div className="field-hint">{hint}</div> : null}
    </div>
  );
}

/** 点数の増減（プラスは緑、マイナスは赤） */
export function Delta({ value, unit = "" }: { value: number; unit?: string }) {
  const cls = value > 0 ? "plus" : value < 0 ? "minus" : "zero";
  return (
    <span className={`delta ${cls}`}>
      {signed(value)}
      {unit}
    </span>
  );
}

/**
 * 点数の入力欄（100点単位）。
 * スマホの数字キーボードにはマイナスのキーが無いので、マイナスを入れられる欄には「±」のボタンを付ける。
 */
export function PointsInput({
  value,
  onChange,
  ariaLabel,
  allowNegative,
}: {
  value: string;
  onChange: (v: string) => void;
  ariaLabel: string;
  allowNegative?: boolean;
}) {
  const input = (
    <input
      className="input num"
      type="text"
      inputMode="numeric"
      value={value}
      aria-label={ariaLabel}
      onChange={(e) => {
        const raw = e.target.value.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[−ー―]/g, "-");
        if (!allowNegative) return onChange(raw.replace(/[^0-9]/g, ""));
        // マイナスは先頭の1つだけ残す
        const digits = raw.replace(/[^0-9]/g, "");
        onChange(raw.trimStart().startsWith("-") ? `-${digits}` : digits);
      }}
    />
  );
  if (!allowNegative) return input;
  const negative = value.startsWith("-");
  return (
    <span className="points-signed">
      <button
        type="button"
        className={`sign-btn${negative ? " on" : ""}`}
        aria-pressed={negative}
        aria-label={`${ariaLabel}をマイナスにする`}
        title="プラス／マイナスを切り替える"
        onClick={() => onChange(negative ? value.slice(1) : `-${value}`)}
      >
        ±
      </button>
      {input}
    </span>
  );
}

/** 入力された文字を点数にする（数字でなければ null） */
export function parsePoints(text: string): number | null {
  if (!/^-?\d+$/.test(text)) return null;
  return Number(text);
}

export function ColorDot({ color }: { color: string }) {
  return <span className="dot" style={{ background: color }} aria-hidden="true" />;
}
