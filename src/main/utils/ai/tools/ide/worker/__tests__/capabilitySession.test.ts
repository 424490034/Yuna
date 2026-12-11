// info 能力会话构造测试：浏览器截图产物目录指向工作区产物路径
import { isAbsolute, resolve } from 'node:path';

// info 主仓依赖树不含上游引擎包：以虚拟替身提供会话构造用到的 Settings 面
jest.mock(
  '@oh-my-pi/pi-coding-agent',
  () => ({
    Settings: {
      isolated: (overrides: Record<string, unknown>) => ({ overrides }),
    },
  }),
  { virtual: true },
);
// info browser.relayUrl 设置句柄替身：override 直写替身实例的 overrides（真实引擎为运行时层）
jest.mock(
  '@oh-my-pi/pi-coding-agent/tools/browser/settings',
  () => ({
    cfgBrowserRelayUrl: {
      get: (settings: unknown) =>
        (settings as { overrides?: Record<string, unknown> } | null)?.overrides?.[
          'browser.relayUrl'
        ],
      override: (settings: unknown, value: string | undefined) => {
        const record = settings as { overrides: Record<string, unknown> };
        if (value === undefined) {
          delete record.overrides['browser.relayUrl'];
        } else {
          record.overrides['browser.relayUrl'] = value;
        }
      },
    },
  }),
  { virtual: true },
);
import { capabilityBrowserScreenshotDir, createCapabilitySession } from '../capabilitySession';

describe('createCapabilitySession 截图产物目录', () => {
  it('browserScreenshotDir 指向工作区 .yuna/browser-screenshots 绝对路径', () => {
    /** 任意工作目录 */
    const cwd = resolve('fixtures/unit-workspace');
    /** 被测能力会话 */
    const session = createCapabilitySession({ cwd, sessionKey: 'unit-session' });
    expect(session.browserScreenshotDir).toBe(resolve(cwd, '.yuna', 'browser-screenshots'));
    expect(isAbsolute(session.browserScreenshotDir ?? '')).toBe(true);
  });

  it('不同工作目录映射到各自独立的产物目录', () => {
    /** 工作目录 A 的会话 */
    const a = createCapabilitySession({ cwd: resolve('fixtures/ws-a'), sessionKey: 'a' });
    /** 工作目录 B 的会话 */
    const b = createCapabilitySession({ cwd: resolve('fixtures/ws-b'), sessionKey: 'b' });
    expect(a.browserScreenshotDir).not.toBe(b.browserScreenshotDir);
    expect(a.browserScreenshotDir).toBe(capabilityBrowserScreenshotDir(resolve('fixtures/ws-a')));
  });
});

describe('createCapabilitySession relay 端点注入', () => {
  it('settings 不预置写死的 relayUrl（动态端点由探活注入）', () => {
    const session = createCapabilitySession({ cwd: 'fixtures/unit-workspace', sessionKey: 's' });
    const overrides = (session.settings as { overrides: Record<string, unknown> }).overrides;
    expect(overrides['browser.relayUrl']).toBeUndefined();
    expect(overrides['browser.relay']).toBe(true);
  });

  it('setRelayEndpointUrl 把探活端点写进会话设置', () => {
    const session = createCapabilitySession({ cwd: 'fixtures/unit-workspace', sessionKey: 's' });
    session.setRelayEndpointUrl?.('http://127.0.0.1:42521');
    const overrides = (session.settings as { overrides: Record<string, unknown> }).overrides;
    expect(overrides['browser.relayUrl']).toBe('http://127.0.0.1:42521');
  });
});
