/**
 * @jest-environment jsdom
 */
/**
 * 官方 api-remotes 客户端 bundle 激活回归：真实 bundle 经宿主 $mount 挂载
 * session 等 Remote 命名空间，官方 session-controller 依赖的 control 流不再退化为 Promise。
 */
import fs from 'node:fs';
import path from 'node:path';
import { activateDshClientModule, resetDshClientActivationsForTest } from '../dshClientActivator';
import { createDshPluginContext } from '../dshContextShim';
import { registerDshPlaceholderModules, resetDshModulesForTest } from '../dshModuleRegistry';
import {
  clearPluginClientCache,
  configurePluginClientModuleEvaluator,
  configurePluginClientSourceFetcher,
} from '../../pluginClientLoader';
import { IpcMainKey } from '../../../../../../../agent-chat/src/vendor/main/consts';

/** 官方 Remote 装配包的真实客户端 bundle 源码 */
const API_REMOTES_CLIENT_SOURCE = fs.readFileSync(
  path.join(process.cwd(), 'node_modules', '@deepseek-ai', 'dsh-api-remotes', 'lib', 'client.js'),
  'utf8',
);

/** 官方 session-controller 的真实客户端 bundle 源码 */
const SESSION_CONTROLLER_CLIENT_SOURCE = fs.readFileSync(
  path.join(process.cwd(), 'node_modules', '@deepseek-ai', 'dsh-api-session-controller', 'lib', 'client.js'),
  'utf8',
);

/** session-controller 包的客户端模块依赖声明（官方 dsh.client） */
const SESSION_CONTROLLER_CLIENT_DECLARATION = (
  JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'node_modules', '@deepseek-ai', 'dsh-api-session-controller', 'package.json'),
      'utf8',
    ),
  ) as { dsh?: { client?: { inject?: string[]; external?: string[] } } }
).dsh?.client ?? {};

/** 渲染层 IPC 替身（记录 attach/detach，并允许测试推送流帧） */
interface FakeRendererIpc {
  /** 通道监听表 */
  listeners: Map<string, Set<(...args: unknown[]) => void>>;
  /** 发往主进程的调用记录 */
  invokes: Array<{ channel: string; payload?: unknown }>;
  /** 注册监听 */
  on: (channel: string, listener: (...args: unknown[]) => void) => () => void;
  /** 调用主进程处理器（全部成功确认） */
  invokeMessage: jest.Mock;
  /** 向指定通道推送一帧 */
  emit: (channel: string, payload: unknown) => void;
}

/**
 * 安装渲染层 IPC 替身
 *
 * @returns IPC 替身
 */
function installFakeIpc(): FakeRendererIpc {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const ipc: FakeRendererIpc = {
    listeners,
    invokes: [],
    on: (channel, listener) => {
      const set = listeners.get(channel) ?? new Set<(...args: unknown[]) => void>();
      set.add(listener);
      listeners.set(channel, set);
      return () => {
        set.delete(listener);
      };
    },
    invokeMessage: jest.fn(async (channel: string, args?: unknown[]) => {
      ipc.invokes.push({ channel, payload: args?.[0] });
      return true;
    }),
    emit: (channel, payload) => {
      for (const listener of listeners.get(channel) ?? []) {
        listener(payload);
      }
    },
  };
  window.electron = { ipcRenderer: ipc } as unknown as typeof window.electron;
  return ipc;
}

beforeEach(() => {
  resetDshClientActivationsForTest();
  resetDshModulesForTest();
  clearPluginClientCache();
  configurePluginClientSourceFetcher(async () => API_REMOTES_CLIENT_SOURCE);
  configurePluginClientModuleEvaluator(async (source: string) => {
    new Function(source)();
    return {};
  });
});

afterEach(() => {
  configurePluginClientSourceFetcher(null);
  configurePluginClientModuleEvaluator(null);
  clearPluginClientCache();
  resetDshModulesForTest();
  resetDshClientActivationsForTest();
  window.electron = undefined;
});

describe('官方 api-remotes 客户端 bundle 激活', () => {
  it('挂载 session 命名空间，control 返回经宿主 IPC 桥接的异步可迭代流', async () => {
    const ipc = installFakeIpc();
    const result = await activateDshClientModule(
      'bundle:api-remotes',
      'http://127.0.0.1:7100/client.js',
      undefined,
      { packageName: '@deepseek-ai/dsh-api-remotes' },
    );
    expect(result.ok).toBe(true);
    try {
      const bundle = createDshPluginContext('test:api-remotes-consumer');
      const namespace = (bundle.ctx.get as (name: string) => unknown)('remote.session') as {
        control: (signal: AbortSignal) => AsyncIterable<unknown>;
      } | undefined;
      expect(namespace).toBeDefined();
      expect(typeof namespace?.control).toBe('function');

      const controller = new AbortController();
      const iterator = namespace!.control(controller.signal)[Symbol.asyncIterator]();
      const pending = iterator.next();
      for (let index = 0; index < 8; index += 1) {
        await Promise.resolve();
      }
      const attach = ipc.invokes.find((call) => call.channel === IpcMainKey.DshRemoteStreamAttach);
      const request = attach?.payload as { streamId: string; namespace: string; method: string; args: unknown[] };
      expect(request).toMatchObject({ namespace: 'session', method: 'control', args: [] });
      ipc.emit(IpcMainKey.DshRemoteStreamFrame, {
        streamId: request.streamId,
        seq: 0,
        value: { type: 'baseline', value: { projections: {} } },
      });
      await expect(pending).resolves.toEqual({
        done: false,
        value: { type: 'baseline', value: { projections: {} } },
      });
      await iterator.return?.(undefined);
      controller.abort();
    } finally {
      for (const dispose of result.disposers) {
        await Promise.resolve(dispose());
      }
    }
  });

  it('官方 session-controller 在 api-remotes 之后激活，control 流经 IPC 挂载且不再报旧 TypeError', async () => {
    const ipc = installFakeIpc();
    configurePluginClientSourceFetcher(async (url) =>
      url.includes('session-controller') ? SESSION_CONTROLLER_CLIENT_SOURCE : API_REMOTES_CLIENT_SOURCE,
    );
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const remotes = await activateDshClientModule(
      'bundle:api-remotes',
      'http://127.0.0.1:7100/client.js',
      undefined,
      { packageName: '@deepseek-ai/dsh-api-remotes' },
    );
    expect(remotes.ok).toBe(true);
    registerDshPlaceholderModules(
      [
        ...(SESSION_CONTROLLER_CLIENT_DECLARATION.inject ?? []),
        ...(SESSION_CONTROLLER_CLIENT_DECLARATION.external ?? []),
      ],
      'bundle:session-controller',
    );
    window.yunaShell = {
      invoke: jest.fn(async (channel: string) =>
        channel === 'cordis:remoteCall'
          ? { ok: false, error: { code: 'gateway/not-found', message: 'test remote unavailable' } }
          : { ok: false, error: 'unhandled-channel' },
      ),
    } as unknown as Window['yunaShell'];
    try {
      const session = await activateDshClientModule(
        'bundle:session-controller',
        'http://127.0.0.1:7101/session-controller/client.js',
        undefined,
        { packageName: '@deepseek-ai/dsh-api-session-controller' },
      );
      expect({ ok: session.ok, error: session.error }).toEqual({ ok: true, error: undefined });
      for (let index = 0; index < 12; index += 1) {
        await Promise.resolve();
      }
      const attach = ipc.invokes.find((call) => call.channel === IpcMainKey.DshRemoteStreamAttach);
      expect(attach?.payload).toMatchObject({ namespace: 'session', method: 'control' });
      const controlFailure = errorSpy.mock.calls.some((call) =>
        call.some((part) => typeof part === 'string' && part.includes('control stream failed')),
      );
      expect(controlFailure).toBe(false);
      for (const dispose of session.disposers) {
        await Promise.resolve(dispose());
      }
    } finally {
      errorSpy.mockRestore();
      window.yunaShell = undefined;
      for (const dispose of remotes.disposers) {
        await Promise.resolve(dispose());
      }
    }
  });
});
