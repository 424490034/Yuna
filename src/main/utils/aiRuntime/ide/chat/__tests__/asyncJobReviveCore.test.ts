/**
 * asyncJobReviveCore 单测
 *
 * 覆盖复活策略两分支（续跑 / 废弃）、心跳超时判定与边界、槽位占用与泄漏检出。
 */
import {
  resolveReviveJobs,
  trackJobSlots,
  type PersistedJob,
} from '../asyncJobReviveCore';

/** 固定「当前时间」，避免用例依赖真实时钟 */
const NOW = 10_000;

/** 心跳超时阈值（毫秒） */
const TIMEOUT = 1_000;

/** 构造持久化任务记录的便捷工厂 */
function makeJob(overrides: Partial<PersistedJob> = {}): PersistedJob {
  return {
    id: 'job-1',
    kind: 'bash',
    threadId: 'thread-1',
    createdAt: 1_000,
    lastHeartbeatAt: 9_000,
    ...overrides,
  };
}

describe('resolveReviveJobs · 续跑策略', () => {
  it('心跳未超时的任务恢复执行', () => {
    const result = resolveReviveJobs([makeJob()], {
      policy: 'resume',
      heartbeatTimeoutMs: TIMEOUT,
      now: NOW,
    });
    expect(result.resumed.map((job) => job.id)).toEqual(['job-1']);
    expect(result.discarded).toHaveLength(0);
    expect(result.notes).toHaveLength(1);
    expect(result.notes[0]).toContain('job-1');
    expect(result.notes[0]).toContain('恢复执行');
  });

  it('心跳静默时长恰好等于阈值时仍视为存活', () => {
    const result = resolveReviveJobs([makeJob({ lastHeartbeatAt: NOW - TIMEOUT })], {
      policy: 'resume',
      heartbeatTimeoutMs: TIMEOUT,
      now: NOW,
    });
    expect(result.resumed).toHaveLength(1);
    expect(result.discarded).toHaveLength(0);
  });

  it('心跳超时的任务按失活废弃并给出说明', () => {
    const result = resolveReviveJobs([makeJob({ id: 'job-dead', lastHeartbeatAt: 5_000 })], {
      policy: 'resume',
      heartbeatTimeoutMs: TIMEOUT,
      now: NOW,
    });
    expect(result.resumed).toHaveLength(0);
    expect(result.discarded.map((job) => job.id)).toEqual(['job-dead']);
    expect(result.notes[0]).toContain('失活');
    expect(result.notes[0]).toContain('job-dead');
  });

  it('默认策略为续跑', () => {
    const result = resolveReviveJobs([makeJob()], { heartbeatTimeoutMs: TIMEOUT, now: NOW });
    expect(result.resumed).toHaveLength(1);
  });

  it('混合场景下存活与失活任务分流且逐条说明', () => {
    const result = resolveReviveJobs(
      [makeJob({ id: 'job-alive' }), makeJob({ id: 'job-dead', lastHeartbeatAt: 1_000 })],
      { policy: 'resume', heartbeatTimeoutMs: TIMEOUT, now: NOW },
    );
    expect(result.resumed.map((job) => job.id)).toEqual(['job-alive']);
    expect(result.discarded.map((job) => job.id)).toEqual(['job-dead']);
    expect(result.notes).toHaveLength(2);
  });

  it('无任务时结论为空', () => {
    const result = resolveReviveJobs([], { policy: 'resume', now: NOW });
    expect(result.resumed).toHaveLength(0);
    expect(result.discarded).toHaveLength(0);
    expect(result.notes).toHaveLength(0);
    expect(result.leakedSlots).toHaveLength(0);
  });
});

describe('resolveReviveJobs · 废弃策略', () => {
  it('废弃策略下全部任务被丢弃且说明写明策略', () => {
    const result = resolveReviveJobs([makeJob({ id: 'job-a' }), makeJob({ id: 'job-b' })], {
      policy: 'discard',
      heartbeatTimeoutMs: TIMEOUT,
      now: NOW,
    });
    expect(result.resumed).toHaveLength(0);
    expect(result.discarded.map((job) => job.id)).toEqual(['job-a', 'job-b']);
    expect(result.notes).toHaveLength(2);
    for (const note of result.notes) {
      expect(note).toContain('废弃');
    }
  });

  it('废弃策略下即使心跳正常也不续跑', () => {
    const result = resolveReviveJobs([makeJob()], {
      policy: 'discard',
      heartbeatTimeoutMs: TIMEOUT,
      now: NOW,
    });
    expect(result.resumed).toHaveLength(0);
    expect(result.discarded).toHaveLength(1);
  });
});

describe('trackJobSlots · 槽位占用', () => {
  it('正常任务不产生槽位泄漏', () => {
    const tracked = trackJobSlots([makeJob({ id: 'job-1' }), makeJob({ id: 'job-2' })]);
    expect(tracked.slots).toEqual(['job-1', 'job-2']);
    expect(tracked.leakedSlots).toHaveLength(0);
  });

  it('同一任务 id 重复出现时报重复占用', () => {
    const tracked = trackJobSlots([makeJob({ id: 'job-1' }), makeJob({ id: 'job-1' })]);
    expect(tracked.slots).toEqual(['job-1']);
    expect(tracked.leakedSlots).toHaveLength(1);
    expect(tracked.leakedSlots[0]).toContain('重复占用');
    expect(tracked.leakedSlots[0]).toContain('job-1');
  });

  it('任务 id 缺失时报空槽（槽位已声明但主体缺失）', () => {
    const tracked = trackJobSlots([makeJob({ id: '  ' }), makeJob({ id: 'job-2' })]);
    expect(tracked.slots).toEqual(['job-2']);
    expect(tracked.leakedSlots).toHaveLength(1);
    expect(tracked.leakedSlots[0]).toContain('空槽');
  });

  it('复活结论会带出槽位泄漏明细', () => {
    const result = resolveReviveJobs([makeJob({ id: 'job-1' }), makeJob({ id: 'job-1' })], {
      policy: 'resume',
      heartbeatTimeoutMs: TIMEOUT,
      now: NOW,
    });
    expect(result.leakedSlots).toHaveLength(1);
    expect(result.leakedSlots[0]).toContain('重复占用');
    expect(result.notes.join(' ')).toContain('槽位');
  });
});

describe('resolveReviveJobs · 重启对账', () => {
  it('已投递结果不再恢复', () => {
    const result = resolveReviveJobs(
      [makeJob({ id: 'job-delivered', status: 'completed', delivered: true })],
      { policy: 'resume', heartbeatTimeoutMs: TIMEOUT, now: NOW },
    );
    expect(result.resumed).toHaveLength(0);
    expect(result.undelivered).toHaveLength(0);
    expect(result.discarded.map((job) => job.id)).toEqual(['job-delivered']);
    expect(result.notes[0]).toContain('已投递');
  });

  it('已结算未投递只补一次回执，不重跑任务体', () => {
    const result = resolveReviveJobs(
      [makeJob({ id: 'job-late', status: 'failed', delivered: false })],
      { policy: 'resume', heartbeatTimeoutMs: TIMEOUT, now: NOW },
    );
    expect(result.undelivered.map((job) => job.id)).toEqual(['job-late']);
    expect(result.resumed).toHaveLength(0);
    expect(result.notes[0]).toContain('补投一次');
    expect(result.notes[0]).toContain('不重跑');
  });

  it('已取消任务不产生补投递', () => {
    const result = resolveReviveJobs(
      [makeJob({ id: 'job-cancelled', status: 'cancelled' })],
      { policy: 'resume', heartbeatTimeoutMs: TIMEOUT, now: NOW },
    );
    expect(result.resumed).toHaveLength(0);
    expect(result.undelivered).toHaveLength(0);
    expect(result.discarded.map((job) => job.id)).toEqual(['job-cancelled']);
  });

  it('worker 记录由登记表恢复，不在主进程复活', () => {
    const result = resolveReviveJobs(
      [makeJob({ id: 'job-worker', origin: 'worker' })],
      { policy: 'resume', heartbeatTimeoutMs: TIMEOUT, now: NOW },
    );
    expect(result.resumed).toHaveLength(0);
    expect(result.discarded.map((job) => job.id)).toEqual(['job-worker']);
  });
});
