/**
 * IdeToolWorkerClient 未知帧防御测试：
 * - 未知事件类型忽略且留 debug 日志，不中断 RPC；
 * - 已知类型但字段畸形仍按非法帧告警；
 * - 后续正常请求不受未知帧影响。
 */

import { IdeToolWorkerClient } from '../IdeToolWorkerClient';
import type { IdeToolWorkerClientOptions } from '../clientTypes';
import { createMockOmpWorker, type MockOmpWorker } from './helpers/mockIdeToolWorker';

/** 等待条件成立（真实定时器轮询） */
async function waitFor(check: () => boolean, timeoutMs = 500): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('waitFor 超时');
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

/** 构造注入 mock spawn 的客户端（可收集日志） */
function makeClient(
  worker: MockOmpWorker,
  overrides: Partial<IdeToolWorkerClientOptions> = {},
): IdeToolWorkerClient {
  return new IdeToolWorkerClient({
    bunResolver: async () => 'mock-bun.exe',
    workerEntry: 'mock-worker.js',
    spawnImpl: () => worker.child,
    ...overrides,
  });
}

/** 完成握手 */
async function handshake(worker: MockOmpWorker, client: IdeToolWorkerClient): Promise<void> {
  const pending = client.ensureReady();
  await new Promise((resolve) => setTimeout(resolve, 0));
  worker.emitReady();
  await pending;
}

describe('IdeToolWorkerClient 未知帧防御', () => {
  it('未知事件类型忽略且仅留 debug 日志，不中断后续请求', async () => {
    const { worker } = createMockOmpWorker();
    const logs: Array<{ level: string; message: string }> = [];
    const client = makeClient(worker, {
      onLog: (level, message) => logs.push({ level, message }),
    });
    await handshake(worker, client);

    // info 未知事件类型：合法 JSON 但不是协议白名单
    worker.emitRaw(`${JSON.stringify({ type: 'future-session-event', payload: { ok: true } })}\n`);
    await waitFor(() => logs.some((entry) => entry.message.includes('future-session-event')));
    expect(logs.find((entry) => entry.message.includes('future-session-event'))?.level).toBe('debug');

    // info 未知帧不得让后续正常请求失败
    const pending = client.call({ sessionKey: 's1', cwd: 'D:\\w', tool: 'read', params: {} });
    await waitFor(() => worker.writes.length > 0);
    worker.emitOk(1, 'still-alive');
    await expect(pending).resolves.toBe('still-alive');
  });

  it('已知类型但字段畸形按非法帧告警', async () => {
    const { worker } = createMockOmpWorker();
    const logs: Array<{ level: string; message: string }> = [];
    const client = makeClient(worker, {
      onLog: (level, message) => logs.push({ level, message }),
    });
    await handshake(worker, client);

    // info ok 帧缺 id：属于已知类型但非法
    worker.emitRaw(`${JSON.stringify({ type: 'ok', result: 'no-id' })}\n`);
    await waitFor(() => logs.some((entry) => entry.message.includes('不合法')));
    const invalidLog = logs.find((entry) => entry.message.includes('不合法'));
    expect(invalidLog?.level).toBe('warn');
    expect(invalidLog?.message).toContain('type=ok');
  });
});
