// info 反向主机执行器用例：内置浏览器、CUA 可用性、恢复浏览器与结果分类

import { describe, expect, it, jest } from '@jest/globals';

import type { IdeCapabilityHostInvokeFrame } from '../protocol';

/** 构造反向主机请求帧 */
const makeFrame = (
  target: IdeCapabilityHostInvokeFrame['target'],
  request: unknown = { action: 'status' },
): IdeCapabilityHostInvokeFrame => ({
  type: 'host-invoke',
  id: 1,
  invokeId: 'invoke-1',
  sessionKey: 'session-1',
  target,
  request,
});

/** 读取最近一次构造的模拟函数 */
const mockOf = (value: unknown) => value as jest.Mock;

/** 构造成功工具结果 */
const successResult = { content: 'ok', isError: false };

/** 构造业务错误工具结果 */
const businessResult = { content: 'login required', isError: true };

/** 加载独立模块实例并登记线程上下文 */
async function loadExecutor(): Promise<{
  handle: (frame: IdeCapabilityHostInvokeFrame) => Promise<unknown>;
}> {
  jest.resetModules();
  const mod = await import('../capabilityHostExecutor');
  mod.resetCapabilityHostContextsForTest();
  mod.registerCapabilityHostContext('session-1', {
    threadId: 'thread-1',
    workspaceRoot: 'D:/workspace',
  });
  return { handle: mod.handleCapabilityHostInvoke };
}

describe('capabilityHostExecutor', () => {
  it('builtin uses playwright and labels success', async () => {
    jest.doMock('../../../../aiRuntime/ide/browser/playwrightTool', () => ({
      executePlaywrightTool: jest.fn(async () => successResult),
    }));
    const { handle } = await loadExecutor();
    const result = await handle(makeFrame('builtin'));
    expect(result).toEqual({
      content: [{ type: 'text', text: 'ok' }],
      outcome: 'success',
    });
  });

  it('builtin labels business errors without downgrade', async () => {
    jest.doMock('../../../../aiRuntime/ide/browser/playwrightTool', () => ({
      executePlaywrightTool: jest.fn(async () => businessResult),
    }));
    const { handle } = await loadExecutor();
    const result = await handle(makeFrame('builtin'));
    expect(result).toEqual({
      content: [{ type: 'text', text: 'login required' }],
      isError: true,
      outcome: 'business-error',
    });
  });

  it('builtin reports unavailable when playwright is disabled', async () => {
    jest.doMock('../../../../aiRuntime/ide/browser/playwrightTool', () => ({
      executePlaywrightTool: jest.fn(async () => ({
        content: 'disabled',
        isError: true,
      })),
    }));
    const { handle } = await loadExecutor();
    const result = await handle(makeFrame('builtin'));
    expect(result).toMatchObject({ outcome: 'unavailable' });
  });

  it('close action dispatches browser control', async () => {
    const dispatch = mockOf(jest.fn(() => true));
    jest.doMock('../../../../aiRuntime/ide/browser/browserControl', () => ({
      dispatchBrowserControl: dispatch,
    }));
    const { handle } = await loadExecutor();
    const result = await handle(makeFrame('builtin', { action: 'close' }));
    expect(dispatch).toHaveBeenCalledWith('thread-1', { type: 'closeTab' });
    expect(result).toMatchObject({ outcome: 'success' });
  });

  it('cua reports unavailable when disabled', async () => {
    const readHostRowConfig = mockOf(jest.fn(() => ({ enabled: false })));
    jest.doMock('../../../../aiRuntime/ide/plugins/cordis/hostRowConfigStore', () => ({
      readHostRowConfig,
    }));
    const { handle } = await loadExecutor();
    const result = await handle(makeFrame('cua', { code: 'click' }));
    expect(result).toMatchObject({ outcome: 'unavailable' });
    expect(readHostRowConfig).toHaveBeenCalledWith('ui-cua');
  });

  it('cua reports unavailable when provider is not ready', async () => {
    jest.doMock('../../../../aiRuntime/ide/plugins/cordis/hostRowConfigStore', () => ({
      readHostRowConfig: () => ({ enabled: true }),
    }));
    jest.doMock('../../../../aiRuntime/ide/plugins/cordis/cordisRuntime', () => ({
      getRootCtx: () => undefined,
    }));
    const { handle } = await loadExecutor();
    const result = await handle(makeFrame('cua', { code: 'click' }));
    expect(result).toMatchObject({ outcome: 'unavailable' });
  });

  it('restore returns unavailable when selected browser is missing', async () => {
    jest.doMock('../../../../aiRuntime/ide/browser/browserRelayBrowser', () => ({
      detectDefaultBrowser: async () => ({ kind: 'unsupported', label: 'edge' }),
    }));
    const { handle } = await loadExecutor();
    const result = await handle(makeFrame('restore', { relayBrowser: 'edge' }));
    expect(result).toMatchObject({ outcome: 'unavailable' });
  });

  it(
    'restore launches browser and reports unavailable until relay probe times out',
    async () => {
    const spawn = mockOf(jest.fn(() => ({ unref: () => undefined })));
    jest.doMock('node:child_process', () => ({ spawn }));
    jest.doMock('../../../../aiRuntime/ide/browser/browserRelayBrowser', () => ({
      detectDefaultBrowser: async () => ({
        kind: 'edge',
        label: 'Edge',
        exePath: 'C:/edge.exe',
        extensionsUrl: 'https://example.test',
      }),
    }));
    jest.doMock('../../../../aiRuntime/ide/browser/v2/actions', () => ({
      ensureV2BrowserRelayNativeHost: async () => ({ ok: false }),
    }));
    jest.doMock('../../../../ai/tools/ide/worker/browserRelayHost', () => ({
      probeYunaBrowserRelay: async () => ({ connected: false, running: true }),
    }));
    const { handle } = await loadExecutor();
    const result = await handle(makeFrame('restore', { relayBrowser: 'edge' }));
    expect(spawn).toHaveBeenCalledWith('C:/edge.exe', ['https://example.test'], expect.any(Object));
    expect(result).toMatchObject({ outcome: 'unavailable' });
    },
    11_000,
  );

  it('rejects a request without registered context', async () => {
    jest.resetModules();
    const mod = await import('../capabilityHostExecutor');
    mod.resetCapabilityHostContextsForTest();
    await expect(mod.handleCapabilityHostInvoke(makeFrame('builtin'))).rejects.toThrow(
      '主机执行上下文未登记',
    );
  });
});
