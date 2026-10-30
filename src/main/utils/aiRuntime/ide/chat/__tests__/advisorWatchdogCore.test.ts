/**
 * advisorWatchdogCore 测试：完成返回值、失败归桶、超时中止、外部中止、挂起任务拒绝被吞掉。
 */
import { runAdvisorWatchdog } from '../advisorWatchdogCore';

describe('runAdvisorWatchdog', () => {
  it('任务完成返回值', async () => {
    const outcome = await runAdvisorWatchdog(async () => 'ok', { timeoutMs: 1000 });
    expect(outcome).toEqual({ status: 'completed', value: 'ok' });
  });

  it('任务抛错归入 failed', async () => {
    const outcome = await runAdvisorWatchdog(
      async () => {
        throw new Error('boom');
      },
      { timeoutMs: 1000 },
    );
    expect(outcome.status).toBe('failed');
    if (outcome.status === 'failed') {
      expect((outcome.error as Error).message).toBe('boom');
    }
  });

  it('超时中止挂起任务并立即返回（不拖主流程）', async () => {
    let aborted = false;
    const startedAt = Date.now();
    const outcome = await runAdvisorWatchdog(
      (signal) =>
        new Promise<string>((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            aborted = true;
            reject(new Error('aborted'));
          });
        }),
      { timeoutMs: 30 },
    );
    expect(outcome.status).toBe('timed-out');
    expect(aborted).toBe(true);
    expect(Date.now() - startedAt).toBeLessThan(2000);
    // 留出微任务空档，确认挂起任务的 rejection 已被吞掉
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

  it('外部中止信号触发 aborted（任务响应信号快速取消）', async () => {
    const controller = new AbortController();
    const pending = runAdvisorWatchdog(
      (signal) =>
        new Promise<string>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('external')), { once: true });
        }),
      { timeoutMs: 5000, signal: controller.signal },
    );
    controller.abort();
    const outcome = await pending;
    expect(outcome.status).toBe('aborted');
  });

  it('启动前已中止直接返回 aborted（不启动任务）', async () => {
    const controller = new AbortController();
    controller.abort();
    let started = false;
    const outcome = await runAdvisorWatchdog(() => {
      started = true;
      return Promise.resolve('never');
    }, { timeoutMs: 1000, signal: controller.signal });
    expect(outcome.status).toBe('aborted');
    expect(started).toBe(false);
  });

  it('超时后挂起任务的后续拒绝被吞掉（无未处理拒绝）', async () => {
    const outcome = await runAdvisorWatchdog(
      (signal) =>
        new Promise<string>((_resolve, reject) => {
          signal.addEventListener(
            'abort',
            () => setTimeout(() => reject(new Error('late')), 10),
            { once: true },
          );
        }),
      { timeoutMs: 20 },
    );
    expect(outcome.status).toBe('timed-out');
    await new Promise((resolve) => setTimeout(resolve, 60));
  });
});
