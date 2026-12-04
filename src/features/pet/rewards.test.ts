import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../db/db';
import { buildBackup, restoreBackup, validateBackup, type Backup } from '../../db/backup';
import { claimBadges, getSettings, normalizeSettings } from '../../db/settings';
import { addReward, deleteReward, redeem, restoreReward, spentCoins, undoRedeem, updateReward } from './rewards';

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('real rewards', () => {
  it('checks names and costs', async () => {
    expect(await addReward('  ', 10)).toBeNull();
    expect(await addReward('ケーキ', 0)).toBeNull();
    expect(await addReward('ケーキ', 10000)).toBeNull();
    const r = (await addReward('  ケーキ  ', 30.4))!;
    expect(r).toMatchObject({ name: 'ケーキ', cost: 30 });
    expect(await updateReward(r.id, '映画', 0)).toBe(false);
    expect(await updateReward(r.id, '映画', 80)).toBe(true);
    expect(await db.rewards.get(r.id)).toMatchObject({ name: '映画', cost: 80 });
  });

  it('spends only what was earned, once, even when clicked twice', async () => {
    const r = (await addReward('ケーキ', 30))!;
    expect(await redeem(r.id, 29)).toBeNull();
    const both = await Promise.all([redeem(r.id, 50), redeem(r.id, 50)]);
    expect(both.filter(Boolean)).toHaveLength(1);
    expect(await spentCoins()).toBe(30);
    await undoRedeem(both.find(Boolean)!.id);
    expect(await spentCoins()).toBe(0);
  });

  it('a deleted reward comes back with undo; past redemptions keep their copy', async () => {
    const r = (await addReward('ケーキ', 10))!;
    const red = (await redeem(r.id, 10))!;
    const gone = (await deleteReward(r.id))!;
    expect(await db.rewards.count()).toBe(0);
    expect((await db.redemptions.get(red.id))?.name).toBe('ケーキ');
    await restoreReward(gone);
    expect(await db.rewards.get(r.id)).toEqual(r);
  });

  it('round-trips through a backup; older backups have none', async () => {
    const r = (await addReward('ケーキ', 10))!;
    await redeem(r.id, 10);
    const b = await buildBackup();
    await Promise.all(db.tables.map((t) => t.clear()));
    await restoreBackup(validateBackup(JSON.parse(JSON.stringify(b))) as Backup);
    expect(await db.rewards.count()).toBe(1);
    expect(await spentCoins()).toBe(10);
    const old = JSON.parse(JSON.stringify(b));
    delete old.tables.rewards;
    delete old.tables.redemptions;
    expect((validateBackup(old) as Backup).tables.rewards).toEqual([]);
    old.tables.rewards = [{ id: 'x', name: 'ケーキ', cost: 1.5, order: 0 }];
    expect(validateBackup(old)).toMatch(/rewards/);
  });
});

describe('pet settings (P5)', () => {
  it('keeps a known skin and a clean badge list', () => {
    const n = (pet: object) => normalizeSettings({ pet: pet as never }).pet;
    expect(n({ skin: 'mint' }).skin).toBe('mint');
    expect(n({ skin: 'rainbow' }).skin).toBe('default');
    expect(n({ seenBadges: ['a', 'a', 3, 'b'] }).seenBadges).toEqual(['a', 'b']);
    expect(n({}).seenBadges).toEqual([]);
  });

  it('claimBadges returns only the badges this call announced', async () => {
    expect(await claimBadges(['a', 'b'])).toEqual(['a', 'b']);
    expect(await claimBadges(['b', 'c'])).toEqual(['c']);
    expect((await getSettings()).pet.seenBadges).toEqual(['a', 'b', 'c']);
  });
});
