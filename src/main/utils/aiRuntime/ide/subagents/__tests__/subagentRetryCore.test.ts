/**
 * subagentRetryCore 单测
 *
 * 覆盖五段闭环完整性判定、失败重试上限与退避递增、阶段推进与未知任务报错。
 */
import {
  advanceSubagentStage,
  evaluateSubagentClosure,
  type SubagentStage,
  type SubagentTaskRecord,
} from '../subagentRetryCore';

/** 构造任务记录的便捷工厂 */
function makeRecord(
  stage: SubagentStage,
  overrides: Partial<SubagentTaskRecord> = {},
): SubagentTaskRecord {
  return {
    id: 'task-1',
    stage,
    attempts: 1,
    updatedAt: 1,
    ...overrides,
  };
}

/** 构造五段齐备的完整闭环记录 */
function makeCompleteRecords(): SubagentTaskRecord[] {
  return [
    makeRecord('spawn', { attempts: 0, updatedAt: 1 }),
    makeRecord('execute', { attempts: 1, updatedAt: 2 }),
    makeRecord('report', { attempts: 1, updatedAt: 3 }),
    makeRecord('retry', { attempts: 1, updatedAt: 4 }),
    makeRecord('revive', { attempts: 1, updatedAt: 5 }),
  ];
}

describe('evaluateSubagentClosure · 五段闭环', () => {
  it('五段齐备且结果已回传判为完整闭环', () => {
    const closure = evaluateSubagentClosure(makeCompleteRecords());
    expect(closure.complete).toBe(true);
    expect(closure.stages).toEqual({
      spawn: true,
      execute: true,
      report: true,
      retry: true,
      revive: true,
    });
    expect(closure.explanation).toContain('完整');
  });

  it('缺少复活阶段判为不完整并在说明中点名缺失阶段', () => {
    const records = makeCompleteRecords().filter((record) => record.stage !== 'revive');
    const closure = evaluateSubagentClosure(records);
    expect(closure.complete).toBe(false);
    expect(closure.stages.revive).toBe(false);
    expect(closure.stages.spawn).toBe(true);
    expect(closure.explanation).toContain('复活');
  });

  it('回传阶段携带错误时不判为结果已回传', () => {
    const records = makeCompleteRecords().map((record) =>
      record.stage === 'report' ? { ...record, lastError: '回传通道断开' } : record,
    );
    const closure = evaluateSubagentClosure(records);
    expect(closure.complete).toBe(false);
  });

  it('空记录判为未建立闭环', () => {
    const closure = evaluateSubagentClosure([]);
    expect(closure.complete).toBe(false);
    expect(closure.stages.spawn).toBe(false);
    expect(closure.shouldRetry).toBe(false);
    expect(closure.backoffMs).toBe(0);
  });

  it('完整闭环不触发重试', () => {
    const closure = evaluateSubagentClosure(makeCompleteRecords());
    expect(closure.shouldRetry).toBe(false);
    expect(closure.backoffMs).toBe(0);
  });
});

describe('evaluateSubagentClosure · 失败重试与退避', () => {
  it('未达最大尝试次数时给出可重试结论并按次方递增退避', () => {
    const first = evaluateSubagentClosure([
      makeRecord('execute', { attempts: 1, lastError: '工具超时' }),
    ]);
    expect(first.shouldRetry).toBe(true);
    expect(first.backoffMs).toBe(1000);

    const second = evaluateSubagentClosure([
      makeRecord('execute', { attempts: 2, lastError: '工具超时' }),
    ]);
    expect(second.shouldRetry).toBe(true);
    expect(second.backoffMs).toBe(2000);

    const third = evaluateSubagentClosure([
      makeRecord('execute', { attempts: 2, lastError: '工具超时' }),
    ]);
    expect(third.shouldRetry).toBe(true);
    expect(third.backoffMs).toBe(2000);
  });

  it('达到最大尝试次数时不再重试并说明原因', () => {
    const closure = evaluateSubagentClosure([
      makeRecord('execute', { attempts: 3, lastError: '工具超时' }),
    ]);
    expect(closure.shouldRetry).toBe(false);
    expect(closure.backoffMs).toBe(0);
    expect(closure.explanation).toContain('最大尝试次数');
  });

  it('支持自定义最大尝试次数与基础退避', () => {
    const closure = evaluateSubagentClosure([makeRecord('execute', { attempts: 2, lastError: 'x' })], {
      maxAttempts: 2,
      baseBackoffMs: 500,
    });
    expect(closure.shouldRetry).toBe(false);
    expect(closure.backoffMs).toBe(0);

    const retryable = evaluateSubagentClosure(
      [makeRecord('execute', { attempts: 1, lastError: 'x' })],
      { maxAttempts: 2, baseBackoffMs: 500 },
    );
    expect(retryable.shouldRetry).toBe(true);
    expect(retryable.backoffMs).toBe(500);
  });

  it('无失败待处理时不重试', () => {
    const closure = evaluateSubagentClosure([makeRecord('execute', { attempts: 1 })]);
    expect(closure.shouldRetry).toBe(false);
    expect(closure.backoffMs).toBe(0);
  });
});

describe('advanceSubagentStage · 阶段推进', () => {
  it('追加阶段记录且不修改原数组', () => {
    const records = [makeRecord('spawn', { attempts: 0, updatedAt: 1 })];
    const next = advanceSubagentStage(records, 'task-1', 'execute', { now: 2 });
    expect(records).toHaveLength(1);
    expect(next).toHaveLength(2);
    expect(next[1].stage).toBe('execute');
    expect(next[1].updatedAt).toBe(2);
  });

  it('进入执行阶段时累加尝试次数', () => {
    const records = [makeRecord('execute', { attempts: 1, updatedAt: 1 })];
    const next = advanceSubagentStage(records, 'task-1', 'execute', { now: 2 });
    expect(next[1].attempts).toBe(2);
  });

  it('重试阶段继承失败原因用于留痕', () => {
    const records = [makeRecord('execute', { attempts: 1, lastError: '工具超时', updatedAt: 1 })];
    const next = advanceSubagentStage(records, 'task-1', 'retry', { now: 2 });
    expect(next[1].stage).toBe('retry');
    expect(next[1].lastError).toBe('工具超时');
    expect(next[1].attempts).toBe(1);
  });

  it('未知任务 id 抛出带任务 id 的错误', () => {
    expect(() => advanceSubagentStage([], 'task-x', 'execute')).toThrow(/task-x/);
  });

  it('推进后的记录可参与闭环判定', () => {
    let records: SubagentTaskRecord[] = [makeRecord('spawn', { attempts: 0, updatedAt: 1 })];
    records = advanceSubagentStage(records, 'task-1', 'execute', { now: 2 });
    records = advanceSubagentStage(records, 'task-1', 'report', { now: 3 });
    records = advanceSubagentStage(records, 'task-1', 'retry', { now: 4 });
    records = advanceSubagentStage(records, 'task-1', 'revive', { now: 5 });
    const closure = evaluateSubagentClosure(records);
    expect(closure.complete).toBe(true);
  });
});
