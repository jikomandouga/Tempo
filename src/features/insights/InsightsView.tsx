import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { updateSettings, useSettings } from '../../db/settings';
import type { Energy } from '../../db/types';
import { Icon } from '../../design/Icon';
import { Seg } from '../../design/Seg';
import { addDays, dayStart, fmtDay, fmtMinutes } from '../../lib/time';
import { toast } from '../../store/toast';
import { dateKey } from '../../lib/recurrence';
import { usePet } from '../pet/usePet';
import { computeFactors, factorFor, MIN_SAMPLES } from '../schedule/estimate';
import type { EnergySpan } from '../schedule/planner';
import { dailyFocus, estimateRows, hourlyFocus, LEARN_MIN_DAYS, LEARN_MIN_SESSIONS, learnEnergy } from './insights';

/** `warn`: a day over a limit (drawn in the warning color; its tip says so in words too). */
type Bar = { key: string; label: string; value: number; tip: string; muted?: boolean; warn?: boolean };

/** Round up to a readable axis maximum (minutes). No 90 or 180: their labels (and halves) don't fit the gutter. */
function niceMax(v: number): number {
  const steps = [15, 30, 60, 120, 240, 360, 480, 600, 720];
  return steps.find((s) => s >= v) ?? Math.ceil(v / 120) * 120;
}

/** Round up to 1, 2 or 5 × a power of ten (plain numbers such as XP). */
export function niceNum(v: number): number {
  const x = Math.max(10, v); // at least 10, so the halfway tick is a whole number
  const p = 10 ** Math.floor(Math.log10(x));
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= x) ?? 10 * p;
}

/**
 * Single-series bar chart (one hue, so no legend — the card title names it).
 * Thin bars with 2px gaps, rounded data end anchored on the baseline, recessive grid,
 * a hover/focus tooltip per bar, and a table view for screen readers / exact values.
 */
function BarChart({ bars, labelEvery, caption, unit = 'min' }: { bars: Bar[]; labelEvery: number; caption: string; unit?: 'min' | 'xp' }) {
  const [hover, setHover] = useState<number | null>(null);
  const top = Math.max(1, ...bars.map((b) => b.value));
  const max = unit === 'min' ? niceMax(top) : niceNum(top);
  // The title names the unit for XP; the axis shows plain numbers (they must fit the 44px gutter).
  const fmt = unit === 'min' ? fmtMinutes : (v: number) => String(v);
  const h = bars[hover ?? -1];
  return (
    <figure className="chart">
      <div className="chart__plot" onPointerLeave={() => setHover(null)}>
        <div className="chart__grid" aria-hidden="true">
          <span>{fmt(max)}</span>
          <span>{fmt(max / 2)}</span>
          <span>0</span>
        </div>
        <div className="chart__bars" role="img" aria-label={`${caption}(詳しい値は下の表)`}>
          {bars.map((b, i) => (
            <div
              key={b.key}
              className={`chart__col ${hover === i ? 'is-hover' : ''}`}
              onPointerEnter={() => setHover(i)}
              aria-hidden="true"
            >
              <span className={`chart__bar ${b.muted ? 'is-muted' : ''} ${b.warn ? 'is-warn' : ''}`} style={{ height: `${(b.value / max) * 100}%` }} />
            </div>
          ))}
        </div>
        {h && (
          <div className="chart__tip glass" style={{
              left: `calc(44px + (100% - 44px) * ${(hover! + 0.5) / bars.length})`,
              // Keep the tooltip inside the card at both ends of the axis.
              transform: `translate(${hover! < bars.length * 0.15 ? -15 : hover! >= bars.length * 0.85 ? -85 : -50}%, -100%)`,
            }} role="status">
            <strong>{h.label}</strong>
            <span className="tnum">{h.tip}</span>
          </div>
        )}
      </div>
      <div className="chart__x" aria-hidden="true">
        {bars.map((b, i) => (
          <span key={b.key}>{i % labelEvery === 0 ? b.label : ''}</span>
        ))}
      </div>
      <details className="chart__table">
        <summary className="small muted">表で見る</summary>
        <table>
          <caption className="sr-only">{caption}</caption>
          <tbody>
            {bars.map((b) => (
              <tr key={b.key}>
                <th scope="row">{b.label}</th>
                <td className="tnum">{b.tip}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

const LEVEL_JA: Record<Energy, string> = { high: '高', mid: '中', low: '低' };

function EnergyStrip({ profile, label }: { profile: EnergySpan[]; label: string }) {
  const at = (h: number) => profile.find((p) => h * 60 >= p.fromMin && h * 60 < p.toMin)?.level ?? 'mid';
  return (
    <div className="energy">
      <span className="energy__label small muted">{label}</span>
      <div className="energy__strip" role="img" aria-label={`${label}: ${profile.map((p) => `${p.fromMin / 60}時〜${p.toMin / 60}時 ${LEVEL_JA[p.level]}`).join('、')}`}>
        {Array.from({ length: 24 }, (_, h) => (
          <span key={h} className={`energy__cell energy--${at(h)}`} title={`${h}時台: ${LEVEL_JA[at(h)]}`} />
        ))}
      </div>
    </div>
  );
}

/** Hour ticks under the 24-cell strips, so nobody has to count squares. */
function EnergyTicks() {
  return (
    <div className="energy__ticks" aria-hidden="true">
      <span />
      <div>
        {[0, 6, 12, 18, 24].map((h) => (
          <span key={h} style={{ left: `${(h / 24) * 100}%` }}>
            {h}
          </span>
        ))}
      </div>
    </div>
  );
}

const PERIODS = [7, 30, 90] as const;

const shortLabel = (day: number, period: number) => (period === 7 ? fmtDay(day).replace(/^\d+月/, '') : `${new Date(day).getMonth() + 1}/${new Date(day).getDate()}`);

/** Game time and XP per day (when the pet is on), from the pet's own ledger: the same numbers it uses. */
function PetCharts({ days, period }: { days: number[]; period: number }) {
  const pet = usePet();
  if (!pet) return null;
  const byKey = new Map(pet.state.ledger.map((d) => [d.key, d]));
  const rows = days.map((day) => ({ day, d: byKey.get(dateKey(day)) }));
  const labelEvery = period === 7 ? 1 : period === 30 ? 5 : 14;
  const anyPlay = rows.some((r) => (r.d?.playMin ?? 0) > 0);
  const overDays = rows.filter((r) => (r.d?.overMin ?? 0) > 0).length;
  const unborn = 'まだ生まれていません';
  return (
    <>
      <section className="card insights__card">
        <h2 className="card__title">日ごとのゲーム時間</h2>
        {!anyPlay ? (
          <p className="muted small">この期間のゲーム時間の記録はありません。</p>
        ) : (
          <>
            <p className="small">
              上限を超えた日:<strong className="tnum">{overDays}日</strong>
              {overDays > 0 && (
                <span className="chart__key">
                  <span className="chart__swatch is-warn" aria-hidden="true" />
                  上限超過
                </span>
              )}
            </p>
            <BarChart
              caption="日ごとのゲーム時間"
              labelEvery={labelEvery}
              bars={rows.map(({ day, d }) => ({
                key: String(day),
                label: shortLabel(day, period),
                value: d?.playMin ?? 0,
                muted: !d,
                warn: !!d && d.overMin > 0,
                tip: !d ? unborn : `${fmtMinutes(d.playMin)} / 上限 ${fmtMinutes(d.allowanceMin)}${d.overMin > 0 ? `・⚠ 上限超過 ${fmtMinutes(d.overMin)}` : ''}`,
              }))}
            />
          </>
        )}
      </section>

      <section className="card insights__card">
        <h2 className="card__title">{pet.name}の XP の推移</h2>
        <p className="small">
          いまは <strong className="tnum">{pet.state.xp} XP</strong>(棒はその日の終わりの XP)
        </p>
        <BarChart
          caption={`${pet.name}の XP の推移`}
          unit="xp"
          labelEvery={labelEvery}
          bars={rows.map(({ day, d }) => ({
            key: String(day),
            label: shortLabel(day, period),
            value: d?.xp ?? 0,
            muted: !d,
            tip: !d ? unborn : `${d.xp} XP(${d.delta >= 0 ? '+' : '−'}${Math.abs(d.delta)})`,
          }))}
        />
      </section>
    </>
  );
}

/** Hour ticks + 高/中/低 legend under the energy strips (shown whether or not there is a suggestion). */
function EnergyLegend() {
  return (
    <>
      <EnergyTicks />
      <div className="energy__legend small muted" aria-hidden="true">
        <span className="energy__cell energy--high" /> 高 <span className="energy__cell energy--mid" /> 中 <span className="energy__cell energy--low" /> 低
      </div>
    </>
  );
}

export function Insights({ now }: { now: number }) {
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>(7);
  const s = useSettings();
  const today = dayStart(now);
  const from = addDays(today, -(period - 1));
  const data = useLiveQuery(async () => {
    // One scan of the sessions; the period is a filter of it.
    const [allSessions, tasks] = await Promise.all([db.sessions.toArray(), db.tasks.toArray()]);
    return { sessions: allSessions.filter((x) => x.start >= from), allSessions, tasks };
  }, [from]);

  const view = useMemo(() => {
    if (!data) return null;
    const daily = dailyFocus(data.sessions, from, period);
    const hourly = hourlyFocus(data.sessions);
    const total = daily.reduce((a, d) => a + d.min, 0);
    const activeDays = daily.filter((d) => d.min > 0).length;
    const doneInPeriod = data.tasks.filter((t) => t.status === 'done' && t.updatedAt >= from).length;
    const factors = computeFactors(data.tasks, data.allSessions);
    const rows = estimateRows(data.tasks, data.allSessions).slice(0, 8);
    const tagRows = [...factors.byTag.entries()].sort((a, b) => b[1].samples - a[1].samples).slice(0, 8);
    const learned = learnEnergy(data.allSessions, s.workHours, now);
    const best = hourly.reduce((bi, v, i, arr) => (v > arr[bi] ? i : bi), 0);
    return { daily, hourly, total, activeDays, doneInPeriod, factors, rows, tagRows, learned, best, // Sessions fully excluded as idle don't count (the charts don't show them either).
      sessions: data.sessions.filter((x) => x.activeMs - (x.idleMs ?? 0) > 0).length };
    // `now` changes every frame while timers run; recompute per minute is plenty.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, from, period, s.workHours, Math.floor(now / 60_000)]);

  if (!view) return <main className="insights" />;

  const g = view.factors.global;
  const overTags = view.tagRows.filter(([, st]) => st.samples >= MIN_SAMPLES && st.ratio >= 1.15).sort((a, b) => b[1].ratio - a[1].ratio);
  const headline =
    g.samples < MIN_SAMPLES
      ? `タスクにタイマーを紐づけて完了すると、見積もりと実績の比較がここに出ます(あと${MIN_SAMPLES - g.samples}件)。`
      : overTags.length
        ? `#${overTags[0][0]} は見積もりの平均 ${overTags[0][1].ratio.toFixed(1)} 倍かかっています。`
        : g.ratio >= 1.15
          ? `全体として、見積もりの平均 ${g.ratio.toFixed(1)} 倍かかっています。`
          : '見積もりはおおむね実績どおりです。';

  const applyLearned = async () => {
    if ('need' in view.learned) return;
    const prev = s.energyProfile;
    await updateSettings({ energyProfile: view.learned.profile });
    toast({ message: '集中しやすい時間帯をエネルギー設定に反映しました', tone: 'success', action: { label: '元に戻す', run: () => void updateSettings({ energyProfile: prev }) } });
  };
  const sameProfile = !('need' in view.learned) && JSON.stringify(view.learned.profile) === JSON.stringify(s.energyProfile);

  return (
    <main className="insights" aria-label="Insights">
      <header className="insights__head">
        <h1>
          <Icon name="chart" size={20} /> Insights
        </h1>
        <Seg
          label="期間"
          value={String(period)}
          options={PERIODS.map((p) => [String(p), `${p}日`] as [string, string])}
          onChange={(v) => setPeriod(Number(v) as (typeof PERIODS)[number])}
        />
      </header>

      <section className="tiles" aria-label="概要">
        <div className="tile card">
          <span className="tile__label">集中時間</span>
          <strong className="tile__value tnum">{fmtMinutes(view.total)}</strong>
          <span className="tile__sub muted small">直近{period}日</span>
        </div>
        <div className="tile card">
          <span className="tile__label">1日平均</span>
          <strong className="tile__value tnum">{fmtMinutes(view.activeDays ? view.total / view.activeDays : 0)}</strong>
          <span className="tile__sub muted small">作業した{view.activeDays}日の平均</span>
        </div>
        <div className="tile card">
          <span className="tile__label">完了タスク</span>
          <strong className="tile__value tnum">{view.doneInPeriod}</strong>
          <span className="tile__sub muted small">集中セッション {view.sessions}回</span>
        </div>
        <div className="tile card">
          <span className="tile__label">見積もり補正</span>
          <strong className="tile__value tnum">×{factorFor(view.factors, { tags: [] }).toFixed(2)}</strong>
          <span className="tile__sub muted small">{g.samples < MIN_SAMPLES ? `学習中(${g.samples}/${MIN_SAMPLES}件)` : s.autoCorrect ? 'おまかせ配置で使用中' : '使わない設定です'}</span>
        </div>
      </section>

      <section className="card insights__card">
        <h2 className="card__title">日ごとの集中時間</h2>
        {view.total === 0 ? (
          <p className="muted small">この期間の記録はまだありません。作業(ポモドーロの作業、1分以上のタイマー)が終わるたびに記録されます。</p>
        ) : (
          <BarChart
            caption="日ごとの集中時間"
            labelEvery={period === 7 ? 1 : period === 30 ? 5 : 14}
            bars={view.daily.map((d) => ({ key: String(d.day), label: period === 7 ? fmtDay(d.day).replace(/^\d+月/, '') : `${new Date(d.day).getMonth() + 1}/${new Date(d.day).getDate()}`, value: d.min, tip: fmtMinutes(d.min) }))}
          />
        )}
      </section>

      <PetCharts days={view.daily.map((d) => d.day)} period={period} />

      <section className="card insights__card">
        <h2 className="card__title">時間帯ごとの集中</h2>
        {view.total === 0 ? (
          <p className="muted small">記録がたまると、集中しやすい時間帯がわかります。</p>
        ) : (
          <>
            <p className="small">
              いちばん集中しているのは <strong>{view.best}時台</strong> です。
            </p>
            <BarChart
              caption="時間帯ごとの集中時間"
              labelEvery={3}
              bars={view.hourly.map((v, h) => ({
                key: String(h),
                label: `${h}時`,
                value: v,
                tip: fmtMinutes(v),
                muted: h * 60 < s.workHours.fromMin || h * 60 >= s.workHours.toMin,
              }))}
            />
          </>
        )}
        <div className="energy-box">
          <h3 className="small">エネルギーの時間帯(おまかせ配置で使用)</h3>
          <EnergyStrip profile={s.energyProfile} label="いまの設定" />
          {'need' in view.learned && <EnergyLegend />}
          {'need' in view.learned ? (
            <p className="muted small">
              直近4週間で{LEARN_MIN_SESSIONS}回・{LEARN_MIN_DAYS}日以上の記録がたまると、実際に集中している時間帯から提案します(いま{view.learned.need.sessions}回・{view.learned.need.days}日)。
            </p>
          ) : (
            <>
              <EnergyStrip profile={view.learned.profile} label="記録からの提案" />
              <EnergyLegend />
              <button className="btn" onClick={applyLearned} disabled={sameProfile}>
                {sameProfile ? '反映済み' : '提案を設定に反映'}
              </button>
            </>
          )}
        </div>
      </section>

      <section className="card insights__card">
        <h2 className="card__title">見積もりと実績</h2>
        <p className="insights__headline">{headline}</p>
        {view.tagRows.length > 0 && (
          <table className="factor-table">
            <thead>
              <tr>
                <th scope="col">タグ</th>
                <th scope="col">件数</th>
                <th scope="col">実績 ÷ 見積もり</th>
              </tr>
            </thead>
            <tbody>
              {view.tagRows.map(([tag, st]) => (
                <tr key={tag}>
                  <th scope="row">#{tag}</th>
                  <td className="tnum">{st.samples}</td>
                  <td>
                    <span className="ratio">
                      <span className="ratio__track" aria-hidden="true">
                        <span className="ratio__one" />
                        <span className="ratio__dot" style={{ left: `${((st.ratio - 0.8) / 1.2) * 100}%` }} />
                      </span>
                      <span className="tnum">×{st.ratio.toFixed(2)}</span>
                      {st.samples < MIN_SAMPLES && <span className="muted small">(学習中)</span>}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {view.rows.length > 0 && (
          <>
            <h3 className="small muted">最近完了したタスク</h3>
            <ul className="est-list">
              {view.rows.map((r) => (
                <li key={r.task.id}>
                  <span className="est-list__title">{r.task.title}</span>
                  <span className="tnum small">
                    見積もり {fmtMinutes(r.task.estimateMin)} → 実績 {fmtMinutes(r.actualMin)}
                  </span>
                  <span className={`tag tnum ${r.ratio >= 1.3 ? 'tag--over' : r.ratio <= 0.8 ? 'tag--under' : ''}`}>×{r.ratio.toFixed(1)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </main>
  );
}
