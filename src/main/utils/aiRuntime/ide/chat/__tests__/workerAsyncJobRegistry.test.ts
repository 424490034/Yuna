/** worker 后台作业登记与合并排序测试。 */

import type { IdeAsyncResultFrame } from '../../../../ai/tools/ide/protocol';
import { buildIdeAsyncJobSnapshots } from '../asyncJobSnapshotCore';
import {
  clearWorkerAsyncJobs,
  hasWorkerAsyncJob,
  listWorkerAsyncJobSnapshots,
  mergeAsyncJobSnapshots,
  recordWorkerAsyncJobResult,
} from '../workerAsyncJobRegistry';

/** 构造 worker 结果帧 */
function makeFrame(patch: Partial<IdeAsyncResultFrame> = {}): IdeAsyncResultFrame {
  return {
    type: 'async-result',
    sessionKey: 'thread-1',
    job: {
      id: 'bg_1',
      type: 'eval',
      status: 'completed',
      startTime: 100,
      label: '单元格 1',
    },
    text: '结果正文',
    ...patch,
  };
}

beforeEach(() => {
  clearWorkerAsyncJobs();
});

describe('worker 作业登记', () => {
  it('登记结算帧为可查询快照', () => {
    recordWorkerAsyncJobResult(makeFrame(), 500);
    const [snapshot] = listWorkerAsyncJobSnapshots(500);
    expect(snapshot).toMatchObject({
      id: 'bg_1',
      type: 'eval',
      status: 'completed',
      label: '单元格 1',
      startTime: 100,
      endTime: 500,
    });
    expect(snapshot.progressText).toContain('已完成');
    expect(snapshot.widgetInputs[0]?.text).toContain('结果正文');
    expect(hasWorkerAsyncJob('bg_1')).toBe(true);
  });

  it('同一作业再次回推时覆盖状态并保留开始时间', () => {
    recordWorkerAsyncJobResult(
      makeFrame({
        job: { id: 'bg_2', type: 'eval', status: 'running', startTime: 1000 },
      }),
      1200,
    );
    recordWorkerAsyncJobResult(
      makeFrame({
        job: { id: 'bg_2', type: 'eval', status: 'failed', label: '单元格 2' },
        text: '执行失败',
      }),
      3000,
    );
    const jobs = listWorkerAsyncJobSnapshots(3000);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      id: 'bg_2',
      status: 'failed',
      label: '单元格 2',
      startTime: 1000,
      endTime: 3000,
    });
    expect(jobs[0].widgetInputs[0]?.text).toContain('执行失败');
  });

  it('缺少标签与开始时间时使用作业类型与当前时间兜底', () => {
    recordWorkerAsyncJobResult(
      makeFrame({
        job: { id: 'bg_3', type: 'eval', status: 'completed' },
      }),
      800,
    );
    expect(listWorkerAsyncJobSnapshots(800)[0]).toMatchObject({
      label: 'eval',
      startTime: 800,
    });
  });
});

describe('后台任务快照合并', () => {
  it('合并主进程与 worker 任务并按开始时间倒序', () => {
    recordWorkerAsyncJobResult(
      makeFrame({ job: { id: 'bg_new', type: 'eval', status: 'completed', startTime: 300 } }),
      400,
    );
    recordWorkerAsyncJobResult(
      makeFrame({ job: { id: 'bg_old', type: 'eval', status: 'completed', startTime: 100 } }),
      400,
    );
    const mainJobs = buildIdeAsyncJobSnapshots(
      [{ id: 'job_main', type: 'bash', status: 'running', label: '主进程任务', startTime: 200 }],
      400,
    );
    const merged = mergeAsyncJobSnapshots(mainJobs, listWorkerAsyncJobSnapshots(400));
    expect(merged.map((job) => job.id)).toEqual(['bg_new', 'job_main', 'bg_old']);
  });

  it('相同 id 以先出现的来源为准', () => {
    const mainJobs = buildIdeAsyncJobSnapshots(
      [{ id: 'bg_dup', type: 'bash', status: 'running', label: '主进程', startTime: 500 }],
      600,
    );
    recordWorkerAsyncJobResult(
      makeFrame({ job: { id: 'bg_dup', type: 'eval', status: 'completed', startTime: 500 } }),
      600,
    );
    const merged = mergeAsyncJobSnapshots(mainJobs, listWorkerAsyncJobSnapshots(600));
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ type: 'bash', label: '主进程' });
  });
});
