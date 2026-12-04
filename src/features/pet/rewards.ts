/**
 * Real rewards bought with coins (P5). Coins are earned from focus (pet.ts: coinsFor) and are
 * recomputed like XP; what was spent is stored (redemptions). The balance can go below 0 when
 * a day already spent from turns into an overtime day: it is shown as it is, never hidden.
 */
import { db } from '../../db/db';
import type { Redemption, Reward } from '../../db/types';
import { newId } from '../../lib/id';

export const MAX_COST = 9999;
export const MAX_REWARD_NAME = 40;

const cleanName = (name: string) => name.trim().slice(0, MAX_REWARD_NAME);
const cleanCost = (cost: number) => Math.round(cost);
export const validCost = (cost: number) => Number.isFinite(cost) && cleanCost(cost) >= 1 && cleanCost(cost) <= MAX_COST;

export async function spentCoins(): Promise<number> {
  let n = 0;
  await db.redemptions.each((r) => (n += r.cost));
  return n;
}

export async function addReward(name: string, cost: number, now = Date.now()): Promise<Reward | null> {
  const n = cleanName(name);
  if (!n || !validCost(cost)) return null;
  const r: Reward = { id: newId(), name: n, cost: cleanCost(cost), order: now };
  await db.rewards.add(r);
  return r;
}

export async function updateReward(id: string, name: string, cost: number): Promise<boolean> {
  const n = cleanName(name);
  if (!n || !validCost(cost)) return false;
  return (await db.rewards.update(id, { name: n, cost: cleanCost(cost) })) > 0;
}

/** Remove a reward (past redemptions keep their copy of the name and cost). */
export async function deleteReward(id: string): Promise<Reward | undefined> {
  return db.transaction('rw', db.rewards, async () => {
    const r = await db.rewards.get(id);
    if (r) await db.rewards.delete(id);
    return r;
  });
}

export async function restoreReward(r: Reward) {
  await db.rewards.put(r);
}

/**
 * Take a reward. `earned` is the coins earned so far (computed from the records); the spent total
 * is read inside the transaction, so a double click or a second tab can never spend twice.
 */
export async function redeem(rewardId: string, earned: number, now = Date.now()): Promise<Redemption | null> {
  return db.transaction('rw', [db.rewards, db.redemptions], async () => {
    const r = await db.rewards.get(rewardId);
    if (!r) return null;
    let spent = 0;
    await db.redemptions.each((x) => (spent += x.cost));
    if (earned - spent < r.cost) return null;
    const red: Redemption = { id: newId(), rewardId: r.id, name: r.name, cost: r.cost, at: now };
    await db.redemptions.add(red);
    return red;
  });
}

export async function undoRedeem(id: string) {
  await db.redemptions.delete(id);
}
