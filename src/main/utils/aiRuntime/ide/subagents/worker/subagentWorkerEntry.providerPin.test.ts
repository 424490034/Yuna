/**
 * @jest-environment node
 */
// info worker 入口 provider 钉住接线：运行时配置与上游钉住不一致时显式失败，不调用模型

import { EventEmitter } from 'node:events';

import type { WorkerRpcFrame } from './workerRpcCore';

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

// info 模型核心切断：钉住不匹配必须在进入模型调用前失败
jest.mock('./subagentWorkerModelCore', () => ({
  streamWorkerModelStep: jest.fn(async () => ({ text: 'should-not-run', toolCalls: [] })),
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

describe('subagentWorkerEntry provider 钉住', () => {
  it('运行时 provider 与钉住不一致：轮次显式失败', async () => {
    const response = await callEntry('runTurn', {
      turnId: 'turn-pin-mismatch',
      request: {
        messages: [{ role: 'user', content: 'do work' }],
        maxSteps: 1,
        model: {
          runtimeConfig: {
            providerKey: 'provider-b',
            accountId: 'account-b',
            modelId: 'model-b',
            modelRef: 'provider-b/model-b',
            baseUrl: 'https://example.invalid/v1',
            apiKey: 'test-key',
            apiProtocol: 'openai-completions',
            vendorId: 'custom',
          },
          systemPrompt: '',
          toolDefinitions: [],
          pinnedProviderKey: 'provider-a',
        },
      },
    });
    expect(response.t).toBe('err');
    if (response.t === 'err') {
      expect(response.e.message).toContain('provider 钉住校验失败');
      expect(response.e.message).toContain('provider-a');
      expect(response.e.message).toContain('provider-b');
    }
  });
});
