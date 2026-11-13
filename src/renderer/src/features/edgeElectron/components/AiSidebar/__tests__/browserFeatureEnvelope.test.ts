// info Edge 侧栏 browser 信封测试：标签页上下文字段、缺失省略与通道隔离
import {
  buildBrowserFeatureEnvelope,
  createBrowserEnvelopeShell,
} from '../utils/browserFeatureEnvelope';
import type { YunaShellApi } from '../utils/browserFeatureEnvelope';

// info 捕获基础壳调用
function createBaseShell(): {
  shell: YunaShellApi;
  invoke: jest.Mock<Promise<unknown>, [string, ...unknown[]]>;
} {
  const invoke = jest.fn(async (_channel: string, ..._args: unknown[]) => ({ ok: true }));
  return {
    shell: {
      invoke,
      subscribeChat: () => () => undefined,
    } as unknown as YunaShellApi,
    invoke,
  };
}

describe('browserFeatureEnvelope', () => {
  it('有当前标签时携带 featureType:browser 与 browserTab', () => {
    const envelope = buildBrowserFeatureEnvelope({
      browserTab: { url: 'https://example.com/a', title: '示例页' },
    });

    expect(envelope).toEqual({
      featureType: 'browser',
      featureContext: { browserTab: { url: 'https://example.com/a', title: '示例页' } },
    });
  });

  it('无标签或缺少 URL 时省略 featureContext', () => {
    expect(buildBrowserFeatureEnvelope({})).toEqual({ featureType: 'browser' });
    expect(buildBrowserFeatureEnvelope({ browserTab: null })).toEqual({ featureType: 'browser' });
    expect(buildBrowserFeatureEnvelope({ browserTab: { url: '   ', title: '空' } })).toEqual({
      featureType: 'browser',
    });
  });

  it('标题缺失时以空字符串补齐，超长字段整体省略', () => {
    const envelope = buildBrowserFeatureEnvelope({
      browserTab: { url: 'https://example.com/a' },
    });
    expect(envelope.featureContext).toEqual({
      browserTab: { url: 'https://example.com/a', title: '' },
    });

    expect(
      buildBrowserFeatureEnvelope({
        browserTab: { url: `https://example.com/${'a'.repeat(2100)}`, title: '超长' },
      }).featureContext,
    ).toBeUndefined();
  });

  it('截图标识随标签页上下文写入，缺失时省略', () => {
    const shot = '.yuna/ide-attachments/1700000000000-abc123-shot.png';
    expect(
      buildBrowserFeatureEnvelope({
        browserTab: { url: 'https://example.com/a', title: '示例页' },
        screenshotId: shot,
      }).featureContext,
    ).toEqual({
      browserTab: { url: 'https://example.com/a', title: '示例页' },
      screenshotId: shot,
    });

    expect(
      buildBrowserFeatureEnvelope({
        browserTab: { url: 'https://example.com/a', title: '示例页' },
        screenshotId: '   ',
      }).featureContext,
    ).toEqual({ browserTab: { url: 'https://example.com/a', title: '示例页' } });
  });

  it('无标签页但存在截图标识时仍携带上下文', () => {
    const shot = '.yuna/ide-attachments/1700000000000-abc123-shot.png';
    expect(buildBrowserFeatureEnvelope({ screenshotId: shot })).toEqual({
      featureType: 'browser',
      featureContext: { screenshotId: shot },
    });
  });

  it('超长截图标识整项省略（避免主进程拒绝信封）', () => {
    const envelope = buildBrowserFeatureEnvelope({
      browserTab: { url: 'https://example.com/a', title: '示例' },
      screenshotId: `.yuna/ide-attachments/${'a'.repeat(200)}`,
    });
    expect(envelope.featureContext).toEqual({
      browserTab: { url: 'https://example.com/a', title: '示例' },
    });
  });

  it('信封壳只拦截 chat/queue 通道并覆盖调用方字段', async () => {
    const { shell, invoke } = createBaseShell();
    const envelopeShell = createBrowserEnvelopeShell(shell, () => ({
      browserTab: { url: 'https://example.com/a', title: '示例页' },
    }));

    await envelopeShell.invoke('chat:send', {
      threadId: 't1',
      featureType: 'terminal',
      featureContext: { mode: 'resident' },
    });
    await envelopeShell.invoke('threads:listLight', { featureType: 'terminal' });
    await envelopeShell.invoke('chat:continue', { threadId: 't1', streamNonce: 5 });

    expect(invoke).toHaveBeenNthCalledWith(1, 'chat:send', {
      threadId: 't1',
      featureType: 'browser',
      featureContext: { browserTab: { url: 'https://example.com/a', title: '示例页' } },
    });
    // info 非信封通道原样透传
    expect(invoke).toHaveBeenNthCalledWith(2, 'threads:listLight', { featureType: 'terminal' });
    expect(invoke).toHaveBeenNthCalledWith(
      3,
      'chat:continue',
      expect.objectContaining({
        threadId: 't1',
        streamNonce: 5,
        featureType: 'browser',
        featureContext: expect.objectContaining({
          browserTab: expect.objectContaining({ url: 'https://example.com/a' }),
        }),
      }),
    );
  });

  it('无标签时信封壳清除调用方残留的 featureContext', async () => {
    const { shell, invoke } = createBaseShell();
    const envelopeShell = createBrowserEnvelopeShell(shell, () => ({}));

    await envelopeShell.invoke('queue:enqueue', {
      threadId: 't1',
      text: '排队',
      featureContext: { browserTab: { url: 'https://old.example', title: '旧' } },
    });

    const payload = invoke.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(payload.featureType).toBe('browser');
    expect(payload).not.toHaveProperty('featureContext');
  });
});
