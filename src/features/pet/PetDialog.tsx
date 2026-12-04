/**
 * The pet up close (DESIGN.md 3.6): name it, see how it is doing and why, the last 7 days,
 * and game time (start, record afterwards, delete). This is a modal dialog, so results and
 * 元に戻す are shown inside it (toasts behind it can't be seen).
 */
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { addPlay, deletePlay, restorePlay } from '../../db/actions';
import { updatePet } from '../../db/settings';
import type { PetKind, PlaySession } from '../../db/types';
import { Icon } from '../../design/Icon';
import { useModalDialog } from '../../design/useModalDialog';
import { Seg } from '../../design/Seg';
import { keyToDay } from '../../lib/recurrence';
import { fmtClock, fmtMinutes, MIN } from '../../lib/time';
import { useUI } from '../../store/ui';
import { type DayLedger, EARN_CAP, EARN_PER_HOUR, GOAL_BONUS, KIND_LABEL, MOOD_LABEL, PENALTY_RATE, PET_KINDS, type PetState, STAGES, STREAK_BONUS, STREAK_CAP } from './pet';
import { isHatching, XpBar } from './PetCard';
import { PetSprite } from './PetSprite';
import { startPlay } from './play';
import { usePet } from './usePet';

const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
const shortDay = (key: string) => {
  const d = new Date(keyToDay(key));
  return `${d.getMonth() + 1}/${d.getDate()}(${WEEK[d.getDay()]})`;
};
const signed = (n: number) => (n >= 0 ? `+${n}` : `−${-n}`);

function moodHint(s: PetState, goalMin: number): string {
  const t = s.today;
  switch (s.mood) {
    case 'sick':
      return 'ゲームのしすぎで、ぐったりしています。ゲームを上限内におさえる日が続くと、元気になります。';
    case 'sad':
      return t.overMin > 0 ? 'ゲームの時間を超えてしまい、しょんぼりしています。' : 'しばらく集中できていなくて、さみしそうです。';
    case 'happy':
      return '今日の目標を達成して、ごきげんです。';
    case 'good':
      return `いい調子です。あと${fmtMinutes(goalMin - t.focusMin)}の集中で今日の目標です。`;
    default:
      return `あと${fmtMinutes(goalMin - t.focusMin)}の集中で今日の目標です。`;
  }
}

function breakdown(d: DayLedger): string {
  const parts = [`集中 +${d.focusXp}`];
  if (d.goalXp) parts.push(`目標 +${d.goalXp}`);
  if (d.streakXp) parts.push(`連続 +${d.streakXp}`);
  if (d.penaltyXp) parts.push(`ゲーム超過 −${d.penaltyXp}`);
  return parts.join('・');
}

export function PetDialog() {
  const open = useUI((s) => s.petOpen);
  const setOpen = useUI((s) => s.setPetOpen);
  const ref = useRef<HTMLDialogElement>(null);
  const playsRef = useRef<HTMLUListElement>(null);
  const minRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const pet = usePet();
  const [last, setLast] = useState<{ message: string; undo?: () => Promise<unknown> } | null>(null);
  const [minText, setMinText] = useState('30');
  const [name, setName] = useState('');
  useModalDialog(ref, open);

  const storedName = pet?.settings.name ?? '';
  // After a delete, once the list no longer shows that record: focus its neighbor's delete button
  // (or the minutes field), so the keyboard stays in place.
  const refocus = useRef<{ gone: string; next?: string } | null>(null);
  const plays = pet?.playsToday;
  useEffect(() => {
    const r = refocus.current;
    if (!r || !plays || plays.some((p) => p.id === r.gone)) return;
    refocus.current = null;
    const btn = r.next ? playsRef.current?.querySelector<HTMLButtonElement>(`[data-play="${r.next}"]`) : null;
    (btn ?? minRef.current)?.focus();
  }, [plays]);
  // Just hatched and still unnamed: ask once it hatches, not forever (the default name is fine too).
  const needsName = !!pet && pet.state.stage === 1 && !pet.settings.name;
  // Each opening starts fresh: the stored name, no old message. A just-hatched pet asks for a name.
  useEffect(() => {
    if (open) setName(storedName);
    else setLast(null);
    if (open && needsName) requestAnimationFrame(() => nameRef.current?.focus());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  // The pet was turned off (e.g. in another tab) while this was open: don't leave an empty dialog.
  const gone = !pet;
  useEffect(() => {
    if (open && gone) setOpen(false);
  }, [open, gone, setOpen]);

  if (!pet) {
    return <dialog ref={ref} className="settings petdlg glass" onClose={() => setOpen(false)} aria-label="ペット" />;
  }
  const { state, settings } = pet;
  const t = state.today;
  const stageName = STAGES[state.stage].name;
  const earned = t.allowanceMin - settings.budgetMin;

  const saveName = async (e: FormEvent) => {
    e.preventDefault();
    const n = name.trim().slice(0, 20);
    if (n === settings.name) return;
    await updatePet({ name: n });
    setLast({ message: n ? `名前を「${n}」にしました` : '名前をもとに戻しました' });
  };

  const changeKind = async (kind: PetKind) => {
    if (kind === settings.kind) return;
    await updatePet({ kind });
    setLast({ message: `見た目を「${KIND_LABEL[kind]}」にしました` });
  };

  const record = async (e: FormEvent) => {
    e.preventDefault();
    const m = Math.round(Number(minText));
    if (!(m >= 1)) return;
    const p = await addPlay(m);
    setLast({ message: `ゲーム時間 ${fmtMinutes(p.activeMs / MIN)} を記録しました`, undo: () => deletePlay(p.id) });
  };

  const remove = async (p: PlaySession, i: number) => {
    const list = pet.playsToday;
    refocus.current = { gone: p.id, next: (list[i + 1] ?? list[i - 1])?.id };
    const gone = await deletePlay(p.id);
    if (!gone) {
      refocus.current = null;
      return;
    }
    setLast({ message: `${fmtClock(gone.start)}からのゲーム記録を削除しました`, undo: () => restorePlay(gone) });
  };

  const undoLast = async () => {
    if (!last?.undo) return;
    await last.undo();
    setLast({ message: '元に戻しました' });
  };

  const play = async () => {
    setOpen(false);
    await startPlay();
  };

  return (
    <dialog ref={ref} className="settings petdlg glass" onClose={() => setOpen(false)} aria-labelledby="pet-title">
      <header className="settings__head">
        <h2 id="pet-title">{pet.name}</h2>
        <button className="btn btn--ghost btn--icon" onClick={() => setOpen(false)} aria-label="閉じる">
          <Icon name="close" />
        </button>
      </header>

      <div className="petdlg__hero">
        <PetSprite kind={settings.kind} stage={state.stage} mood={state.mood} size={128} crack={isHatching(state)} label={`${pet.name}(${stageName}・${MOOD_LABEL[state.mood]})`} />
        <div className="petdlg__who">
          <p>
            <strong>{stageName}</strong>・{MOOD_LABEL[state.mood]}
            {state.streak > 1 && <span className="petdlg__streak">・{state.streak}日連続で目標達成</span>}
          </p>
          <XpBar state={state} />
          <p className="small tnum">
            {state.stalled > 0
              ? `成長ストップ中(あと${state.stalled}XPで回復)`
              : state.next == null
                ? `${state.xp} XP。最後の段階まで育ちました`
                : `${state.xp} XP・「${STAGES[state.stage + 1].name}」まであと ${state.next - state.xp} XP`}
          </p>
          <p className="small muted">{moodHint(state, settings.goalMin)}</p>
        </div>
      </div>

      <form className="petdlg__name form-row" onSubmit={(e) => void saveName(e)}>
        {needsName && <p className="petdlg__hatch small">🎉 たまごがかえりました!名前をつけてあげましょう</p>}
        <label className="petdlg__field">
          <span className="small muted">名前</span>
          <input ref={nameRef} className="input" value={name} maxLength={20} placeholder={pet.name} onChange={(e) => setName(e.target.value)} />
        </label>
        <button className="btn">名前を保存</button>
      </form>

      <div className="petdlg__kind">
        <span className="small muted">見た目</span>
        <Seg
          label="見た目"
          className="seg--pets"
          value={settings.kind}
          onChange={(kind) => void changeKind(kind)}
          options={PET_KINDS.map((k) => [
            k,
            <>
              <PetSprite kind={k} stage={state.stage} mood={state.mood} size={36} className="pet--still" />
              {KIND_LABEL[k]}
            </>,
          ])}
        />
      </div>

      <section>
        <h3>今日</h3>
        <p className="small tnum">
          集中 {fmtMinutes(t.focusMin)} / 目標 {fmtMinutes(settings.goalMin)}
          {t.goalMet ? ' ✓' : ''} ・ <span className={t.overMin > 0 ? 'pet-over' : ''}>🎮 {fmtMinutes(t.playMin)} / 上限 {fmtMinutes(t.allowanceMin)}</span>
        </p>
        <p className="small tnum">
          <strong>{signed(t.delta)} XP</strong>({breakdown(t)})
        </p>
      </section>

      <section>
        <h3>ゲーム時間</h3>
        {pet.detected && (
          <p className="small petdlg__auto" role="status">
            🎮 プレイ中:{pet.detected.name}({fmtClock(pet.detected.start)}から・自動で記録しています)
          </p>
        )}
        <p className="small">
          {pet.leftMs >= 0 ? `今日の残り ${fmtMinutes(Math.floor(pet.leftMs / MIN))}` : `今日は ${fmtMinutes(Math.ceil(-pet.leftMs / MIN))} 超過しています`}
          {earned > 0 && `(集中のごほうびで +${earned}分)`}
        </p>
        <div className="form-row">
          <button className="btn btn--primary" onClick={() => void play()}>
            {pet.playing?.state === 'running' ? '🎮 ゲームを一時停止' : pet.playing ? '🎮 ゲームを再開' : '🎮 ゲームを始める'}
          </button>
        </div>
        <form className="form-row" onSubmit={(e) => void record(e)}>
          <label className="num">
            あとから記録
            <input ref={minRef} id="pet-record-min" className="input tnum" type="number" required min={1} max={720} step={1} value={minText} onChange={(e) => setMinText(e.target.value)} aria-label="記録するゲーム時間(分)" />
            分
          </label>
          <button className="btn">記録</button>
        </form>
        {pet.playsToday.length > 0 && (
          <ul className="petdlg__plays" ref={playsRef} aria-label="今日のゲーム記録">
            {pet.playsToday.map((p, i) => (
              <li key={p.id} className="small tnum">
                <span>
                  {fmtClock(p.start)}〜{fmtClock(p.end)}・{fmtMinutes(p.activeMs / MIN)}
                  <span className="muted">({p.source === 'manual' ? '手入力' : p.source === 'auto' ? `自動:${p.label || 'ゲーム'}` : 'タイマー'})</span>
                </span>
                <button className="btn btn--ghost btn--small" data-play={p.id} onClick={() => void remove(p, i)} aria-label={`${fmtClock(p.start)}からのゲーム記録(${fmtMinutes(p.activeMs / MIN)})を削除`}>
                  <Icon name="trash" size={12} /> 削除
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="shutdown__status small" role="status" aria-live="polite">
        {last && (
          <>
            <span>{last.message}</span>
            {last.undo && (
              <button className="btn btn--small btn--ghost" onClick={() => void undoLast()}>
                <Icon name="undo" size={12} /> 元に戻す
              </button>
            )}
          </>
        )}
      </div>

      <section>
        <h3>この7日間</h3>
        <table className="petdlg__ledger tnum">
          <thead>
            <tr>
              <th scope="col">日付</th>
              <th scope="col">集中</th>
              <th scope="col">ゲーム</th>
              <th scope="col">XP</th>
            </tr>
          </thead>
          <tbody>
            {[...state.week].reverse().map((d) => (
              <tr key={d.key}>
                <th scope="row">{d.key === t.key ? '今日' : shortDay(d.key)}</th>
                <td>
                  {fmtMinutes(d.focusMin)}
                  {d.goalMet && ' ✓'}
                </td>
                <td className={d.overMin > 0 ? 'pet-over' : ''}>
                  {fmtMinutes(d.playMin)}
                  {d.overMin > 0 && `(超過 ${d.overMin}分)`}
                </td>
                <td className={d.delta >= 0 ? 'is-up' : 'is-down'} title={breakdown(d)}>
                  {signed(d.delta)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <details className="petdlg__rules">
        <summary>育て方</summary>
        <ul className="small">
          <li>
            集中1分ごとに 1 XP。1日の目標({fmtMinutes(settings.goalMin)})を達成すると +{GOAL_BONUS} XP
          </li>
          <li>
            目標を続けて達成すると、1日ごとに +{STREAK_BONUS} XP ずつ増えるボーナス(最大 +{STREAK_BONUS * STREAK_CAP})。作業日でない日は途切れません
          </li>
          <li>
            ゲームは1日 {fmtMinutes(settings.budgetMin)} まで
            {settings.earn && `。集中1時間ごとに +${EARN_PER_HOUR}分(最大 +${EARN_CAP}分)`}
          </li>
          <li>上限を超えると、超えた1分ごとに {PENALTY_RATE[settings.penalty]} XP 減り、連続記録が途切れます</li>
          <li>たまご → ちびっこ(30)→ こども(300)→ わかもの(1200)→ おとな(3000)→ でんせつ(6000)。一度育てば小さくはなりません</li>
        </ul>
        <button
          className="btn btn--small btn--ghost"
          onClick={() => {
            setOpen(false);
            // Open settings after this dialog has closed and given focus back to its opener,
            // so closing settings returns there too (not to a button inside a closed dialog).
            requestAnimationFrame(() => requestAnimationFrame(() => useUI.getState().setSettings(true)));
          }}
        >
          目標とゲームの上限を設定で変える
        </button>
      </details>
    </dialog>
  );
}
