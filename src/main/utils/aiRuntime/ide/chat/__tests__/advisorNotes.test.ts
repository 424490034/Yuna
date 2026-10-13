/**
 * advisorNotes 测试：原子取出/清空、指纹去重、blocker 优先截断、线程隔离、格式化。
 */
import {
  ADVISOR_PENDING_MAX,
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

  it('format 包裹标记', () => {
    expect(formatAdvisorNotesMessage([{ severity: 'concern', text: 'x' }])).toBe(
      '<advisor-notes>\nconcern: x\n</advisor-notes>',
    );
  });
});
