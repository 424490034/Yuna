// info 调度聚合摘要单测：状态计数、等待/执行耗时汇总与按线程取出清空
import type { ToolScheduleSample } from '../toolScheduleTraceCore';
import {
  formatToolScheduleSummary,
  summarizeToolSchedules,
} from '../toolScheduleSummaryCore';
import {
  drainToolScheduleSummary,
  recordToolScheduleSample,
} from '../toolScheduleSummaryStore';

/** 构造最小调度样本 */
function sample(overrides: Partial<ToolScheduleSample>): ToolScheduleSample {
  return {
    name: 'write_file',
    seq: 0,
    effect: 'write',
    fileKeyCount: 1,
    waitedFor: [],
    waitedMs: 0,
    execMs: 0,
    status: 'completed',
    ...overrides,
  };
}

describe('summarizeToolSchedules', () => {
  it('空样本返回 undefined', () => {
    expect(summarizeToolSchedules([])).toBeUndefined();
  });

  it('汇总状态数、等待调用数与耗时', () => {
    const summary = summarizeToolSchedules([
      sample({ seq: 0, waitedFor: [], waitedMs: 0, execMs: 10 }),
      sample({ seq: 1, waitedFor: ['write_file'], waitedMs: 12, execMs: 30, status: 'failed' }),
      sample({ seq: 2, waitedFor: [], waitedMs: 0, execMs: 0, status: 'skipped' }),
      sample({ seq: 3, waitedFor: ['write_file'], waitedMs: 5, execMs: 7 }),
    ]);
    expect(summary).toEqual({
      calls: 4,
      completed: 2,
      failed: 1,
      skipped: 1,
      waitedCalls: 2,
      totalWaitMs: 17,
      maxWaitMs: 12,
      totalExecMs: 47,
    });
  });

  it('格式化输出包含全部聚合字段', () => {
    const text = formatToolScheduleSummary({
      calls: 3,
      completed: 2,
      failed: 1,
      skipped: 0,
      waitedCalls: 1,
      totalWaitMs: 5,
      maxWaitMs: 5,
      totalExecMs: 25,
    });
    expect(text).toContain('calls=3 completed=2 failed=1 skipped=0');
    expect(text).toContain('waitedCalls=1 totalWaitMs=5 maxWaitMs=5 totalExecMs=25');
  });
});

describe('toolScheduleSummaryStore', () => {
  it('按线程暂存并在取出后清空，不串线程', () => {
    recordToolScheduleSample('thread-a', sample({ execMs: 10 }));
    recordToolScheduleSample('thread-b', sample({ execMs: 20 }));
    recordToolScheduleSample('thread-a', sample({ status: 'failed', waitedFor: ['read'], waitedMs: 3 }));
    expect(drainToolScheduleSummary('thread-a')).toMatchObject({
      calls: 2,
      completed: 1,
      failed: 1,
      waitedCalls: 1,
      totalExecMs: 10,
    });
    expect(drainToolScheduleSummary('thread-a')).toBeUndefined();
    expect(drainToolScheduleSummary('thread-b')).toMatchObject({ calls: 1 });
  });
});
