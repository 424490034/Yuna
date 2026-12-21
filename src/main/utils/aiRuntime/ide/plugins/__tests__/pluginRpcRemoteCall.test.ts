/**
 * @jest-environment node
 */
// info 宿主 remote RPC 反射用例：cuaAccess 15 个 Remote 方法经 cordis:remoteCall 可调，
// info 覆盖成功返回、空值归一为 null、参数透传、异常形态与非法入参错误码。
import type { CuaAccessStub } from './helpers/cuaAccessRemoteCallFixture';

// info 模拟 cordis runtime root ctx（仅提供 getRootCtx 可替换）
const mockGetRootCtx = jest.fn<unknown, []>();

jest.mock('../../../../aiRuntime/ide/plugins/cordis/cordisRuntime', () => ({
  ensureCordisHostRuntimeStarted: jest.fn(async () => undefined),
  getRootCtx: () => mockGetRootCtx(),
}));

jest.mock('../../../../nodeServer/server/ideAsync/workspaceRpc', () => ({
  readIdeWorkspaceRoot: () => null,
  readIdeRootForWindow: () => null,
}));

jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastToYunaWindows: () => undefined,
  getYunaWindowById: () => null,
}));

import pluginRpcHandler from '../../../../nodeServer/server/ideAsync/pluginRpc';
import { createCuaAccessStub } from './helpers/cuaAccessRemoteCallFixture';

/** 构造 RPC 入参（headers.host 必填：入口回环校验 fail-closed） */
function makeProps(body: Record<string, unknown>): Parameters<typeof pluginRpcHandler>[0] {
  return { requestBody: { body, headers: { host: '127.0.0.1:10197' } } } as unknown as Parameters<
    typeof pluginRpcHandler
  >[0];
}

/** 调用 cordis:remoteCall 并返回响应 */
async function callRemote(namespace: string, method: string, args: unknown[] = []): Promise<Record<string, unknown>> {
  return (await pluginRpcHandler(
    makeProps({ action: 'cordis:remoteCall', payload: { namespace, method, args } }),
  )) as Record<string, unknown>;
}

describe('cordis:remoteCall 反射 cuaAccess Remote', () => {
  let stub: CuaAccessStub;

  beforeEach(() => {
    stub = createCuaAccessStub();
    mockGetRootCtx.mockReturnValue({
      get: (namespace: string) => (namespace === 'cuaAccess' ? stub.service : undefined),
    });
  });

  afterEach(() => {
    mockGetRootCtx.mockReset();
  });

  test('15 个 cuaAccess 方法全部可经 remoteCall 调用并透传参数', async () => {
    // info 同步返回型方法
    expect(await callRemote('cuaAccess', 'systemInputConfiguration')).toEqual({
      ok: true,
      value: { blocked: true },
    });
    expect(await callRemote('cuaAccess', 'setSystemInputBlocked', [false])).toEqual({
      ok: true,
      value: { blocked: false },
    });
    expect(stub.calls.setSystemInputBlocked).toEqual([[false]]);
    expect(await callRemote('cuaAccess', 'previewAvailable')).toEqual({ ok: true, value: true });
    expect(await callRemote('cuaAccess', 'animationsAvailable')).toEqual({ ok: true, value: true });
    expect(await callRemote('cuaAccess', 'ptcConfiguration')).toEqual({
      ok: true,
      value: { persistent: true, writable: true },
    });
    expect(await callRemote('cuaAccess', 'enablePersistentPtc')).toEqual({ ok: true, value: null });
    expect(stub.calls.enablePersistentPtc).toEqual([[]]);
    expect(await callRemote('cuaAccess', 'applications')).toEqual({
      ok: true,
      value: [{ bundleId: 'com.example.code' }],
    });
    expect(stub.calls.applications).toEqual([[]]);
    expect(await callRemote('cuaAccess', 'systemStatus')).toEqual({
      ok: true,
      value: { platform: 'windows', captureAvailable: true },
    });
    expect(await callRemote('cuaAccess', 'applicationIcons', [['com.example.code']])).toEqual({
      ok: true,
      value: { 'com.example.code': 'data:image/png;base64,AA==' },
    });
    expect(await callRemote('cuaAccess', 'requestPermission', ['screen', 'zh-CN'])).toEqual({
      ok: true,
      value: { granted: true },
    });
    expect(await callRemote('cuaAccess', 'openSettings', ['screen', 'zh-CN'])).toEqual({ ok: true, value: null });
    expect(await callRemote('cuaAccess', 'revoke', ['app-1'])).toEqual({ ok: true, value: null });
    expect(await callRemote('cuaAccess', 'sessionAppIcon', ['session-1', 'com.example.code'])).toEqual({
      ok: true,
      value: 'data:image/png;base64,AA==',
    });
    expect(stub.calls.sessionAppIcon).toEqual([['session-1', 'com.example.code']]);
    expect(await callRemote('cuaAccess', 'retryApproval', ['app-1'])).toEqual({
      ok: true,
      value: { retried: true },
    });
    // info 流方法：remoteCall 反射调用返回 async generator（实际流走 attach IPC）
    const streamResult = await callRemote('cuaAccess', 'sessionApps', ['session-1']);
    expect(streamResult.ok).toBe(true);
    const iterator = streamResult.value as AsyncIterator<unknown>;
    const first = await iterator.next();
    expect(first.done).toBe(false);
    expect(stub.calls.sessionApps).toEqual([['session-1']]);
  });

  test('返回值 undefined 归一为 null', async () => {
    stub.service.openSettings = () => undefined;
    expect(await callRemote('cuaAccess', 'openSettings')).toEqual({ ok: true, value: null });
  });

  test('官方 Typert 描述符直调解析到所属服务，并按声明补齐取消信号', async () => {
    const observedArgs: unknown[] = [];
    let observedSignal: unknown;
    const sessionController = {
      async list(request: unknown, signal: AbortSignal) {
        observedArgs.push(request);
        observedSignal = signal;
        return { items: [], request };
      },
    };
    const descriptors = new Map<string, unknown>([
      [
        'session/list',
        {
          service: 'sessionController',
          method: 'list',
          parameters: [{ name: 'request', wire: 'request', source: 'json' }],
          cancellation: { parameter: 'signal' },
        },
      ],
    ]);
    mockGetRootCtx.mockReturnValue({
      get: (name: string) =>
        name === 'typert'
          ? { local: { get: (endpoint: string) => descriptors.get(endpoint) } }
          : name === 'sessionController'
            ? sessionController
            : undefined,
    });

    const response = await callRemote('session', 'list', [{ filter: 'demo' }]);
    expect(response).toEqual({
      ok: true,
      value: { items: [], request: { filter: 'demo' } },
    });
    expect(observedArgs).toEqual([{ filter: 'demo' }]);
    expect(observedSignal).toBeInstanceOf(AbortSignal);
  });

  test('方法抛错时返回 gateway/remote-threw 错误形态', async () => {
    stub.service.revoke = async () => {
      throw new Error('revoke failed');
    };
    expect(await callRemote('cuaAccess', 'revoke')).toEqual({
      ok: false,
      error: { code: 'gateway/remote-threw', message: 'revoke failed' },
    });
  });

  test('命名空间/方法非法返回 gateway/invalid-call', async () => {
    expect(await callRemote('', 'systemStatus')).toEqual({
      ok: false,
      error: { code: 'gateway/invalid-call', message: 'invalid remote namespace or method' },
    });
    expect(await callRemote('cuaAccess', '')).toEqual({
      ok: false,
      error: { code: 'gateway/invalid-call', message: 'invalid remote namespace or method' },
    });
  });

  test('runtime 未启动返回 gateway/unavailable，未知服务或方法返回 gateway/not-found', async () => {
    mockGetRootCtx.mockReturnValue(undefined);
    expect(await callRemote('cuaAccess', 'systemStatus')).toEqual({
      ok: false,
      error: { code: 'gateway/unavailable', message: 'cordis runtime not started' },
    });

    mockGetRootCtx.mockReturnValue({
      get: () => undefined,
    });
    expect(await callRemote('cuaAccess', 'systemStatus')).toEqual({
      ok: false,
      error: {
        code: 'gateway/not-found',
        message: 'remote endpoint not available: cuaAccess/systemStatus',
      },
    });

    mockGetRootCtx.mockReturnValue({ get: () => stub.service });
    expect(await callRemote('cuaAccess', 'missingMethod')).toEqual({
      ok: false,
      error: {
        code: 'gateway/not-found',
        message: 'remote endpoint not available: cuaAccess/missingMethod',
      },
    });
  });
});
