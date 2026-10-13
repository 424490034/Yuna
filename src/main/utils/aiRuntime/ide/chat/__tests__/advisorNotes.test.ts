/**
 * advisorNotes 测试：原子取出/清空、指纹去重、blocker 优先截断、线程隔离、格式化。
 */
import { fingerprintAdvisorNote } from '../advisorCore';
import {
  ADVISOR_PENDING_MAX,
  advisorSeenFingerprints,
  clearAdvisorNotes,
  formatAdvisorNotesMessage,
  pushAdvisorNotes,
  takeAdvisorNotes,
} from '../advisorNotes';

describe('advisorNotes', () => {
  it('push 后 take 原子取出并清空', () => {
    pushAdvisorNotes('t1', [{ severity: 'concern', text: 'a' }]);
    expect(takeAdvisorNotes('t1')).toEqual([{ severity: 'concern', text: 'a' }]);
    expect(takeAdvisorNotes('t1')).toEqual([]);
  });

  it('同线程按正文指纹去重', () => {
    pushAdvisorNotes('t2', [{ severity: 'nit', text: 'Same Text' }]);
    pushAdvisorNotes('t2', [{ severity: 'nit', text: 'same   text' }]);
    expect(takeAdvisorNotes('t2')).toHaveLength(1);
  });

  it('超限截断且 blocker 优先保留', () => {
    const notes = Array.from({ length: 12 }, (_, index) => ({
      severity: index === 0 ? ('blocker' as const) : ('nit' as const),
      text: `n${index}`,
    }));
    pushAdvisorNotes('t3', notes);
    const got = takeAdvisorNotes('t3');
    expect(got).toHaveLength(ADVISOR_PENDING_MAX);
    expect(got.some((note) => note.severity === 'blocker')).toBe(true);
  });

  it('线程隔离', () => {
    pushAdvisorNotes('a', [{ severity: 'nit', text: 'a' }]);
    pushAdvisorNotes('b', [{ severity: 'nit', text: 'b' }]);
    expect(takeAdvisorNotes('a')).toEqual([{ severity: 'nit', text: 'a' }]);
    expect(takeAdvisorNotes('b')).toEqual([{ severity: 'nit', text: 'b' }]);
  });

  it('跨轮去重：消费后同文本不再重复入缓冲，且登记已见指纹', () => {
    pushAdvisorNotes('s1', [{ severity: 'concern', text: '重复项' }]);
    takeAdvisorNotes('s1');
    pushAdvisorNotes('s1', [{ severity: 'concern', text: '重复项' }]);
    expect(takeAdvisorNotes('s1')).toEqual([]);
    expect(advisorSeenFingerprints('s1').has(fingerprintAdvisorNote('重复项'))).toBe(true);
  });

  it('blocker 不受待投递上限约束（保留全部 blocker + 最近非 blocker）', () => {
    const notes = [
      { severity: 'blocker' as const, text: 'b1' },
      { severity: 'blocker' as const, text: 'b2' },
      ...Array.from({ length: 10 }, (_, index) => ({ severity: 'nit' as const, text: `n${index}` })),
    ];
    pushAdvisorNotes('s2', notes);
    const got = takeAdvisorNotes('s2');
    expect(got.filter((note) => note.severity === 'blocker')).toHaveLength(2);
    expect(got).toHaveLength(ADVISOR_PENDING_MAX);
  });

  it('clearAdvisorNotes 清空缓冲与已见指纹', () => {
    pushAdvisorNotes('s3', [{ severity: 'nit', text: 'x' }]);
    clearAdvisorNotes('s3');
    expect(takeAdvisorNotes('s3')).toEqual([]);
    expect(advisorSeenFingerprints('s3').size).toBe(0);
  });

  it('format 包裹标记', () => {
    expect(formatAdvisorNotesMessage([{ severity: 'concern', text: 'x' }])).toBe(
      '<advisor-notes>\nconcern: x\n</advisor-notes>',
    );
  });
});
