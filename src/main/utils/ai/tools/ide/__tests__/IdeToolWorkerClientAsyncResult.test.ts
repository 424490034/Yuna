// info IdeToolWorkerClient 后台作业结果帧测试：async-result 广播、退订与非法帧丢弃

import { IdeToolWorkerClient } from '../IdeToolWorkerClient';
import type { IdeToolWorkerClientOptions } from '../clientTypes';
import { encodeOmpFrame } from '../protocol';
import { createMockOmpWorker, type MockOmpWorker } from './helpers/mockIdeToolWorker';

/** 完成握手：先发起启动，再让 mock worker 发 ready 帧 */
async function handshake(worker: MockOmpWorker, client: IdeToolWorkerClient): Promise<void> {
  const pending = client.ensureReady();
  await new Promise((resolve) => setTimeout(resolve, 0));
  worker.emitReady();
  await pending;
}

/** 创建注入 mock spawn 的客户端 */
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

/** 等待下行帧异步分发完成 */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 10));
}

describe('onAsyncResult 后台作业结果分发', () => {
  it('合法帧广播给全部监听器', async () => {
    const { worker } = createMockOmpWorker();
    const client = makeClient(worker);
    await handshake(worker, client);
    const first: string[] = [];
    const second: string[] = [];
    client.onAsyncResult((frame) => first.push(frame.text));
    client.onAsyncResult((frame) => second.push(frame.sessionKey));
    worker.emitRaw(
      encodeOmpFrame({
        type: 'async-result',
        sessionKey: 's1',
        job: { id: 'job-1', type: 'eval', status: 'completed' },
        text: '结果',
      }),
    );
    await flush();
    expect(first).toEqual(['结果']);
    expect(second).toEqual(['s1']);
  });

  it('退订后不再接收', async () => {
    const { worker } = createMockOmpWorker();
    const client = makeClient(worker);
    await handshake(worker, client);
    const received: string[] = [];
    const unsubscribe = client.onAsyncResult((frame) => received.push(frame.text));
    unsubscribe();
    worker.emitRaw(
      encodeOmpFrame({
        type: 'async-result',
        sessionKey: 's1',
        job: { id: 'job-1', type: 'eval', status: 'completed' },
        text: '结果',
      }),
    );
    await flush();
    expect(received).toHaveLength(0);
  });

  it('非法帧丢弃且记录协议告警', async () => {
    const { worker } = createMockOmpWorker();
    const logs: { level: string; message: string }[] = [];
    const client = makeClient(worker, {
      onLog: (level, message) => logs.push({ level, message }),
    });
    await handshake(worker, client);
    const received: string[] = [];
    client.onAsyncResult((frame) => received.push(frame.text));
    worker.emitRaw(encodeOmpFrame({ type: 'async-result', sessionKey: 's1', text: '缺 job' }));
    await flush();
    expect(received).toHaveLength(0);
    expect(logs.some((entry) => entry.message.includes('下行帧不合法'))).toBe(true);
  });
});
