/** The pet in Today's side column (DESIGN.md 3.6): who it is, XP, and today's focus vs game time. */
import { fmtMinutes, MIN } from '../../lib/time';
import { useUI } from '../../store/ui';
import { MOOD_LABEL, type PetState, STAGES } from './pet';
import { PetSprite } from './PetSprite';
import { usePet } from './usePet';

export function XpBar({ state }: { state: PetState }) {
  const text = state.next == null ? `${state.xp} XP(最後の段階)` : `${state.xp} / ${state.next} XP`;
  return (
    <div
      className={`xpbar${state.stalled > 0 ? ' is-stalled' : ''}`}
      role="progressbar"
      aria-label="次の段階まで"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(state.progress * 100)}
      aria-valuetext={text}
    >
      <span style={{ width: `${state.progress * 100}%` }} />
    </div>
  );
}

export const isHatching = (s: PetState) => s.stage === 0 && s.progress >= 0.5;

export function PetCard() {
  const pet = usePet();
  const openPet = useUI((s) => s.setPetOpen);
  if (!pet) return null;
  const { state, name, settings } = pet;
  const t = state.today;
  const stageName = STAGES[state.stage].name;
  return (
    <section className="card petcard" aria-label="ペット">
      <button type="button" className="petcard__main" onClick={() => openPet(true)} aria-label={`${name}(${stageName}・${MOOD_LABEL[state.mood]}、${state.xp} XP)のようすを見る`}>
        <PetSprite kind={settings.kind} skin={pet.skin} stage={state.stage} mood={state.mood} size={60} crack={isHatching(state)} />
        <span className="petcard__id">
          <span className="petcard__name">{name}</span>
          <span className="muted small">
            {stageName}・{MOOD_LABEL[state.mood]}
          </span>
        </span>
        <span className="petcard__xp tnum">
          {state.xp}
          <small> XP</small>
        </span>
      </button>
      <XpBar state={state} />
      {state.stalled > 0 && <p className="petcard__note small">成長ストップ中(あと{state.stalled}XPで回復)</p>}
      {pet.detected && (
        <p className={`petcard__playing small tnum${pet.leftMs < 0 ? ' pet-over' : ''}`}>
          🎮 プレイ中:{pet.detected.name}・
          {pet.leftMs >= 0 ? `残り ${fmtMinutes(Math.floor(pet.leftMs / MIN))}` : `${fmtMinutes(Math.ceil(-pet.leftMs / MIN))} 超過`}
        </p>
      )}
      <dl className="petcard__stats small">
        <div>
          <dt>集中</dt>
          <dd className="tnum">
            {fmtMinutes(t.focusMin)} / {fmtMinutes(settings.goalMin)}
            {t.goalMet && ' ✓'}
          </dd>
        </div>
        <div>
          <dt>🎮 ゲーム</dt>
          <dd className={`tnum${t.overMin > 0 ? ' pet-over' : ''}`}>
            {fmtMinutes(t.playMin)} / {fmtMinutes(t.allowanceMin)}
          </dd>
        </div>
      </dl>
    </section>
  );
}
