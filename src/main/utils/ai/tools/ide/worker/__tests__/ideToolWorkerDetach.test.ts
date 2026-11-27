/**
 * IDE worker 中断后台化测试：
 * - cancel 带 detachTools=true 时保留工具执行（不置中止信号）；
 * - cancel 缺省仍按取消中止工具。
 */

import type { IdeToolWorkerToMainFrame } from '../../protocol';
import { createWorkerRuntime } from '../ideToolWorkerRuntime';

// info 可替换的 read 工具执行体（测试驱动中止语义观测）
let mockReadExecute: (signal: AbortSignal) => Promise<unknown> = async () => ({});

jest.mock(
  '@oh-my-pi/pi-ai',
  () => ({ toolWireSchema: () => ({ type: 'object', properties: {} }) }),
  { virtual: true },
);

jest.mock(
  '@oh-my-pi/pi-coding-agent/tools/computer/supervisor',
  () => ({
    ComputerSupervisor: class {
      async capabilities() {
        return { backend: 'test' };
      }
      async close() {}
    },
  }),
  { virtual: true },
);

jest.mock(
  '@oh-my-pi/pi-coding-agent',
  () => ({
    BUILTIN_TOOLS: {
      read: () => ({
        name: 'read',
        description: 'read tool',
        parameters: {},
        execute: (_id: string, _params: unknown, signal: AbortSignal) => mockReadExecute(signal),
      }),
    },
    HIDDEN_TOOLS: {},
    Settings: { isolated: () => ({ __isolated: true }) },
    VERSION: 'test-version',
  }),
  { virtual: true },
);

jest.mock(
  '@oh-my-pi/pi-coding-agent/async',
  () => ({
    AsyncJobManager: class {
      registerDeliverySink() {
        return () => undefined;
      }
      async dispose() {
        return true;
      }
    },
  }),
  { virtual: true },
);

jest.mock(
  '@oh-my-pi/pi-coding-agent/tools/browser',
  () => ({ createBrowserPrelude: () => ({ name: 'browser', invoke: async () => ({}) }) }),
  { virtual: true },
);

jest.mock(
  '@oh-my-pi/pi-coding-agent/tools/computer',
  () => ({ createComputerPrelude: () => ({ name: 'computer', invoke: async () => ({}) }) }),
  { virtual: true },
);

/** 等待 fire-and-forget 帧处理完成 */
function flush(ms = 0): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('IDE worker 中断后台化', () => {
  const originalBun = (globalThis as { Bun?: unknown }).Bun;

  beforeAll(() => {
    (globalThis as { Bun?: unknown }).Bun = { version: 'test-bun' };
  });

  afterAll(() => {
    (globalThis as { Bun?: unknown }).Bun = originalBun;
  });

  it('cancel 带 detachTools=true 保留执行，不触发中止信号', async () => {
    const frames: IdeToolWorkerToMainFrame[] = [];
    const runtime = createWorkerRuntime((frame) => frames.push(frame));
    let resolveTool: () => void = () => undefined;
    mockReadExecute = (signal) =>
      new Promise((resolve) => {
        resolveTool = () => resolve({ aborted: signal.aborted });
      });

    runtime.dispatch({
      op: 'call',
      id: 7,
      sessionKey: 's-detach',
      cwd: process.cwd(),
      tool: 'read',
      params: {},
    });
    await flush();
    runtime.dispatch({ op: 'cancel', targetId: 7, detachTools: true });
    resolveTool();
    await flush(10);

    const ok = frames.find((frame) => frame.type === 'ok' && frame.id === 7);
    expect(ok).toBeDefined();
    expect((ok as { result?: unknown }).result).toMatchObject({ aborted: false });
  });

  it('cancel 缺省按取消中止工具', async () => {
    const frames: IdeToolWorkerToMainFrame[] = [];
    const runtime = createWorkerRuntime((frame) => frames.push(frame));
    let resolveTool: () => void = () => undefined;
    mockReadExecute = (signal) =>
      new Promise((resolve) => {
        resolveTool = () => resolve({ aborted: signal.aborted });
      });

    runtime.dispatch({
      op: 'call',
      id: 8,
      sessionKey: 's-cancel',
      cwd: process.cwd(),
      tool: 'read',
      params: {},
    });
    await flush();
    runtime.dispatch({ op: 'cancel', targetId: 8 });
    resolveTool();
    await flush(10);

    const ok = frames.find((frame) => frame.type === 'ok' && frame.id === 8);
    expect(ok).toBeDefined();
    expect((ok as { result?: unknown }).result).toMatchObject({ aborted: true });
  });
});
