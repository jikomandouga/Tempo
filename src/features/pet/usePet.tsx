/**
 * The pet's state for the whole app (DESIGN.md 3.6), computed once at the root:
 * records since birth + live timers → computePet, refreshed every minute and on every change.
 * Also sets the birthday and announces a new stage (once, in one tab).
 */
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { claimBadges, ensurePetBorn, markStageSeen, normalizeSettings } from '../../db/settings';
import type { PetSettings, PetSkin, PlaySession, Timer } from '../../db/types';
import { toast } from '../../store/toast';
import { useUI } from '../../store/ui';
import { dayStart, MIN } from '../../lib/time';
import { computePet, type PetState, petName, shownSkin, STAGES, tally } from './pet';
import { type Badge, badgesFor } from './badges';
import { bornMs, readPetRecords } from './data';
import { useGameDetect } from './detect';
import { type DetectedGame, livePlays, useDetect } from './detectStore';

export interface PetView {
  settings: PetSettings;
  name: string;
  state: PetState;
  /** Today's game records, newest first. */
  playsToday: PlaySession[];
  /** The open game timer, if any. */
  playing?: Timer;
  /** Game time left today in ms (negative: over), counting the open game timer and a detected game. */
  leftMs: number;
  /** The PC game Tempo Watch sees running now. */
  detected: DetectedGame | null;
  /** The look to draw (the chosen skin, or the default while it is locked). */
  skin: PetSkin;
  badges: Badge[];
}

const PetCtx = createContext<PetView | null>(null);

/** null while loading, when the pet is turned off, or outside the provider. */
export const usePet = () => useContext(PetCtx);

/** A clock that changes once a minute (XP and game time are counted in whole minutes). */
function useMinute(): number {
  const [m, setM] = useState(() => Math.floor(Date.now() / MIN));
  useEffect(() => {
    const tick = () => setM(Math.floor(Date.now() / MIN));
    const h = setInterval(tick, 5_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(h);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  return m;
}

export function PetProvider({ children }: { children: ReactNode }) {
  // null until the stored settings are read: no flash of a pet the user turned off.
  const row = useLiveQuery(() => db.settings.get('app'), [], null);
  const settings = row === null ? null : normalizeSettings(row);
  const pet = settings?.pet;
  const minute = useMinute();
  const now = minute * MIN;
  const from = pet ? bornMs(pet, now) : null;
  const records = useLiveQuery(() => (from == null ? null : readPetRecords(from)), [from], null);
  const workDays = settings?.workHours.days;
  const key = JSON.stringify([pet, workDays]);
  useGameDetect(!!pet?.enabled && !!pet.detect);
  const detected = useDetect((s) => (s.conn === 'ok' ? s.playing : null));

  const view = useMemo((): PetView | null => {
    if (!pet || !workDays || !records || !pet.enabled) return null;
    const usage = tally(records.sessions, records.plays, records.timers, now, livePlays(records.plays, detected));
    const state = computePet(pet, workDays, usage, now);
    const d0 = dayStart(now);
    const playing = records.timers.find((t) => t.purpose === 'play' && t.state !== 'done');
    return {
      settings: pet,
      name: petName(pet),
      state,
      playsToday: records.plays.filter((p) => p.start >= d0).sort((a, b) => b.start - a.start),
      playing,
      // `usage` already counts the open game timer's live time.
      leftMs: state.today.allowanceMin * MIN - (usage.get(state.today.key)?.playMs ?? 0),
      detected,
      skin: shownSkin(pet.skin, state.stage),
      badges: badgesFor(state),
    };
    // `key` stands for pet + workDays (new objects on every settings read).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [records, key, now, detected]);

  // Born the first day the pet is on.
  useEffect(() => {
    if (pet?.enabled && !pet.born) void ensurePetBorn();
  }, [pet?.enabled, pet?.born]);

  // A new stage: celebrate once (markStageSeen lets only one tab win).
  const reached = view?.state.reached ?? 0;
  const seen = pet?.seenStage ?? 0;
  useEffect(() => {
    if (!view || reached <= seen) return;
    const hatched = seen === 0;
    const unnamed = !view.settings.name;
    void markStageSeen(reached).then((first) => {
      if (!first) return;
      toast({
        message: hatched && unnamed ? '🎉 たまごがかえりました!名前をつけてあげましょう' : `🎉 ${view.name}が「${STAGES[reached].name}」に成長しました`,
        tone: 'success',
        key: 'pet',
        ttl: 15_000,
        action: { label: hatched && unnamed ? '名前をつける' : '見に行く', run: () => useUI.getState().setPetOpen(true) },
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reached, seen]);

  // New badges: one toast for all of them (claimBadges lets only one tab win). Its own key, so it
  // never replaces a stage toast shown at the same time.
  const earnedIds = view ? view.badges.filter((b) => b.earned).map((b) => b.id).join(',') : '';
  const seenBadges = pet?.seenBadges.join(',') ?? '';
  useEffect(() => {
    if (!view) return;
    const fresh = view.badges.filter((b) => b.earned && !view.settings.seenBadges.includes(b.id));
    if (!fresh.length) return;
    void claimBadges(fresh.map((b) => b.id)).then((ids) => {
      const got = fresh.filter((b) => ids.includes(b.id));
      if (!got.length) return;
      toast({
        message: got.length === 1 ? `${got[0].icon} バッジ「${got[0].name}」をもらいました` : `🎖️ バッジを${got.length}個もらいました(${got.map((b) => b.name).join('、')})`,
        tone: 'success',
        key: 'badge',
        ttl: 12_000,
        action: { label: '見に行く', run: () => useUI.getState().setPetOpen(true) },
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [earnedIds, seenBadges]);

  return <PetCtx.Provider value={view}>{children}</PetCtx.Provider>;
}
