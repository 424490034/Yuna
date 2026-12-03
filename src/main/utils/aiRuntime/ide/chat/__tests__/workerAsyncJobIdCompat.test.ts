/** worker 异步作业 id 兼容：当前 bg_<n> 与未来两词 slug 均原样透传。 */

import type { IdeAsyncResultFrame } from '../../../../ai/tools/ide/protocol';
import type { AsyncJobJournalRecord } from '../asyncJobJournalCore';
import {
  clearWorkerAsyncJobs,
  isCompatibleWorkerJobId,
  listWorkerAsyncJobSnapshots,
  recordWorkerAsyncJobResult,
  restoreWorkerAsyncJobs,
} from '../workerAsyncJobRegistry';

/** 构造 worker 结果帧 */
function makeFrame(id: string, type = 'bash'): IdeAsyncResultFrame {
  return {
    type: 'async-result',
    sessionKey: 'thread-1',
    job: { id, type, status: 'completed', startTime: 100 },
    text: 'done',
  };
}

/** 构造任务日志记录 */
function makeJournalRecord(id: string): AsyncJobJournalRecord {
  return {
    id,
    threadId: 'thread-1',
    type: 'bash',
    label: 'build',
    origin: 'worker',
    status: 'completed',
    createdAt: 100,
    lastHeartbeatAt: 500,
    endedAt: 500,
  };
}

beforeEach(() => {
  clearWorkerAsyncJobs();
});

describe('isCompatibleWorkerJobId', () => {
  it('兼容 bg_ 前缀与两词 slug', () => {
    expect(isCompatibleWorkerJobId('bg_1')).toBe(true);
    expect(isCompatibleWorkerJobId('bg_new')).toBe(true);
    expect(isCompatibleWorkerJobId('cargo-build')).toBe(true);
    expect(isCompatibleWorkerJobId('bun-test')).toBe(true);
    expect(isCompatibleWorkerJobId('eval-py')).toBe(true);
  });

  it('拒绝空值与含空白/大写的非约定形态', () => {
    expect(isCompatibleWorkerJobId('')).toBe(false);
    expect(isCompatibleWorkerJobId('   ')).toBe(false);
    expect(isCompatibleWorkerJobId('cargo build')).toBe(false);
    expect(isCompatibleWorkerJobId('BG_1')).toBe(false);
    expect(isCompatibleWorkerJobId('-build')).toBe(false);
  });
});

describe('worker 作业 id 透传', () => {
  it('登记结算帧时保留 bg_ 与 slug 原 id', () => {
    recordWorkerAsyncJobResult(makeFrame('bg_1'), 500);
    recordWorkerAsyncJobResult(makeFrame('cargo-build'), 500);
    const ids = listWorkerAsyncJobSnapshots(500).map((job) => job.id);
    expect(ids).toContain('bg_1');
    expect(ids).toContain('cargo-build');
  });

  it('启动恢复同时接受 bg_ 与 slug 记录', () => {
    const restored = restoreWorkerAsyncJobs(
      [makeJournalRecord('bg_1'), makeJournalRecord('cargo-build')],
      { now: 1000 },
    );
    expect(restored).toBe(2);
    expect(listWorkerAsyncJobSnapshots(1000).map((job) => job.id)).toEqual([
      'bg_1',
      'cargo-build',
    ]);
  });
});
