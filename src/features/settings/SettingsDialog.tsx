import { useEffect, useRef, useState } from 'react';
import { updatePet, updateSettings, useSettings } from '../../db/settings';
import { DEFAULT_PET_NAMES, KIND_LABEL, PENALTY_RATE, PET_KINDS } from '../pet/pet';
import { useDetect } from '../pet/detectStore';
import type { Settings } from '../../db/types';
import { notifyPermission, requestNotifyPermission } from '../../adapters/notify';
import { playAlarm, setVolume, unlockAudio } from '../../adapters/audio';
import { Icon } from '../../design/Icon';
import { useModalDialog } from '../../design/useModalDialog';
import { NumInput } from '../../design/NumInput';
import { Seg } from '../../design/Seg';
import { isStandalone, promptInstall, useCanInstall } from '../../adapters/install';
import { useUI } from '../../store/ui';
import { fmtClock, fmtDay } from '../../lib/time';
import { applyRestore, downloadBackup, exportCalendar, importCalendarFile, readBackupFile } from '../data/dataActions';


function InstallRow() {
  const canInstall = useCanInstall();
  if (isStandalone()) return <p className="small muted">✓ アプリとしてインストール済みです。</p>;
  if (canInstall) {
    return (
      <button type="button" className="btn" onClick={() => void promptInstall()}>
        <Icon name="download" size={14} /> アプリとしてインストール
      </button>
    );
  }
  return <p className="small muted">インストールはブラウザのメニュー(「アプリ」→「このサイトをアプリとしてインストール」など)から行えます。</p>;
}

/** Whether Tempo Watch answers, and what it sees (DESIGN.md 3.6). */
function WatchStatus() {
  const conn = useDetect((s) => s.conn);
  const playing = useDetect((s) => s.playing);
  if (conn === 'off') return null;
  if (conn === 'checking') return <p className="note small" role="status">Tempo Watch を確認しています…</p>;
  if (conn === 'ok')
    return (
      <p className="ok small" role="status">
        ✓ Tempo Watch とつながっています{playing ? `(プレイ中:${playing.name})` : '(ゲームは起動していません)'}
      </p>
    );
  return (
    <div className="note small" role="status">
      <p className="warn">⚠ Tempo Watch が見つかりません。</p>
      <p>この PC に Tempo Watch(ゲームの起動を見守る小さなアプリ)を入れてください。Windows の起動時に自動で動き、外部には何も送りません。</p>
      <WatchInstall />
    </div>
  );
}

/** TempoWatch.exe is built next to the published app (GitHub Pages); a dev server has only the npm way. */
const WATCH_EXE = import.meta.env.PROD ? `${import.meta.env.BASE_URL}TempoWatch.exe` : null;

function WatchInstall() {
  if (!WATCH_EXE) return <p>開発中は、Tempo のフォルダで <code>npm run watch:install</code> を実行します。</p>;
  if (!/Windows/.test(navigator.userAgent)) return <p>Tempo Watch は Windows 用です。Windows の PC でこの画面を開くと、ダウンロードできます。</p>;
  return (
    <>
      <a className="btn btn--primary watch-dl" href={WATCH_EXE} download="TempoWatch.exe">
        Tempo Watch をダウンロード(Windows)
      </a>
      <ol className="watch-steps">
        <li>ダウンロードした TempoWatch.exe をダブルクリックします(ブラウザに「一般的にダウンロードされていません」と出たら「保存」を選びます)。</li>
        <li>「Windows によって PC が保護されました」と出たら、「詳細情報」→「実行」を押します。</li>
        <li>黒い画面に「✓ Tempo Watch を入れて、起動しました」と出たら完了です。この画面が自動で「つながっています」に変わります。</li>
      </ol>
    </>
  );
}

type Pending = Extract<Awaited<ReturnType<typeof readBackupFile>>, { backup: unknown }>;

/** The pet's name: saved on Enter or when leaving the field (empty = the default name). */
function PetNameField({ name, placeholder }: { name: string; placeholder: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft.trim() !== name) void updatePet({ name: draft.trim() });
    setDraft(null);
  };
  return (
    <label className="num-field">
      <span>名前</span>
      <input
        className="input"
        maxLength={20}
        placeholder={placeholder}
        value={draft ?? name}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) commit();
        }}
      />
    </label>
  );
}

function DataSection({ lastBackupAt, open }: { lastBackupAt?: number; open: boolean }) {
  const icsRef = useRef<HTMLInputElement>(null);
  const jsonRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const closeSettings = useUI((s) => s.setSettings);
  // The dialog stays mounted: a closed-and-reopened dialog starts without old messages or a
  // half-confirmed restore.
  useEffect(() => {
    if (!open) {
      setPending(null);
      setError(null);
      setStatus(null);
    }
  }, [open]);
  // This dialog is modal (top layer, rest of the page inert), so toasts behind it can't be
  // seen or clicked: results are shown inline, and actions with an undo toast close the dialog.
  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <h3>データ</h3>
      <div className="field">
        <span>カレンダー(.ics)</span>
        <span className="btn-row">
          <button className="btn" disabled={busy} onClick={() => run(async () => setStatus(await exportCalendar()))}>
            <Icon name="download" size={14} /> 書き出す
          </button>
          <button className="btn" disabled={busy} onClick={() => icsRef.current?.click()}>
            <Icon name="upload" size={14} /> 読み込む
          </button>
          <input
            ref={icsRef}
            type="file"
            accept=".ics,text/calendar"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f)
                void run(async () => {
                  const r = await importCalendarFile(f);
                  if ('error' in r) setError(r.error);
                  else closeSettings(false);
                });
            }}
          />
        </span>
      </div>
      <p className="muted small">Googleカレンダーなどの予定を読み込むと、固定の予定として入ります。同じファイルを読み込み直すと、重複せずに更新されます。</p>
      <div className="field">
        <span>バックアップ(.json)</span>
        <span className="btn-row">
          <button className="btn" disabled={busy} onClick={() => run(async () => setStatus(await downloadBackup()))}>
            <Icon name="download" size={14} /> 保存
          </button>
          <button className="btn" disabled={busy} onClick={() => jsonRef.current?.click()}>
            <Icon name="upload" size={14} /> 復元…
          </button>
          <input
            ref={jsonRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              const r = await readBackupFile(f);
              if ('error' in r) {
                setError(r.error ?? null);
                setPending(null);
              } else {
                setError(null);
                setPending(r);
              }
            }}
          />
        </span>
      </div>
      <p className="muted small">{lastBackupAt ? `最後のバックアップ:${fmtDay(lastBackupAt)} ${fmtClock(lastBackupAt)}` : 'まだバックアップを保存していません。'}</p>
      {error && (
        <p className="warn small" role="alert">
          ⚠ {error}
        </p>
      )}
      <p className="ok small" role="status">
        {status ? `✓ ${status}` : ''}
      </p>
      {pending && (
        <div className="confirm" role="alertdialog" aria-labelledby="restore-title" aria-describedby="restore-desc">
          <strong id="restore-title">このバックアップで置き換えますか?</strong>
          <p id="restore-desc" className="small">
            {pending.backup.exportedAt ? `${fmtDay(pending.backup.exportedAt)} ${fmtClock(pending.backup.exportedAt)} 時点:` : ''}
            タスク{pending.summary.tasks}件・予定{pending.summary.blocks}件・繰り返し{pending.summary.recurrences}件・記録{pending.summary.sessions}件・保存したタイマー{pending.summary.presets}件{pending.summary.plays > 0 && `・ゲーム記録${pending.summary.plays}件`}{pending.summary.rewards > 0 && `・ごほうび${pending.summary.rewards}件`}{pending.summary.redemptions > 0 && `・交換の記録${pending.summary.redemptions}件`}。
            <br />
            <strong>今のデータはすべて置き換わり、元に戻せません。</strong>必要なら先に「保存」で今のデータを残してください。
          </p>
          <span className="btn-row">
            <button
              className="btn btn--danger"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await applyRestore(pending.backup);
                  setPending(null);
                  closeSettings(false);
                })
              }
            >
              置き換える
            </button>
            <button className="btn" disabled={busy} onClick={() => run(async () => setStatus(await downloadBackup()))}>
              先に今のデータを保存
            </button>
            <button className="btn btn--ghost" onClick={() => setPending(null)} autoFocus>
              やめる
            </button>
          </span>
        </div>
      )}
    </section>
  );
}

const toHHMM =(m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const fromHHMM = (s: string) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

export function SettingsDialog() {
  const open = useUI((s) => s.settingsOpen);
  const setOpen = useUI((s) => s.setSettings);
  const s = useSettings();
  const ref = useRef<HTMLDialogElement>(null);
  const [perm, setPerm] = useState(notifyPermission());
  // Permission may change elsewhere (first-timer prompt, browser UI) while this stays mounted.
  useEffect(() => {
    if (open) setPerm(notifyPermission());
  }, [open]);

  useModalDialog(ref, open);

  const pomo = (patch: Partial<Settings['pomodoro']>) => updateSettings({ pomodoro: { ...s.pomodoro, ...patch } });

  return (
    <dialog ref={ref} className="settings glass" onClose={() => setOpen(false)} aria-label="設定">
      <header className="settings__head">
        <h2>設定</h2>
        <button className="btn btn--ghost btn--icon" onClick={() => setOpen(false)} aria-label="閉じる">
          <Icon name="close" />
        </button>
      </header>

      <section>
        <h3>表示</h3>
        <div className="field">
          <span>テーマ</span>
          <Seg label="テーマ" value={s.theme} onChange={(theme) => updateSettings({ theme })} options={[['system', 'システム'], ['light', 'ライト'], ['dark', 'ダーク']]} />
        </div>
        <div className="field">
          <span>密度</span>
          <Seg label="密度" value={s.density} onChange={(density) => updateSettings({ density })} options={[['normal', '標準'], ['compact', 'コンパクト']]} />
        </div>
        <div className="field">
          <span>アニメーション</span>
          <Seg
            label="アニメーション"
            value={s.reducedMotion}
            onChange={(reducedMotion) => updateSettings({ reducedMotion })}
            options={[['system', 'システム'], ['off', 'あり'], ['on', '減らす']]}
          />
        </div>
      </section>

      <section>
        <h3>ポモドーロ</h3>
        <div className="grid4">
          {(
            [
              ['workMin', '作業(分)'],
              ['shortMin', '短い休憩'],
              ['longMin', '長い休憩'],
              ['setsBeforeLong', 'セット数'],
            ] as const
          ).map(([k, l]) => (
            <label key={k} className="num-field">
              <span>{l}</span>
              <NumInput className="input tnum" min={1} max={k === 'setsBeforeLong' ? 12 : 240} value={s.pomodoro[k]} onCommit={(v) => void pomo({ [k]: v })} />
            </label>
          ))}
        </div>
        <label className="check-field">
          <input type="checkbox" checked={s.pomodoro.autoAdvance} onChange={(e) => pomo({ autoAdvance: e.target.checked })} />
          次のステップへ自動で進む
        </label>
      </section>

      <section>
        <h3>ペットとゲーム時間</h3>
        <label className="check-field">
          <input type="checkbox" checked={s.pet.enabled} onChange={(e) => void updatePet({ enabled: e.target.checked })} />
          ペットを育てる(集中するとXPがたまり、ゲームのしすぎで減ります)
        </label>
        {s.pet.enabled && (
          <>
            <div className="field">
              <span>見た目</span>
              <Seg label="見た目" value={s.pet.kind} onChange={(kind) => void updatePet({ kind })} options={PET_KINDS.map((k) => [k, KIND_LABEL[k]])} />
            </div>
            <PetNameField name={s.pet.name} placeholder={DEFAULT_PET_NAMES[s.pet.kind]} />
            <div className="grid4">
              <label className="num-field">
                <span>集中の目標(分/日)</span>
                <NumInput className="input tnum" min={10} max={720} value={s.pet.goalMin} onCommit={(v) => void updatePet({ goalMin: v })} />
              </label>
              <label className="num-field">
                <span>ゲームの上限(分/日)</span>
                <NumInput className="input tnum" min={0} max={720} value={s.pet.budgetMin} onCommit={(v) => void updatePet({ budgetMin: v })} />
              </label>
            </div>
            <label className="check-field">
              <input type="checkbox" checked={s.pet.earn} onChange={(e) => void updatePet({ earn: e.target.checked })} />
              集中1時間ごとに、その日のゲームの上限を +10分(最大 +60分)
            </label>
            <div className="field">
              <span>罰の強さ</span>
              <Seg
                label="罰の強さ"
                value={s.pet.penalty}
                onChange={(penalty) => void updatePet({ penalty })}
                options={[
                  ['gentle', 'やさしい'],
                  ['normal', 'ふつう'],
                  ['strict', 'きびしい'],
                ]}
              />
            </div>
            <p className="note small">上限を超えたゲーム1分ごとに {PENALTY_RATE[s.pet.penalty]} XP 減ります。ゲーム時間は 🎮 タイマーか、ペットの画面から記録します。</p>
            <label className="check-field">
              <input type="checkbox" checked={s.pet.detect} onChange={(e) => void updatePet({ detect: e.target.checked })} />
              PC のゲームを自動で検出する(Steam・Epic・GOG など。Tempo Watch が必要)
            </label>
            {s.pet.detect && <WatchStatus />}
          </>
        )}
      </section>

      <section>
        <h3>通知と音</h3>
        <div className="field">
          <span>音量</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={s.volume}
            aria-label="アラーム音量"
            onChange={(e) => {
              const v = Number(e.target.value);
              setVolume(v);
              void updateSettings({ volume: v });
            }}
          />
          <button
            className="btn"
            onClick={() => {
              unlockAudio();
              playAlarm('end');
            }}
          >
            <Icon name="sound" size={14} /> テスト
          </button>
        </div>
        <div className="field">
          <span>OS通知</span>
          {perm === 'granted' ? (
            <span className="ok">許可済み</span>
          ) : perm === 'denied' ? (
            <span className="muted small">ブロックされています(ブラウザのサイト設定から変更できます)</span>
          ) : perm === 'unsupported' ? (
            <span className="muted small">このブラウザは未対応です</span>
          ) : (
            <button className="btn" onClick={async () => setPerm(await requestNotifyPermission())}>
              通知を許可
            </button>
          )}
        </div>
        <fieldset className="plain-fieldset">
          <legend className="small muted">リマインダー(Focus中は「5分前」系を控えます)</legend>
          <label className="check-field">
            <input type="checkbox" checked={s.reminders.timer5} onChange={(e) => updateSettings({ reminders: { ...s.reminders, timer5: e.target.checked } })} />
            タイマーの残り5分を知らせる(15分以上の作業)
          </label>
          <label className="check-field">
            <input type="checkbox" checked={s.reminders.blockSoon} onChange={(e) => updateSettings({ reminders: { ...s.reminders, blockSoon: e.target.checked } })} />
            予定の5分前に知らせる
          </label>
          <label className="check-field">
            <input type="checkbox" checked={s.reminders.hardStart} onChange={(e) => updateSettings({ reminders: { ...s.reminders, hardStart: e.target.checked } })} />
            固定の予定が始まったらOS通知で知らせる
          </label>
        </fieldset>
        <div className="field">
          <label className="check-field">
            <input
              type="checkbox"
              checked={!!s.quietHours}
              onChange={(e) => updateSettings({ quietHours: e.target.checked ? { fromMin: 22 * 60, toMin: 7 * 60 } : undefined })}
            />
            おやすみ時間(リマインダーを鳴らさない)
          </label>
          {s.quietHours && (
            <span className="time-range">
              <input
                className="input tnum"
                type="time"
                step={900}
                aria-label="おやすみ時間の開始"
                value={toHHMM(s.quietHours.fromMin)}
                onChange={(e) => {
                  const v = fromHHMM(e.target.value);
                  if (v != null && s.quietHours) void updateSettings({ quietHours: { ...s.quietHours, fromMin: v } });
                }}
              />
              〜
              <input
                className="input tnum"
                type="time"
                step={900}
                aria-label="おやすみ時間の終了"
                value={toHHMM(s.quietHours.toMin)}
                onChange={(e) => {
                  const v = fromHHMM(e.target.value);
                  if (v != null && s.quietHours) void updateSettings({ quietHours: { ...s.quietHours, toMin: v } });
                }}
              />
            </span>
          )}
        </div>
        <label className="num-field">
          <span>操作がない時間をたずねる(分・0でオフ)</span>
          <NumInput
            className="input tnum"
            min={0}
            max={120}
            value={s.idleMin}
            onCommit={(v) => void updateSettings({ idleMin: v })}
          />
        </label>
        <p className="note small">
          ⚠ Webアプリのため、<strong>タブやブラウザを閉じるとアラームは鳴りません</strong>。アプリとしてインストールするか、タブをピン留めしてお使いください。
        </p>
        <InstallRow />
      </section>

      <section>
        <h3>おまかせ配置</h3>
        <p className="muted small">自動配置は、この時間帯と曜日の空き時間だけを使います。</p>
        <div className="field">
          <span>作業時間</span>
          <span className="time-range">
            <input
              className="input tnum"
              type="time"
              step={900}
              aria-label="作業の開始時刻"
              value={toHHMM(s.workHours.fromMin)}
              onChange={(e) => {
                const v = fromHHMM(e.target.value);
                if (v != null && v < s.workHours.toMin) void updateSettings({ workHours: { ...s.workHours, fromMin: v } });
              }}
            />
            〜
            <input
              className="input tnum"
              type="time"
              step={900}
              aria-label="作業の終了時刻"
              value={toHHMM(s.workHours.toMin)}
              onChange={(e) => {
                const v = fromHHMM(e.target.value);
                if (v != null && v > s.workHours.fromMin) void updateSettings({ workHours: { ...s.workHours, toMin: v } });
              }}
            />
          </span>
        </div>
        <div className="field">
          <span>曜日</span>
          <div className="seg" role="group" aria-label="作業する曜日">
            {[1, 2, 3, 4, 5, 6, 0].map((d) => {
              const on = s.workHours.days.includes(d);
              return (
                <button
                  key={d}
                  className={`seg__opt ${on ? 'is-on' : ''}`}
                  aria-pressed={on}
                  onClick={() => {
                    const days = on ? s.workHours.days.filter((x) => x !== d) : [...s.workHours.days, d];
                    if (days.length) void updateSettings({ workHours: { ...s.workHours, days } });
                  }}
                >
                  {'日月火水木金土'[d]}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <section>
        <h3>見積もり補正</h3>
        <label className="check-field">
          <input type="checkbox" checked={s.autoCorrect} onChange={(e) => updateSettings({ autoCorrect: e.target.checked })} />
          おまかせ配置で、実績から学んだ補正係数を使う(Insightsで確認できます)
        </label>
      </section>

      <DataSection lastBackupAt={s.lastBackupAt} open={open} />

      <section>
        <h3>1日の始まり</h3>
        <label className="num-field">
          <span>タイムラインを開く時刻(過去・未来の日)</span>
          <NumInput className="input tnum" min={0} max={23} value={s.dayStartHour} onCommit={(v) => void updateSettings({ dayStartHour: v })} />
        </label>
      </section>
    </dialog>
  );
}
