/**
 * @jest-environment node
 */
// info 真实入口装配冒烟：不拉起真实模型，只验证入口模块完成 RPC 方法注册、就绪握手与 planSpawn 往返

import { EventEmitter } from 'node:events';

import { WORKER_RPC_READY_EVENT, type WorkerRpcFrame } from './workerRpcCore';

/** 入口发出的线上帧 */
const mockFrames: WorkerRpcFrame[] = [];

/** 入口帧事件总线 */
const mockFrameBus = new EventEmitter();

/** 假 parentPort（入口只使用 on/off/postMessage） */
const mockParentPort = Object.assign(new EventEmitter(), {
  postMessage(frame: WorkerRpcFrame): void {
    mockFrames.push(frame);
    mockFrameBus.emit('frame', frame);
  },
});

/** 假 workerData（不注入目录，避免污染测试环境变量） */
const mockWorkerData: { userDataDir?: string } = {};

jest.mock('node:worker_threads', () => ({
  parentPort: mockParentPort,
  workerData: mockWorkerData,
}));

/** 呼入 worker 入口的调用序号 */
let nextCallId = 1;

/** 呼入入口并等待对应响应帧 */
function callEntry(method: string, ...args: unknown[]): Promise<WorkerRpcFrame> {
  const id = nextCallId++;
  return new Promise((resolve) => {
    const onFrame = (frame: WorkerRpcFrame): void => {
      if ((frame.t === 'ok' || frame.t === 'err') && frame.id === id) {
        mockFrameBus.off('frame', onFrame);
        resolve(frame);
      }
    };
    mockFrameBus.on('frame', onFrame);
    mockParentPort.emit('message', { t: 'call', id, m: method, a: args });
  });
}

/** 入口加载前已存在的进程监听（加载后清理，避免跨用例残留） */
const originalListeners = {
  uncaughtException: process.listeners('uncaughtException'),
  unhandledRejection: process.listeners('unhandledRejection'),
};

beforeAll(async () => {
  await import('./subagentWorkerEntry');
});

afterAll(() => {
  for (const listener of process.listeners('uncaughtException')) {
    if (!originalListeners.uncaughtException.includes(listener)) {
      process.off('uncaughtException', listener);
    }
  }
  for (const listener of process.listeners('unhandledRejection')) {
    if (!originalListeners.unhandledRejection.includes(listener)) {
      process.off('unhandledRejection', listener);
    }
  }
  mockParentPort.removeAllListeners('message');
  mockFrameBus.removeAllListeners('frame');
});

describe('subagentWorkerEntry 真实入口装配', () => {
  it('模块加载完成即发送就绪握手', () => {
    expect(mockFrames).toContainEqual(
      expect.objectContaining({ t: 'event', name: WORKER_RPC_READY_EVENT }),
    );
  });

  it('ping 与 planSpawn 经真实 RPC 链路往返', async () => {
    await expect(callEntry('ping', 'pong')).resolves.toMatchObject({ t: 'ok', v: 'pong' });
    const plan = await callEntry('planSpawn', { requested: 1 });
    expect(plan.t).toBe('ok');
    if (plan.t === 'ok') {
      expect(plan.v).toMatchObject({
        allowed: true,
        granted: 1,
        requested: 1,
        reason: 'within-limit',
      });
    }
  });
});
