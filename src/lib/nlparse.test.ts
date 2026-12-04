import { describe, expect, it } from 'vitest';
import { parseQuickInput as p, timeTokenToMinutes } from './nlparse';

describe('parseQuickInput', () => {
  it('meeting with time, duration, tag and hard flag', () => {
    const r = p('会議 15時 30分 #仕事 !固定');
    expect(r).toMatchObject({ title: '会議', startMin: 900, durationMin: 30, tags: ['仕事'], hard: true });
  });

  it('15時30分 is a time, not a duration', () => {
    const r = p('歯医者 15時30分');
    expect(r.startMin).toBe(930);
    expect(r.durationMin).toBeUndefined();
    expect(r.title).toBe('歯医者');
  });

  it('1時間 is a duration, not a time', () => {
    const r = p('読書 1時間30分');
    expect(r.startMin).toBeUndefined();
    expect(r.durationMin).toBe(90);
  });

  it('task with estimate and importance', () => {
    const r = p('資料作成 45分 #仕事 !高');
    expect(r).toMatchObject({ title: '資料作成', durationMin: 45, importance: 3 });
  });

  it('tomorrow + range', () => {
    const r = p('明日 10:00-11:30 レビュー');
    expect(r).toMatchObject({ dayOffset: 1, startMin: 600, endMin: 690, title: 'レビュー' });
  });

  it('pm range inherits pm', () => {
    const r = p('午後1時〜3時 打ち合わせ');
    expect(r.startMin).toBe(780);
    expect(r.endMin).toBe(900);
  });

  it('から and 半', () => {
    const r = p('ランチ 12時半から 45分');
    expect(r).toMatchObject({ startMin: 750, durationMin: 45, title: 'ランチ' });
  });

  it('english', () => {
    const r = p('standup 9:30am 15m tomorrow');
    expect(r).toMatchObject({ title: 'standup', startMin: 570, durationMin: 15, dayOffset: 1 });
    expect(p('gym 6pm 1h')).toMatchObject({ startMin: 1080, durationMin: 60 });
  });

  it('full-width digits and explicit date', () => {
    const r = p('提出 １２月２４日 ９：００');
    expect(r).toMatchObject({ title: '提出', date: { month: 12, day: 24 }, startMin: 540 });
  });

  it('duration only', () => {
    expect(p('5分')).toMatchObject({ title: '', durationMin: 5 });
  });

  it('plain title untouched', () => {
    expect(p('第2章を読む')).toMatchObject({ title: '第2章を読む' });
  });

  it('rejects invalid times', () => {
    expect(timeTokenToMinutes('25:00')).toBeUndefined();
    expect(timeTokenToMinutes('午前12時')).toBe(0);
    expect(timeTokenToMinutes('13pm')).toBeUndefined();
  });

  it('invalid tokens stay in the title instead of vanishing', () => {
    const a = p('締切 25:00');
    expect(a.title).toBe('締切 25:00');
    expect(a.startMin).toBeUndefined();
    const b = p('休憩 0分');
    expect(b.title).toBe('休憩 0分');
    expect(b.durationMin).toBeUndefined();
    const c = p('提出 2/30');
    expect(c.title).toBe('提出 2/30');
    expect(c.date).toBeUndefined();
  });

  it('full dates with year', () => {
    expect(p('旅行 2026/12/24')).toMatchObject({ title: '旅行', date: { year: 2026, month: 12, day: 24 } });
    expect(p('旅行 2027年1月5日')).toMatchObject({ title: '旅行', date: { year: 2027, month: 1, day: 5 } });
  });

  it('overnight range ends next day', () => {
    expect(p('夜勤 23:00-1:00')).toMatchObject({ startMin: 1380, endMin: 1500 });
  });
});

describe('tags', () => {
  it('drops duplicates', () => {
    expect(p('資料 #仕事 #仕事').tags).toEqual(['仕事']);
  });
});
