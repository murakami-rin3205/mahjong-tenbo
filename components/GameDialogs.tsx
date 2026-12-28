"use client";
// 対局中の入力の窓（ツモ・ロン・流局・受け渡し・チョンボ・手動修正・元に戻す・終了）。
import { useMemo, useState } from "react";
import { fmt, fmtPt, signed } from "@/lib/format";
import { simulate } from "@/lib/room";
import { roundLabel, roundName, WINDS } from "@/lib/rules";
import { POT } from "@/lib/types";
import type { Action, Game, Room } from "@/lib/types";
import { EMPTY_HAND, handLabel, HandPicker, pointsText, toHand } from "./HandPicker";
import type { HandDraft } from "./HandPicker";
import { ColorDot, Delta, Field, Modal, parsePoints, PointsInput } from "./ui";
import type { Face } from "./ui";
import type { RoomApi } from "./useRoom";

export type DialogKind = "tsumo" | "ron" | "draw" | "transfer" | "chombo" | "edit" | "undo" | "end";

interface DialogProps {
  room: Room;
  game: Game;
  api: RoomApi;
  onClose: () => void;
}

function player(room: Room, game: Game, seat: number) {
  return room.players.find((p) => p.id === game.seats[seat]);
}

function seatWind(game: Game, seat: number): string {
  const n = game.seats.length;
  return WINDS[(seat - (game.round % n) + n) % n];
}

/** 席を選ぶボタンの列 */
function SeatChips({
  room,
  game,
  selected,
  onPick,
  disabled = [],
  withPot,
  label,
}: {
  room: Room;
  game: Game;
  selected: number[];
  onPick: (seat: number) => void;
  disabled?: number[];
  withPot?: boolean;
  label: string;
}) {
  return (
    <div className={`chips seats n${game.seats.length}${withPot ? " with-pot" : ""}`} role="group" aria-label={label}>
      {game.seats.map((_, seat) => {
        const p = player(room, game, seat);
        const on = selected.includes(seat);
        return (
          <button
            key={seat}
            type="button"
            className={`chip${on ? " on" : ""}`}
            aria-pressed={on}
            disabled={disabled.includes(seat)}
            onClick={() => onPick(seat)}
          >
            <span className={`wind-mini${seatWind(game, seat) === "東" ? " dealer" : ""}`}>{seatWind(game, seat)}</span>
            <span className="chip-name">{p?.name ?? "?"}</span>
          </button>
        );
      })}
      {withPot ? (
        <button
          type="button"
          className={`chip${selected.includes(POT) ? " on" : ""}`}
          aria-pressed={selected.includes(POT)}
          disabled={disabled.includes(POT)}
          onClick={() => onPick(POT)}
        >
          <span className="chip-name">供託</span>
        </button>
      ) : null}
    </div>
  );
}

/** 確定する前の要約（誰が何点増減して、次はどの局になるか）。確定のボタンのすぐ上に出す */
function Preview({
  room,
  game,
  action,
  headline,
  placeholder = "上の項目を選ぶと、点数の動きがここに出ます。",
}: {
  room: Room;
  game: Game;
  action: Action | null;
  /** いちばん上に太字で出す言葉（例：30符3翻 3,900点） */
  headline?: string;
  placeholder?: string;
}) {
  const sim = useMemo(() => (action ? simulate(room, action) : null), [room, action]);
  if (!action || !sim) return <div className="pv empty">{placeholder}</div>;
  if (!sim.ok) return <div className="pv error">{sim.error}</div>;
  const after = sim.room.game;
  return (
    <div className="pv" aria-live="polite">
      <div className={`pv-headline${headline ? "" : " plain"}`}>{headline ?? "この内容で確定すると"}</div>
      <ul className="pv-grid" style={{ gridTemplateColumns: `repeat(${game.seats.length}, minmax(0, 1fr))` }}>
        {game.seats.map((_, seat) => {
          const p = player(room, game, seat);
          const score = after ? after.scores[seat] : game.scores[seat];
          return (
            <li key={seat} className="pv-cell" aria-label={`${p?.name ?? ""} ${signed(sim.deltas[seat])}点、確定後 ${fmt(score)}点`}>
              <span className="pv-name">{p?.name}</span>
              <Delta value={sim.deltas[seat]} />
              <span className="pv-after num">{fmt(score)}</span>
            </li>
          );
        })}
      </ul>
      <div className="pv-next">
        {after ? (
          <>
            次は <b>{roundLabel(after.round, after.honba, after.rules.mode)}</b>
            {after.pot > 0 ? `・供託 ${fmt(after.pot)}点` : ""}
          </>
        ) : (
          "この操作で対局が終わります"
        )}
      </div>
    </div>
  );
}

function Footer({
  onClose,
  onSubmit,
  disabled,
  pending,
  label = "確定する",
  danger,
}: {
  onClose: () => void;
  onSubmit: () => void;
  disabled: boolean;
  pending: boolean;
  label?: string;
  danger?: boolean;
}) {
  return (
    <>
      <button type="button" className="btn ghost" onClick={onClose}>
        やめる
      </button>
      <button type="button" className={`btn ${danger ? "danger" : "primary"}`} disabled={disabled || pending} onClick={onSubmit}>
        {pending ? "送信中…" : label}
      </button>
    </>
  );
}

function useSubmit(api: RoomApi, onClose: () => void) {
  return async (action: Action | null) => {
    if (!action) return;
    if (await api.dispatch(action)) onClose();
  };
}

// ── ツモ・ロン ─────────────────────────────────────────────────────

export function WinDialog({
  kind,
  room,
  game,
  api,
  onClose,
  winner,
  face,
}: DialogProps & {
  kind: "tsumo" | "ron";
  /** はじめから「和了した人」に選んでおく席（卓の真ん中に置いている時、自分の席のボタンから開いた場合） */
  winner?: number;
  /** 窓を向ける席の方向 */
  face?: Face;
}) {
  const n = game.seats.length;
  const dealer = game.round % n;
  const [loser, setLoser] = useState<number | null>(null);
  const [winners, setWinners] = useState<number[]>(() => (winner === undefined ? [] : [winner]));
  const [hands, setHands] = useState<Record<number, HandDraft>>({});
  const submit = useSubmit(api, onClose);

  const pickWinner = (seat: number) => {
    if (kind === "tsumo") setWinners([seat]);
    else setWinners((w) => (w.includes(seat) ? w.filter((s) => s !== seat) : [...w, seat]));
  };
  const pickLoser = (seat: number) => {
    setLoser(seat);
    setWinners((w) => w.filter((s) => s !== seat));
  };

  const action = useMemo<Action | null>(() => {
    if (winners.length === 0) return null;
    if (kind === "ron" && loser === null) return null;
    const list = winners.map((seat) => ({ seat, hand: toHand(hands[seat] ?? EMPTY_HAND) }));
    if (list.some((w) => !w.hand)) return null;
    return {
      type: "win",
      baseSeq: game.seq,
      kind,
      winners: list.map((w) => ({ seat: w.seat, hand: w.hand! })),
      loser: kind === "ron" ? loser : null,
    };
  }, [winners, loser, hands, kind, game.seq]);

  const ready = action !== null && simulate(room, action).ok;

  // 確定ボタンの上に出す言葉（1人なら「30符3翻 3,900点」、2人以上なら名前つきで並べる）
  const headline = action && action.type === "win"
    ? action.winners
        .map((w) => {
          const text = `${handLabel(w.hand, game.rules)} ${pointsText(w.hand, kind, w.seat === dealer, game.rules)}`;
          return action.winners.length > 1 ? `${player(room, game, w.seat)?.name ?? ""} ${text}` : text;
        })
        .join("／")
    : undefined;
  const needLoser = kind === "ron" && loser === null;
  const placeholder =
    winners.length === 0
      ? needLoser
        ? "放銃した人と和了した人を選んでください。"
        : "和了した人を選んでください。"
      : needLoser
        ? "放銃した人を選んでください。"
        : "翻を選ぶと、点数の動きがここに出ます。";

  return (
    <Modal
      title={kind === "tsumo" ? "ツモ" : "ロン"}
      sub={`${roundLabel(game.round, game.honba, game.rules.mode)}${game.pot > 0 ? `・供託 ${fmt(game.pot)}点` : ""}`}
      onClose={onClose}
      face={face}
      summary={<Preview room={room} game={game} action={action} headline={headline} placeholder={placeholder} />}
      footer={<Footer onClose={onClose} onSubmit={() => submit(action)} disabled={!ready} pending={api.pending} />}
    >
      {kind === "ron" ? (
        <Field label="放銃した人（振り込んだ人）">
          <SeatChips room={room} game={game} selected={loser === null ? [] : [loser]} onPick={pickLoser} label="放銃した人" />
        </Field>
      ) : null}
      <Field label={kind === "ron" ? "和了した人（2人以上の時は全員選ぶ）" : "和了した人"}>
        <SeatChips
          room={room}
          game={game}
          selected={winners}
          onPick={pickWinner}
          disabled={kind === "ron" && loser !== null ? [loser] : []}
          label="和了した人"
        />
      </Field>
      {winners.map((seat) => (
        <Field
          key={seat}
          label={`${player(room, game, seat)?.name ?? ""}（${seat === dealer ? "親" : "子"}）の和了`}
        >
          <HandPicker
            value={hands[seat] ?? EMPTY_HAND}
            onChange={(v) => setHands((h) => ({ ...h, [seat]: v }))}
            kind={kind}
            isDealer={seat === dealer}
            rules={game.rules}
            hideResult
          />
        </Field>
      ))}
    </Modal>
  );
}

// ── 流局 ───────────────────────────────────────────────────────────

export function DrawDialog({ room, game, api, onClose }: DialogProps) {
  const [mode, setMode] = useState<"normal" | "abort">("normal");
  const [tenpai, setTenpai] = useState<boolean[]>(() => [...game.riichi]); // リーチしている人はテンパイ
  const [nagashi, setNagashi] = useState<number[]>([]);
  const submit = useSubmit(api, onClose);

  const action = useMemo<Action>(
    () =>
      mode === "abort"
        ? { type: "abort", baseSeq: game.seq }
        : { type: "draw", baseSeq: game.seq, tenpai, nagashi },
    [mode, tenpai, nagashi, game.seq],
  );

  return (
    <Modal
      title="流局"
      sub={roundLabel(game.round, game.honba, game.rules.mode)}
      onClose={onClose}
      summary={<Preview room={room} game={game} action={action} />}
      footer={<Footer onClose={onClose} onSubmit={() => submit(action)} disabled={false} pending={api.pending} />}
    >
      <div className="chips" role="group" aria-label="流局の種類">
        <button type="button" className={`chip${mode === "normal" ? " on" : ""}`} aria-pressed={mode === "normal"} onClick={() => setMode("normal")}>
          ふつうの流局
        </button>
        <button type="button" className={`chip${mode === "abort" ? " on" : ""}`} aria-pressed={mode === "abort"} onClick={() => setMode("abort")}>
          途中流局（九種九牌など）
        </button>
      </div>
      {mode === "normal" ? (
        <>
          <Field label="テンパイしている人を選ぶ" hint="リーチしている人は、はじめから選んであります。">
            <SeatChips
              room={room}
              game={game}
              selected={tenpai.map((t, i) => (t ? i : -9)).filter((i) => i >= 0)}
              onPick={(seat) => setTenpai((t) => t.map((x, i) => (i === seat ? !x : x)))}
              label="テンパイしている人"
            />
          </Field>
          <details className="more">
            <summary>流し満貫があった時</summary>
            <Field label="流し満貫の人" hint="満貫のツモと同じ点数を受け取ります。この時、ノーテン罰符のやり取りはありません。">
              <SeatChips
                room={room}
                game={game}
                selected={nagashi}
                onPick={(seat) => setNagashi((x) => (x.includes(seat) ? x.filter((s) => s !== seat) : [...x, seat]))}
                label="流し満貫の人"
              />
            </Field>
          </details>
        </>
      ) : (
        <p className="note">点数は動きません。親はそのままで、本場が1つ増えます。リーチ棒は供託に残ります。</p>
      )}
    </Modal>
  );
}

// ── 点棒の受け渡し ─────────────────────────────────────────────────

export function TransferDialog({ room, game, api, onClose }: DialogProps) {
  const [from, setFrom] = useState<number | null>(null);
  const [to, setTo] = useState<number | null>(null);
  const [amount, setAmount] = useState("");
  const submit = useSubmit(api, onClose);
  const value = parsePoints(amount);

  const action = useMemo<Action | null>(() => {
    if (from === null || to === null || value === null || value <= 0) return null;
    return { type: "transfer", baseSeq: game.seq, from, to, amount: value };
  }, [from, to, value, game.seq]);
  const ready = action !== null && simulate(room, action).ok;
  const add = (n: number) => setAmount(String(Math.max(0, (value ?? 0) + n)));

  return (
    <Modal
      title="点棒の受け渡し"
      onClose={onClose}
      summary={<Preview room={room} game={game} action={action} placeholder="渡す人・受け取る人・点数を入れると、点数の動きがここに出ます。" />}
      footer={<Footer onClose={onClose} onSubmit={() => submit(action)} disabled={!ready} pending={api.pending} />}
    >
      <p className="note">両替の間違いの訂正や、ローカルルールの支払いなど、自由な受け渡しに使います。局は進みません。</p>
      <Field label="渡す人">
        <SeatChips
          room={room}
          game={game}
          selected={from === null ? [] : [from]}
          onPick={(s) => {
            setFrom(s);
            if (to === s) setTo(null);
          }}
          withPot
          label="渡す人"
        />
      </Field>
      <Field label="受け取る人">
        <SeatChips
          room={room}
          game={game}
          selected={to === null ? [] : [to]}
          onPick={setTo}
          disabled={from === null ? [] : [from]}
          withPot
          label="受け取る人"
        />
      </Field>
      <Field label="点数（100点単位）">
        <div className="amount-row">
          <PointsInput value={amount} onChange={setAmount} ariaLabel="点数" />
          <span className="unit">点</span>
        </div>
        <div className="pick-row">
          {[100, 500, 1000, 5000, 10000].map((n) => (
            <button key={n} type="button" className="pick small" onClick={() => add(n)}>
              +{fmt(n)}
            </button>
          ))}
          <button type="button" className="pick small" onClick={() => setAmount("")}>
            消す
          </button>
        </div>
      </Field>
    </Modal>
  );
}

// ── チョンボ ───────────────────────────────────────────────────────

export function ChomboDialog({ room, game, api, onClose }: DialogProps) {
  const [seat, setSeat] = useState<number | null>(null);
  const submit = useSubmit(api, onClose);
  const action = useMemo<Action | null>(
    () => (seat === null ? null : { type: "chombo", baseSeq: game.seq, seat }),
    [seat, game.seq],
  );
  return (
    <Modal
      title="チョンボ"
      onClose={onClose}
      summary={<Preview room={room} game={game} action={action} placeholder="チョンボした人を選ぶと、点数の動きがここに出ます。" />}
      footer={<Footer onClose={onClose} onSubmit={() => submit(action)} disabled={!action} pending={api.pending} />}
    >
      <p className="note">
        満貫払いで計算します（親のチョンボは4,000点ずつ、子のチョンボは親に4,000点・子に2,000点）。この局のリーチ棒は出した人に戻り、局はやり直しになります。
      </p>
      <Field label="チョンボした人">
        <SeatChips room={room} game={game} selected={seat === null ? [] : [seat]} onPick={setSeat} label="チョンボした人" />
      </Field>
    </Modal>
  );
}

// ── 手動修正 ───────────────────────────────────────────────────────

export function EditDialog({ room, game, api, onClose }: DialogProps) {
  const n = game.seats.length;
  const [scores, setScores] = useState<string[]>(() => game.scores.map(String));
  const [round, setRound] = useState(game.round);
  const [honba, setHonba] = useState(String(game.honba));
  const [pot, setPot] = useState(String(game.pot));
  const submit = useSubmit(api, onClose);

  const parsed = scores.map(parsePoints);
  const honbaN = parsePoints(honba);
  const potN = parsePoints(pot);
  const action = useMemo<Action | null>(() => {
    if (parsed.some((s) => s === null) || honbaN === null || potN === null) return null;
    return { type: "edit", baseSeq: game.seq, scores: parsed as number[], round, honba: honbaN, pot: potN };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scores.join("|"), round, honbaN, potN, game.seq]);
  const sim = action ? simulate(room, action) : null;
  const total = parsed.reduce<number>((a, b) => a + (b ?? 0), 0) + (potN ?? 0);
  const expected = game.rules.startPoints * n;

  return (
    <Modal
      title="手動で修正"
      onClose={onClose}
      footer={<Footer onClose={onClose} onSubmit={() => submit(action)} disabled={!sim?.ok} pending={api.pending} label="この内容に直す" />}
    >
      <p className="note">点数・局・本場・供託を直接書き換えます。入力を間違えた時の訂正に使ってください。マイナスの点数は、左の「±」を押して入れます。</p>
      {game.seats.map((_, seat) => (
        <div key={seat} className="edit-row">
          <span className="edit-name">
            <ColorDot color={player(room, game, seat)?.color ?? "#999"} />
            {player(room, game, seat)?.name}
          </span>
          <PointsInput
            value={scores[seat]}
            onChange={(v) => setScores((s) => s.map((x, i) => (i === seat ? v : x)))}
            ariaLabel={`${player(room, game, seat)?.name}の点数`}
            allowNegative
          />
          <span className="unit">点</span>
        </div>
      ))}
      <div className="grid3">
        <Field label="局">
          <select className="input" value={round} onChange={(e) => setRound(Number(e.target.value))} aria-label="局">
            {Array.from({ length: n * 4 }, (_, i) => (
              <option key={i} value={i}>
                {roundName(i, game.rules.mode)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="本場">
          <PointsInput value={honba} onChange={setHonba} ariaLabel="本場" />
        </Field>
        <Field label="供託（点）">
          <PointsInput value={pot} onChange={setPot} ariaLabel="供託" />
        </Field>
      </div>
      <div className={`sum-check${total === expected ? " ok" : " ng"}`}>
        合計 {fmt(total)}点（供託を含む）
        {total === expected ? "：持ち点の合計と合っています" : `：持ち点の合計 ${fmt(expected)}点と ${fmt(Math.abs(total - expected))}点ずれています`}
      </div>
      {sim && !sim.ok ? <div className="preview error">{sim.error}</div> : null}
    </Modal>
  );
}

// ── 元に戻す ───────────────────────────────────────────────────────

export function UndoDialog({ game, api, onClose }: DialogProps) {
  const last = game.log.at(-1);
  const submit = useSubmit(api, onClose);
  return (
    <Modal
      title="直前の操作を取り消す"
      onClose={onClose}
      footer={
        <Footer
          onClose={onClose}
          onSubmit={() => submit({ type: "undo", baseSeq: game.seq })}
          disabled={!last}
          pending={api.pending}
          label="取り消す"
          danger
        />
      }
    >
      {last ? (
        <>
          <p className="note">次の操作を取り消して、その前の状態に戻します。全員の画面に反映されます。</p>
          <div className="undo-target">
            <div className="undo-label">{last.label}</div>
            <div>{last.text}</div>
          </div>
        </>
      ) : (
        <p className="note">取り消せる操作がありません。</p>
      )}
    </Modal>
  );
}

// ── 対局の終了 ─────────────────────────────────────────────────────

export function EndDialog({ room, game, api, onClose }: DialogProps) {
  const [note, setNote] = useState("");
  const action = useMemo<Action>(() => ({ type: "game_end", baseSeq: game.seq, note }), [game.seq, note]);
  const sim = useMemo(() => simulate(room, action), [room, action]);
  const submit = useSubmit(api, onClose);
  const entries = sim.ok && sim.result ? [...sim.result.entries].sort((a, b) => a.rank - b.rank) : [];

  const cancelGame = async () => {
    if (!window.confirm("この対局を成績に残さずに、やめますか？\n（点数の記録は消えます）")) return;
    if (await api.dispatch({ type: "game_cancel", baseSeq: game.seq })) onClose();
  };

  return (
    <Modal
      title="対局を終了する"
      onClose={onClose}
      footer={<Footer onClose={onClose} onSubmit={() => submit(action)} disabled={!sim.ok} pending={api.pending} label="成績に記録して終了" />}
    >
      <p className="note">いまの点数で順位と成績（pt）を計算して、成績に記録します。</p>
      <table className="result-table">
        <thead>
          <tr>
            <th>順位</th>
            <th>名前</th>
            <th className="r">点数</th>
            <th className="r">成績</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.playerId}>
              <td>
                <span className={`rank-badge r${e.rank}`}>{e.rank}位</span>
              </td>
              <td>{e.name}</td>
              <td className="r num">{fmt(e.points)}</td>
              <td className={`r num ${e.ptT > 0 ? "plus" : e.ptT < 0 ? "minus" : ""}`}>{fmtPt(e.ptT)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {game.pot > 0 ? (
        <p className="note">
          残っている供託 {fmt(game.pot)}点は、{game.rules.potToTop ? "1位の点数に足してあります。" : "誰にも渡しません（ルールの設定）。"}
        </p>
      ) : null}
      <Field label="メモ（任意）">
        <input className="input" value={note} maxLength={100} onChange={(e) => setNote(e.target.value)} placeholder="例：忘年会、1回戦" />
      </Field>
      <button type="button" className="link-btn danger" onClick={cancelGame}>
        成績に残さずにこの対局をやめる
      </button>
    </Modal>
  );
}
