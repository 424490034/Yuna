/**
 * @jest-environment node
 */
// info 真实 worker_threads 冒烟：就绪握手、握手超时、错误元数据往返、toModelOutput RPC 往返、心跳卡死

import { getEventListeners } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

jest.mock('../../chat/ideYunaSettingsStore', () => ({
  readIdeYunaAgentSettings: () => ({}),
}));

import {
  createNodeSubagentWorkerHandle,
  runSubagentTurnOnWorker,
} from './subagentWorkerHost';
import type { SubagentWorkerLease } from './subagentWorkerPoolCore';
import { WORKER_RPC_HEARTBEAT_EVENT } from './workerRpcCore';
import type { WorkerTurnOutcome, WorkerTurnRequest } from './subagentWorkerTurnCore';

/** 就绪 worker 夹具（手写最小 RPC 协议，覆盖错误与工具结果往返） */
const READY_WORKER_SOURCE = `
const { parentPort } = require('node:worker_threads');
if (!parentPort) throw new Error('no parentPort');
let nextId = 1000;
const pending = new Map();
parentPort.on('message', (frame) => {
  if (frame.t === 'ok' || frame.t === 'err') {
    const settle = pending.get(frame.id);
    if (settle) {
      pending.delete(frame.id);
      settle(frame);
    }
    return;
  }
  if (frame.t !== 'call') return;
  if (frame.m === 'ping') {
    parentPort.postMessage({ t: 'ok', id: frame.id, v: frame.a[0] });
    return;
  }
  if (frame.m === 'boom') {
    parentPort.postMessage({ t: 'err', id: frame.id, e: {
      name: 'ApiError', message: '请求过于频繁', statusCode: 429, code: 'rate_limited',
      cause: { name: 'Error', message: '认证失败', statusCode: 401 },
    } });
    return;
  }
  if (frame.m === 'runTurn') {
    const callId = nextId++;
    pending.set(callId, (reply) => {
      parentPort.postMessage({ t: 'ok', id: frame.id, v: { status: 'done', steps: 1, text: JSON.stringify(reply.v) } });
    });
    parentPort.postMessage({ t: 'call', id: callId, m: 'host.executeTool', a: [
      { call: { id: 'c1', name: 'read', args: { path: 'a.ts' } }, step: 0 },
    ] });
    return;
  }
  parentPort.postMessage({ t: 'ok', id: frame.id, v: true });
});
parentPort.postMessage({ t: 'event', name: 'worker-ready', p: { pid: process.pid } });
setInterval(() => {}, 1 << 30);
`;

/** 静默 worker 夹具（永不发就绪握手，验证启动超时） */
const SILENT_WORKER_SOURCE = `
const { parentPort } = require('node:worker_threads');
if (!parentPort) throw new Error('no parentPort');
parentPort.on('message', () => {});
setInterval(() => {}, 1 << 30);
`;

/** 测试用临时目录与夹具路径 */
let tempDir = '';
let readyWorkerPath = '';
let silentWorkerPath = '';

/** 写入夹具脚本 */
function writeFixture(name: string, source: string): string {
  const file = path.join(tempDir, name);
  writeFileSync(file, source, 'utf8');
  return file;
}

/** 可编排假租约（心跳与注册顺序测试用） */
interface FakeLease extends SubagentWorkerLease {
  /** 记录调用顺序 */
  calls: string[];
  /** 触发事件 */
  emit(name: string, payload: unknown): void;
  /** 是否已终止 */
  readonly terminated: boolean;
}

/** 创建假租约（可指定注册失败的方法以验证清理路径） */
function createFakeLease(
  runTurn: () => Promise<WorkerTurnOutcome>,
  options: { failHandleOn?: string } = {},
): FakeLease {
  let released = false;
  let terminated = false;
  let eventHandler: ((name: string, payload: unknown) => void) | undefined;
  const calls: string[] = [];
  const lease: FakeLease = {
    workerId: 'fake-worker',
    calls,
    call<T>(method: string): Promise<T> {
      calls.push(`call:${method}`);
      if (method === 'runTurn') {
        return runTurn() as Promise<T>;
      }
      return Promise.resolve(undefined as T);
    },
    onEvent(handler) {
      eventHandler = handler;
      return () => {
        calls.push('detach');
        if (eventHandler === handler) {
          eventHandler = undefined;
        }
      };
    },
    handle(method) {
      calls.push(`handle:${method}`);
      if (options.failHandleOn === method) {
        throw new Error('注册失败');
      }
    },
    unhandle() {
      calls.push('unhandle');
    },
    onExit() {
      return () => undefined;
    },
    async terminate() {
      terminated = true;
    },
    release() {
      released = true;
    },
    get released() {
      return released;
    },
    emit(name, payload) {
      eventHandler?.(name, payload);
    },
    get terminated() {
      return terminated;
    },
  };
  return lease;
}

/** 最小轮次请求（不会真正发起模型调用） */
function createTurnRequest(): WorkerTurnRequest {
  return {
    messages: [{ role: 'user', content: '测试' }],
    maxSteps: 1,
    model: {
      runtimeConfig: {
        providerKey: 'test',
        accountId: 'test',
        modelId: 'test',
        modelRef: 'test/test',
        baseUrl: 'https://example.invalid/v1',
        apiKey: 'sk-test',
        apiProtocol: 'openai-completions',
        vendorId: 'test',
      },
      systemPrompt: '测试',
      toolDefinitions: [],
    },
  };
}

beforeAll(() => {
  tempDir = mkdtempSync(path.join(os.tmpdir(), 'subagent-worker-smoke-'));
  readyWorkerPath = writeFixture('ready-worker.js', READY_WORKER_SOURCE);
  silentWorkerPath = writeFixture('silent-worker.js', SILENT_WORKER_SOURCE);
});

afterAll(() => {
  if (tempDir) {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

describe('subagentWorkerHost 真实 worker 冒烟', () => {
  it('就绪握手完成后可调用 worker 方法', async () => {
    const handle = await createNodeSubagentWorkerHandle('smoke-ready', {
      entryPath: readyWorkerPath,
      readyTimeoutMs: 2_000,
    });
    try {
      expect(handle.isHealthy()).toBe(true);
      await expect(handle.call<string>('ping', 'pong')).resolves.toBe('pong');
    } finally {
      await handle.terminate('测试结束');
    }
  });

  it('就绪握手超时：reject 带 code 并终止 worker', async () => {
    const startedAt = Date.now();
    await expect(
      createNodeSubagentWorkerHandle('smoke-silent', {
        entryPath: silentWorkerPath,
        readyTimeoutMs: 100,
      }),
    ).rejects.toMatchObject({ code: 'WORKER_READY_TIMEOUT' });
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(90);
  });

  it('错误元数据跨真实 worker 往返：statusCode/code/cause 保留', async () => {
    const handle = await createNodeSubagentWorkerHandle('smoke-error', {
      entryPath: readyWorkerPath,
      readyTimeoutMs: 2_000,
    });
    try {
      let caught: unknown;
      try {
        await handle.call('boom');
      } catch (error) {
        caught = error;
      }
      expect(caught).toMatchObject({ statusCode: 429, code: 'rate_limited' });
      expect((caught as Error).cause).toBeInstanceOf(Error);
      expect((caught as Error).cause).toMatchObject({ statusCode: 401 });
    } finally {
      await handle.terminate('测试结束');
    }
  });

  it('toModelOutput 结果跨真实 worker 的 RPC 响应完整保留', async () => {
    const handle = await createNodeSubagentWorkerHandle('smoke-model-output', {
      entryPath: readyWorkerPath,
      readyTimeoutMs: 2_000,
    });
    try {
      handle.handle('host.executeTool', () => ({
        output: 'raw-output',
        modelOutput: { type: 'text', value: '模型视图' },
      }));
      const outcome = await handle.call<{ text: string }>('runTurn', {
        turnId: 'turn-1',
        request: createTurnRequest(),
      });
      expect(JSON.parse(outcome.text)).toEqual({
        output: 'raw-output',
        modelOutput: { type: 'text', value: '模型视图' },
      });
    } finally {
      await handle.terminate('测试结束');
    }
  });
});

describe('runSubagentTurnOnWorker 租约顺序与心跳', () => {
  it('宿主桥先注册再发起 runTurn，且共享租约在响应后不提前归还', async () => {
    const lease = createFakeLease(async () => {
      expect(lease.released).toBe(false);
      return { status: 'done', steps: 1, text: '完成' };
    });
    const outcome = await runSubagentTurnOnWorker({
      turnId: 'turn-order',
      request: createTurnRequest(),
      bridge: { executeTool: async () => ({ output: '' }) },
      lease,
    });
    expect(outcome.text).toBe('完成');
    expect(lease.calls.indexOf('handle:host.beforeModel')).toBeLessThan(
      lease.calls.indexOf('call:runTurn'),
    );
    expect(lease.calls.indexOf('handle:host.executeTool')).toBeLessThan(
      lease.calls.indexOf('call:runTurn'),
    );
    expect(lease.released).toBe(false);
    expect(lease.calls).toContain('unhandle');
  });

  it('心跳持续时正常等待不误杀；心跳停摆后按 code 终止 worker', async () => {
    jest.useFakeTimers();
    const lease = createFakeLease(() => new Promise<WorkerTurnOutcome>(() => undefined));
    const pending = runSubagentTurnOnWorker({
      turnId: 'turn-heartbeat',
      request: createTurnRequest(),
      bridge: { executeTool: async () => ({ output: '' }) },
      lease,
    });
    // info 前 5 个心跳周期持续上报，任务不被判定卡死
    for (let index = 0; index < 5; index += 1) {
      jest.advanceTimersByTime(15_000);
      lease.emit(WORKER_RPC_HEARTBEAT_EVENT, { turnId: 'turn-heartbeat' });
      await Promise.resolve();
    }
    expect(lease.terminated).toBe(false);
    // info 停止心跳后超过阈值：看门狗中止并终止 worker
    jest.advanceTimersByTime(75_000);
    await expect(pending).rejects.toMatchObject({ code: 'WORKER_TURN_STALLED' });
    expect(lease.terminated).toBe(true);
    jest.useRealTimers();
  });

  it('请求安全化抛异常：不创建定时器/监听，也不发起 runTurn', async () => {
    jest.useFakeTimers();
    const lease = createFakeLease(async () => ({ status: 'done', steps: 0, text: '' }));
    const controller = new AbortController();
    const request = createTurnRequest() as WorkerTurnRequest & { boom?: unknown };
    // info 可枚举 getter 在安全化时抛异常，模拟 Proxy/getter 污染
    Object.defineProperty(request, 'boom', {
      enumerable: true,
      get() {
        throw new Error('getter 爆炸');
      },
    });
    await expect(
      runSubagentTurnOnWorker({
        turnId: 'turn-sanitize-throw',
        request,
        bridge: { executeTool: async () => ({ output: '' }) },
        lease,
        signal: controller.signal,
      }),
    ).rejects.toThrow('getter 爆炸');
    expect(lease.calls).toEqual([]);
    expect(lease.released).toBe(false);
    expect(jest.getTimerCount()).toBe(0);
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0);
    jest.useRealTimers();
  });

  it('宿主桥注册抛异常：清理监听/定时器并注销已注册方法', async () => {
    jest.useFakeTimers();
    const lease = createFakeLease(
      async () => ({ status: 'done', steps: 0, text: '' }),
      { failHandleOn: 'host.executeTool' },
    );
    const controller = new AbortController();
    await expect(
      runSubagentTurnOnWorker({
        turnId: 'turn-register-throw',
        request: createTurnRequest(),
        bridge: { executeTool: async () => ({ output: '' }) },
        lease,
        signal: controller.signal,
      }),
    ).rejects.toThrow('注册失败');
    expect(lease.calls).not.toContain('call:runTurn');
    expect(lease.calls).toContain('handle:host.beforeModel');
    expect(lease.calls.filter((call) => call === 'unhandle')).toHaveLength(2);
    expect(lease.calls).toContain('detach');
    expect(jest.getTimerCount()).toBe(0);
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0);
    jest.useRealTimers();
  });
});
