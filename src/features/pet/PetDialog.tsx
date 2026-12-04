/**
 * The pet up close (DESIGN.md 3.6): name it, see how it is doing and why, the last 7 days,
 * and game time (start, record afterwards, delete). This is a modal dialog, so results and
 * 元に戻す are shown inside it (toasts behind it can't be seen).
 */
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { addPlay, deletePlay, restorePlay } from '../../db/actions';
import { updatePet } from '../../db/settings';
import type { PetKind, PetSkin, PlaySession, Reward } from '../../db/types';
import { Icon } from '../../design/Icon';
import { useModalDialog } from '../../design/useModalDialog';
import { Seg } from '../../design/Seg';
import { keyToDay } from '../../lib/recurrence';
import { dayStart, fmtClock, fmtMinutes, MIN } from '../../lib/time';
import { useUI } from '../../store/ui';
import { COIN_FOCUS_MIN, COIN_GOAL, type DayLedger, EARN_CAP, EARN_PER_HOUR, GOAL_BONUS, KIND_LABEL, MOOD_LABEL, PENALTY_RATE, PET_KINDS, type PetState, SKINS, skinUnlocked, STAGES, STREAK_BONUS, STREAK_CAP } from './pet';
import { addReward, deleteReward, MAX_COST, MAX_REWARD_NAME, redeem, restoreReward, undoRedeem, updateReward } from './rewards';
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
  const [rwName, setRwName] = useState('');
  const [rwCost, setRwCost] = useState('30');
  const [editing, setEditing] = useState<{ id: string; name: string; cost: string } | null>(null);
  const rewards = useLiveQuery(() => db.rewards.orderBy('order').toArray(), [], [] as Reward[]);
  const redemptions = useLiveQuery(() => db.redemptions.orderBy('at').reverse().toArray(), [], []);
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
    else {
      setLast(null);
      setEditing(null);
    }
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

  const changeSkin = async (skin: PetSkin) => {
    if (skin === pet.skin || !skinUnlocked(skin, state.stage)) return;
    await updatePet({ skin });
    setLast({ message: `きせかえを「${SKINS.find((s) => s.id === skin)!.name}」にしました` });
  };

  const spent = redemptions.reduce((n, r) => n + r.cost, 0);
  const balance = state.coins - spent;
  const d0 = dayStart(Date.now());
  const takenToday = redemptions.filter((r) => r.at >= d0);

  const addRw = async (e: FormEvent) => {
    e.preventDefault();
    const r = await addReward(rwName, Number(rwCost));
    if (!r) return;
    setRwName('');
    setLast({ message: `ごほうび「${r.name}」(${r.cost}コイン)を追加しました`, undo: () => deleteReward(r.id) });
  };

  const saveRw = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    if (await updateReward(editing.id, editing.name, Number(editing.cost))) {
      setEditing(null);
      setLast({ message: 'ごほうびを変更しました' });
    }
  };

  const removeRw = async (r: Reward) => {
    const gone = await deleteReward(r.id);
    if (gone) setLast({ message: `ごほうび「${gone.name}」を削除しました`, undo: () => restoreReward(gone) });
  };

  const take = async (r: Reward) => {
    const red = await redeem(r.id, state.coins);
    if (!red) {
      setLast({ message: 'コインが足りません' });
      return;
    }
    setLast({ message: `🎁 「${red.name}」と交換しました(−${red.cost}コイン)。楽しんでね!`, undo: () => undoRedeem(red.id) });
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
        <PetSprite kind={settings.kind} skin={pet.skin} stage={state.stage} mood={state.mood} size={128} crack={isHatching(state)} label={`${pet.name}(${stageName}・${MOOD_LABEL[state.mood]})`} />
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

      {state.stage > 0 && (
        <div className="petdlg__kind">
          <span className="small muted">きせかえ</span>
          <Seg
            label="きせかえ"
            className="seg--pets seg--skins"
            value={pet.skin}
            onChange={(skin) => void changeSkin(skin)}
            options={SKINS.map((sk) => {
              const locked = !skinUnlocked(sk.id, state.stage);
              return [
                sk.id,
                <>
                  <PetSprite kind={settings.kind} skin={sk.id} stage={state.stage} mood="normal" size={32} className="pet--still" />
                  {locked ? `🔒 ${sk.name}` : sk.name}
                </>,
                locked ? { disabled: true, description: `「${STAGES[sk.stage].name}」に育つと着られます` } : undefined,
              ];
            })}
          />
        </div>
      )}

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

      <section aria-labelledby="pet-rewards">
        <h3 id="pet-rewards">ごほうび</h3>
        <p className="small tnum">
          <strong className={balance < 0 ? 'pet-over' : ''}>🪙 {balance} コイン</strong>
          <span className="muted">(これまでに {state.coins}・使った {spent})</span>
        </p>
        {balance < 0 && <p className="small pet-over">ゲームの時間を超えた日のコインがなくなり、マイナスになっています。集中すると戻ります。</p>}
        {rewards.length > 0 && (
          <ul className="petdlg__rewards" aria-label="自分で決めたごほうび">
            {rewards.map((r) =>
              editing?.id === r.id ? (
                <li key={r.id}>
                  <form className="form-row" onSubmit={(e) => void saveRw(e)}>
                    <input className="input" required maxLength={MAX_REWARD_NAME} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} aria-label="ごほうびの名前" autoFocus />
                    <label className="num">
                      <input className="input tnum" type="number" required min={1} max={MAX_COST} step={1} value={editing.cost} onChange={(e) => setEditing({ ...editing, cost: e.target.value })} aria-label="必要なコイン" />
                      コイン
                    </label>
                    <button className="btn btn--small">保存</button>
                    <button type="button" className="btn btn--small btn--ghost" onClick={() => setEditing(null)}>
                      やめる
                    </button>
                  </form>
                </li>
              ) : (
                <li key={r.id} className="small">
                  <span className="petdlg__rw-name">{r.name}</span>
                  <span className="tnum muted">🪙 {r.cost}</span>
                  <span className="petdlg__rw-actions">
                    <button className="btn btn--small btn--primary" disabled={balance < r.cost} onClick={() => void take(r)} aria-label={`「${r.name}」と交換(${r.cost}コイン)`}>
                      交換
                    </button>
                    <button className="btn btn--small btn--ghost" onClick={() => setEditing({ id: r.id, name: r.name, cost: String(r.cost) })} aria-label={`「${r.name}」を編集`}>
                      編集
                    </button>
                    <button className="btn btn--small btn--ghost" onClick={() => void removeRw(r)} aria-label={`「${r.name}」を削除`}>
                      <Icon name="trash" size={12} />
                    </button>
                  </span>
                </li>
              ),
            )}
          </ul>
        )}
        <form className="form-row" onSubmit={(e) => void addRw(e)}>
          <input className="input" required maxLength={MAX_REWARD_NAME} placeholder="例:ケーキ、映画" value={rwName} onChange={(e) => setRwName(e.target.value)} aria-label="新しいごほうびの名前" />
          <label className="num">
            <input className="input tnum" type="number" required min={1} max={MAX_COST} step={1} value={rwCost} onChange={(e) => setRwCost(e.target.value)} aria-label="新しいごほうびに必要なコイン" />
            コイン
          </label>
          <button className="btn">ごほうびを追加</button>
        </form>
        {takenToday.length > 0 && (
          <p className="small tnum">今日の交換:{takenToday.map((r) => `${r.name}(−${r.cost})`).join('、')}</p>
        )}
        <p className="small muted">
          集中{COIN_FOCUS_MIN}分で1コイン、目標達成で +{COIN_GOAL}。ゲームの時間を超えた日はもらえません。
        </p>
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

      <section aria-labelledby="pet-badges">
        <h3 id="pet-badges">
          バッジ <span className="small muted tnum">{pet.badges.filter((b) => b.earned).length} / {pet.badges.length}</span>
        </h3>
        <ul className="petdlg__badges">
          {pet.badges.map((b) => (
            <li key={b.id} className={b.earned ? 'is-earned' : 'is-locked'}>
              <span className="petdlg__badge-icon" aria-hidden="true">
                {b.earned ? b.icon : '🔒'}
              </span>
              <span className="petdlg__badge-name">
                {b.name}
                <span className="sr-only">{b.earned ? '(獲得)' : '(まだ)'}</span>
              </span>
              <span className="small muted">{b.earned ? (b.on ? `${shortDay(b.on)}に獲得` : '獲得') : b.hint}</span>
            </li>
          ))}
        </ul>
      </section>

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
