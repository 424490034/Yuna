/**
 * browserRpc 测试 — 跨窗口打开设置页的导航白名单、旧 id 重定向与 tab 深链。
 */

/** 宿主广播 mock（记录发送的设置页导航参数） */
const mockSendToHostWindow = jest.fn((..._args: unknown[]) => true);

/** 宿主窗口查找 mock（不前置窗口，聚焦行为不影响导航断言） */
const mockGetYunaWindowById = jest.fn((..._args: unknown[]) => undefined);

jest.mock('../../../../aiRuntime/ide/browser/browserControl', () => ({
  sendToHostWindow: (...args: unknown[]) => mockSendToHostWindow(...args),
  resolveBrowserCommandResult: () => true,
}));

jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  resolveYunaWindowHostId: () => 'host-1',
  getYunaWindowById: (...args: unknown[]) => mockGetYunaWindowById(...args),
}));

import handle, { type IdeBrowserRpcReq } from '../browserRpc';

/** 调用方窗口身份（browserRpc 要求非空） */
const CALLER_WIN_ID = 'caller-1';

/** 构造 RPC 入参（仅填充浏览器联动需要的 requestBody.body） */
function makeProps(body: IdeBrowserRpcReq): Parameters<typeof handle>[0] {
  return { requestBody: { body } } as unknown as Parameters<typeof handle>[0];
}

/** 发起一次 requestOpenSettings 调用 */
async function requestOpenSettings(nav: unknown) {
  return handle(
    makeProps({
      action: 'requestOpenSettings',
      args: [nav],
      yunaWinId: CALLER_WIN_ID,
    }),
  );
}

beforeEach(() => {
  mockSendToHostWindow.mockClear();
  mockGetYunaWindowById.mockClear();
});

describe('browserRpc requestOpenSettings 导航白名单', () => {
  it('旧 capabilities 深链映射到生态页来源视图并携带 tab', async () => {
    const result = await requestOpenSettings('capabilities');
    expect(result).toEqual({ ok: true });
    expect(mockSendToHostWindow).toHaveBeenCalledWith(
      'host-1',
      'yuna-shell:openSettingsNav',
      'ecosystem?tab=sources',
    );
  });

  it('旧导航保留对应 tab（appearance → general?tab=appearance）', async () => {
    await requestOpenSettings('appearance');
    expect(mockSendToHostWindow).toHaveBeenCalledWith(
      'host-1',
      'yuna-shell:openSettingsNav',
      'general?tab=appearance',
    );
  });

  it('接受补齐后的一级导航 id', async () => {
    for (const nav of ['knowledge', 'marketplace', 'localModels', 'pet', 'phase7']) {
      mockSendToHostWindow.mockClear();
      const result = await requestOpenSettings(nav);
      expect(result).toEqual({ ok: true });
      expect(mockSendToHostWindow).toHaveBeenCalledWith(
        'host-1',
        'yuna-shell:openSettingsNav',
        nav,
      );
    }
  });

  it('一级导航带合法 tab 深链可落地', async () => {
    const result = await requestOpenSettings('ecosystem?tab=sources');
    expect(result).toEqual({ ok: true });
    expect(mockSendToHostWindow).toHaveBeenCalledWith(
      'host-1',
      'yuna-shell:openSettingsNav',
      'ecosystem?tab=sources',
    );
  });

  it('未知 tab 被丢弃，仅发送一级导航', async () => {
    await requestOpenSettings('ecosystem?tab=unknown');
    expect(mockSendToHostWindow).toHaveBeenCalledWith(
      'host-1',
      'yuna-shell:openSettingsNav',
      'ecosystem',
    );
  });

  it('未知导航 id 被拒绝', async () => {
    const result = await requestOpenSettings('not-a-nav');
    expect(result).toEqual({ ok: false, error: 'invalid-nav' });
    expect(mockSendToHostWindow).not.toHaveBeenCalled();
  });

  it.each(['constructor', '__proto__', 'prototype', 'toString'])(
    '原型键 %s 不绕过白名单',
    async (protoKey) => {
      const result = await requestOpenSettings(protoKey);
      expect(result).toEqual({ ok: false, error: 'invalid-nav' });
      expect(mockSendToHostWindow).not.toHaveBeenCalled();
    },
  );
});
