/**
 * @jest-environment node
 */
// info Edge 会话运行时可调配置测试：代理/UA 落地成功后才提交内存配置，失败保持既有状态

import type { Session } from 'electron';

import { EdgeSessionConfig } from './edgeSession';

/** 受控 Electron session 桩：仅实现 configure 与 applyRuntimeConfig 触达的方法 */
function createSessionStub(): {
  session: Session;
  setUserAgent: jest.Mock;
  setProxy: jest.Mock;
} {
  const setUserAgent = jest.fn();
  const setProxy = jest.fn(async () => undefined);
  const stub = {
    setCertificateVerifyProc: jest.fn(),
    setPermissionRequestHandler: jest.fn(),
    setPermissionCheckHandler: jest.fn(),
    webRequest: {
      onBeforeRequest: jest.fn(),
      onBeforeSendHeaders: jest.fn(),
    },
    setUserAgent,
    setProxy,
  };
  return { session: stub as unknown as Session, setUserAgent, setProxy };
}

describe('EdgeSessionConfig.applyRuntimeConfig', () => {
  it('应用成功后提交运行时配置并调用 setProxy/setUserAgent', async () => {
    const { session, setUserAgent, setProxy } = createSessionStub();
    const config = new EdgeSessionConfig();
    config.configure(session);

    const result = await config.applyRuntimeConfig({
      userAgent: 'Agent/1.0',
      proxyMode: 'direct',
    });

    expect(result).toEqual({ ok: true });
    expect(setProxy).toHaveBeenCalledWith({ mode: 'direct' });
    expect(setUserAgent).toHaveBeenCalledWith(
      'Agent/1.0',
      undefined,
    );
    expect(config.getRuntimeConfig().userAgent).toBe('Agent/1.0');
    expect(config.getRuntimeConfig().proxyMode).toBe('direct');
  });

  it('代理应用失败时不提交配置并诚实失败', async () => {
    const { session, setUserAgent, setProxy } = createSessionStub();
    const config = new EdgeSessionConfig();
    config.configure(session);
    await config.applyRuntimeConfig({
      userAgent: 'Before/1.0',
      proxyMode: 'system',
    });
    setProxy.mockRejectedValueOnce(new Error('proxy boom'));

    // info 记录失败前调用次数（configure 阶段会先设置一次权威 UA）
    const userAgentCallsBefore = setUserAgent.mock.calls.length;

    const result = await config.applyRuntimeConfig({
      userAgent: 'After/2.0',
      proxyMode: 'direct',
    });

    expect(result).toMatchObject({
      ok: false,
      error: expect.stringContaining('proxy-apply-failed'),
    });
    // info 失败时内存配置与 UA 均保持失败前状态，避免回执与实际生效值不一致
    expect(config.getRuntimeConfig().userAgent).toBe('Before/1.0');
    expect(config.getRuntimeConfig().proxyMode).toBe('system');
    expect(setUserAgent).toHaveBeenCalledTimes(userAgentCallsBefore);
  });

  it('请求头非法或自定义代理缺规则时在校验阶段失败', async () => {
    const { session, setProxy } = createSessionStub();
    const config = new EdgeSessionConfig();
    config.configure(session);

    await expect(
      config.applyRuntimeConfig({ extraHeadersText: 'bad-line' }),
    ).resolves.toEqual({ ok: false, error: 'invalid-header-line' });
    await expect(
      config.applyRuntimeConfig({ proxyMode: 'custom' }),
    ).resolves.toEqual({ ok: false, error: 'proxy-rules-required' });
    expect(setProxy).not.toHaveBeenCalled();
  });
});
