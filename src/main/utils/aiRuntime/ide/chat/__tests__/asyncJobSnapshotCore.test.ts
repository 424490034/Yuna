/** asyncJobSnapshotCore 测试：快照映射与小组件输入派生。 */

import {
  buildIdeAsyncJobSnapshot,
  buildIdeAsyncJobSnapshots,
} from '../asyncJobSnapshotCore';
import type { IdeAsyncJob, IdeJobPipeStreams } from '../asyncJobManagerCore';

/** 构造带管道输出的假任务（deliveryPending 为快照来源扩展字段） */
function makeJob(patch: Partial<IdeAsyncJob> & { deliveryPending?: boolean } = {}): IdeAsyncJob & {
  deliveryPending?: boolean;
} {
  return {
    id: 'job-test-1',
    threadId: 'thread-1',
    ownerId: 'thread-1',
    type: 'bash',
    status: 'running',
    startTime: 1000,
    endTime: undefined,
    label: 'pnpm test',
    intent: '运行测试',
    abortController: new AbortController(),
    delivered: false,
    ...patch,
  };
}

/** 假管道：单流返回给定字节 */
function makeStreams(text: string, total = text.length, start = 0): IdeJobPipeStreams {
  return {
    list: () => [{ id: 0, open: true, total, producer: 'stdout', consumer: 'job' }],
    read: () => ({ data: Buffer.from(text), start }),
    closeAll: () => undefined,
  };
}

describe('buildIdeAsyncJobSnapshot', () => {
  it('运行中任务映射管道输出并派生 terminal/stat/meter', () => {
    const snapshot = buildIdeAsyncJobSnapshot(
      makeJob({ streams: makeStreams('hello', 5, 2), deadlineAt: 6000 }),
      3000,
    );
    expect(snapshot).toMatchObject({
      id: 'job-test-1',
      status: 'running',
      label: 'pnpm test',
      intent: '运行测试',
      truncated: true,
    });
    expect(snapshot.progressText).toContain('运行中');
    const text = snapshot.widgetInputs.find((item) => item.kind === 'terminal');
    expect(text?.text).toContain('hello');
    const stat = snapshot.widgetInputs.find((item) => item.kind === 'stat');
    expect(stat?.value).toBe(5);
    const meter = snapshot.widgetInputs.find((item) => item.kind === 'meter');
    expect(meter).toMatchObject({ value: 2000, max: 5000 });
  });

  it('结算任务使用结果文本并截断超长输出', () => {
    const snapshot = buildIdeAsyncJobSnapshot(
      makeJob({
        status: 'completed',
        endTime: 7000,
        resultText: 'x'.repeat(5000),
      }),
      8000,
    );
    expect(snapshot.endTime).toBe(7000);
    expect(snapshot.truncated).toBe(true);
    expect(snapshot.progressText).toContain('已完成');
    const text = snapshot.widgetInputs.find((item) => item.kind === 'terminal');
    expect(text?.text?.length).toBe(4000);
  });

  it('失败任务展示错误文本，批量构建保持顺序', () => {
    const failed = buildIdeAsyncJobSnapshot(
      makeJob({ id: 'job-2', status: 'failed', endTime: 5000, errorText: 'exit 1' }),
      6000,
    );
    expect(failed.progressText).toContain('失败');
    expect(failed.widgetInputs[0]?.text).toContain('exit 1');
    const list = buildIdeAsyncJobSnapshots([makeJob({ id: 'a' }), makeJob({ id: 'b' })], 2000);
    expect(list.map((item) => item.id)).toEqual(['a', 'b']);
  });

  it('bash 任务按完整命令分解程序并给出当前步骤', () => {
    const snapshot = buildIdeAsyncJobSnapshot(
      makeJob({
        commandText: 'npm run build',
        label: 'npm run build',
        status: 'running',
        startTime: 1000,
      }),
      7000,
    );
    expect(snapshot.commands).toHaveLength(1);
    expect(snapshot.commands?.[0]).toMatchObject({ name: 'npm', state: 'run', slow: true });
    expect(snapshot.step).toBe('npm');
    expect(snapshot.stepKind).toBe('current');
  });

  it('bash 多程序链结算后给出最后步骤', () => {
    const snapshot = buildIdeAsyncJobSnapshot(
      makeJob({
        commandText: 'cd /tmp && npm test',
        status: 'completed',
        endTime: 5000,
      }),
      6000,
    );
    expect(snapshot.commands?.map((entry) => entry.name)).toEqual(['cd', 'npm']);
    expect(snapshot.step).toBe('npm');
    expect(snapshot.stepKind).toBe('last');
  });

  it('非 bash 任务不做程序分解', () => {
    const snapshot = buildIdeAsyncJobSnapshot(
      makeJob({ type: 'eval', commandText: 'console.log(1)' }),
      2000,
    );
    expect(snapshot.commands).toBeUndefined();
    expect(snapshot.step).toBeUndefined();
  });

  it('快照带出客户端投递状态', () => {
    const pending = buildIdeAsyncJobSnapshot(
      makeJob({ status: 'completed', endTime: 5000, delivered: false, deliveryPending: true }),
      6000,
    );
    expect(pending).toMatchObject({ delivered: false, deliveryPending: true });
    const delivered = buildIdeAsyncJobSnapshot(
      makeJob({ status: 'completed', endTime: 5000, delivered: true, deliveryPending: false }),
      6000,
    );
    expect(delivered).toMatchObject({ delivered: true, deliveryPending: false });
  });

  it('子代理重试文案并入运行行进度', () => {
    const snapshot = buildIdeAsyncJobSnapshot(
      { ...makeJob({ type: 'task' }), retryText: '重试 1/2（3 秒后）' },
      2000,
    );
    expect(snapshot.progressText).toContain('运行中');
    expect(snapshot.progressText).toContain('重试 1/2（3 秒后）');
  });
});
