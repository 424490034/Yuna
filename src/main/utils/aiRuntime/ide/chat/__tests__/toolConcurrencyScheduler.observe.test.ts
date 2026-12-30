// info 调度观测测试：采集等待/执行样本、状态归类，观测异常不影响工具结果
import { createIdeConcurrencyScheduler } from '../toolConcurrencyScheduler';
import {
  formatToolScheduleSample,
  type ToolScheduleSample,
} from '../toolScheduleTraceCore';

/** 取包装后工具的执行函数 */
function executorOf(tool: unknown): (input: unknown, options?: unknown) => Promise<unknown> {
  return (tool as {
    execute: (input: unknown, options?: unknown) => Promise<unknown>;
  }).execute;
}

describe('调度观测样本', () => {
  it('记录等待过的更早工具与耗时状态', async () => {
    /** 采集到的调度样本 */
    const samples: ToolScheduleSample[] = [];
    /** 放行第一个写调用 */
    let releaseFirst: () => void = () => {};
    /** 已进入执行体的调用数 */
    let executions = 0;
    const { wrapTool } = createIdeConcurrencyScheduler({
      observe: (sample) => samples.push(sample),
    });
    const write = executorOf(wrapTool('write_file', {
      execute: () => {
        executions += 1;
        if (executions === 1) {
          return new Promise<string>((resolve) => {
            releaseFirst = () => resolve('first');
          });
        }
        return Promise.resolve('second');
      },
    }));
    const first = write({ relPath: 'first.ts' });
    const second = write({ relPath: 'first.ts' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(samples).toEqual([]);
    releaseFirst();
    await expect(Promise.all([first, second])).resolves.toEqual(['first', 'second']);
    expect(samples).toHaveLength(2);
    expect(samples[0]).toMatchObject({
      name: 'write_file',
      seq: 0,
      effect: 'write',
      fileKeyCount: 1,
      waitedFor: [],
      status: 'completed',
    });
    expect(samples[1]).toMatchObject({
      name: 'write_file',
      seq: 1,
      effect: 'write',
      fileKeyCount: 1,
      waitedFor: ['write_file'],
      status: 'completed',
    });
    expect(samples[1]?.waitedMs).toBeGreaterThanOrEqual(0);
  });

  it('执行体失败时样本状态为 failed', async () => {
    /** 采集到的调度样本 */
    const samples: ToolScheduleSample[] = [];
    const { wrapTool } = createIdeConcurrencyScheduler({
      observe: (sample) => samples.push(sample),
    });
    const tool = executorOf(wrapTool('read_file', {
      execute: async () => {
        throw new Error('boom');
      },
    }));
    await expect(tool({})).rejects.toThrow('boom');
    expect(samples[0]).toMatchObject({ name: 'read_file', status: 'failed', effect: 'read' });
  });

  it('排队取消时样本状态为 skipped 且等待耗时为 0', async () => {
    /** 采集到的调度样本 */
    const samples: ToolScheduleSample[] = [];
    /** 放行第一个写调用 */
    let releaseFirst: () => void = () => {};
    const { wrapTool } = createIdeConcurrencyScheduler({
      observe: (sample) => samples.push(sample),
    });
    const write = executorOf(wrapTool('write_file', {
      execute: (input: { relPath: string }) => {
        if (input.relPath === 'a.ts') {
          return new Promise<string>((resolve) => {
            releaseFirst = () => resolve('first');
          });
        }
        return Promise.resolve('second');
      },
    }));
    const first = write({ relPath: 'a.ts' });
    const controller = new AbortController();
    const second = write({ relPath: 'a.ts' }, { abortSignal: controller.signal });
    await new Promise((resolve) => setTimeout(resolve, 0));
    controller.abort();
    await expect(second).rejects.toMatchObject({ name: 'AbortError' });
    releaseFirst();
    await first;
    const skipped = samples.find((sample) => sample.status === 'skipped');
    expect(skipped).toMatchObject({ seq: 1, waitedMs: 0, execMs: 0 });
  });

  it('观测回调抛错不影响工具执行结果', async () => {
    const { wrapTool } = createIdeConcurrencyScheduler({
      observe: () => {
        throw new Error('observer failed');
      },
    });
    const tool = executorOf(wrapTool('read_file', { execute: async () => 'ok' }));
    await expect(tool({}, {})).resolves.toBe('ok');
  });
});

describe('formatToolScheduleSample', () => {
  it('输出单行计数与耗时，不包含原始参数', () => {
    const text = formatToolScheduleSample({
      name: 'write_file',
      seq: 2,
      effect: 'write',
      fileKeyCount: 1,
      waitedFor: ['write_file'],
      waitedMs: 12,
      execMs: 34,
      status: 'completed',
    });
    expect(text).toBe(
      'tool=write_file seq=2 effect=write files=1 waited=1(write_file) waitMs=12 execMs=34 status=completed',
    );
  });
});
