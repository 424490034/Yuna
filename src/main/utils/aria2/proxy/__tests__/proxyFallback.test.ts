import type SystemProxyDetector from '../../core/SystemProxyDetector';
import {
  classifyProxyFailure,
  formatProxyFailureReason,
} from '../failure';
import { normalizeProxySettings } from '../settings';
import { importSystemProxy, resolveSystemProxy } from '../systemProxy';
import { validateProxySettings } from '../validation';
import type { ProxySettings } from '../types';

/**
 * 创建代理设置
 * @param patch 覆盖字段
 * @returns 设置
 */
const createSettings = (patch: Partial<ProxySettings> = {}): ProxySettings =>
  normalizeProxySettings({
    enabled: true,
    protocol: 'http',
    host: '127.0.0.1',
    port: 8080,
    bypass: ['localhost'],
    scopes: {
      download: true,
      updateApp: false,
      updateTrackers: false,
      plugins: false,
    },
    ...patch,
  });

/**
 * 创建系统代理检测器
 * @param proxyUrl 检测结果
 * @returns 检测器
 */
const createDetector = (proxyUrl: string | null): SystemProxyDetector =>
  ({
    detect: jest.fn().mockResolvedValue(proxyUrl ? { proxyUrl } : null),
  }) as unknown as SystemProxyDetector;

describe('系统代理与 PAC 降级', () => {
  it('未检测到系统代理时回退直连并说明 PAC 边界', async () => {
    const resolution = await resolveSystemProxy(createDetector(null), {});
    expect(resolution.result).toBeNull();
    expect(resolution.source).toBe('none');
    expect(resolution.reason).toContain('PAC');
    expect(resolution.reason).toContain('直连');
  });

  it('系统代理不可解析时回退环境变量代理', async () => {
    const resolution = await resolveSystemProxy(createDetector('ftp://bad'), {
      HTTPS_PROXY: 'http://127.0.0.1:7890',
    });
    expect(resolution.source).toBe('environment');
    expect(resolution.result).toMatchObject({
      protocol: 'http',
      host: '127.0.0.1',
      port: 7890,
    });
    expect(resolution.reason).toContain('无法解析');
  });

  it('解析系统 SOCKS5 与认证信息', async () => {
    const resolution = await resolveSystemProxy(
      createDetector('socks5://user:pass@127.0.0.1:1080'),
      {},
    );
    expect(resolution.source).toBe('system');
    expect(resolution.result).toMatchObject({
      protocol: 'socks5',
      host: '127.0.0.1',
      port: 1080,
      user: 'user',
      password: 'pass',
    });
  });

  it('环境变量全部不可用时返回直连结果', async () => {
    const resolution = await resolveSystemProxy(createDetector(null), {
      HTTP_PROXY: 'not a url',
    });
    expect(resolution.result).toBeNull();
    expect(await importSystemProxy(createDetector(null), {})).toBeNull();
  });
});

describe('非法代理设置', () => {
  it('拒绝非法协议、主机、端口与凭据', () => {
    const invalidProtocol = {
      ...createSettings(),
      protocol: 'ftp',
    } as unknown as ProxySettings;
    expect(validateProxySettings(invalidProtocol)).toMatchObject({
      ok: false,
      code: 'INVALID_PROTOCOL',
    });
    expect(
      validateProxySettings(createSettings({ host: 'http://bad host' })),
    ).toMatchObject({ ok: false, code: 'INVALID_HOST' });
    const invalidPort = { ...createSettings(), port: 0 };
    expect(validateProxySettings(invalidPort)).toMatchObject({
      ok: false,
      code: 'INVALID_PORT',
    });
    expect(
      validateProxySettings(createSettings({ user: 'bad\nuser' })),
    ).toMatchObject({ ok: false, code: 'INVALID_CREDENTIALS' });
  });

  it('拒绝非法绕过规则与空作用域', () => {
    expect(
      validateProxySettings(createSettings({ bypass: ['http://bad'] })),
    ).toMatchObject({ ok: false, code: 'INVALID_BYPASS' });
    expect(
      validateProxySettings(
        createSettings({
          scopes: {
            download: false,
            updateApp: false,
            updateTrackers: false,
            plugins: false,
          },
        }),
      ),
    ).toMatchObject({ ok: false, code: 'NO_SCOPES' });
  });

  it('关闭代理时直接通过校验', () => {
    expect(
      validateProxySettings(createSettings({ enabled: false })),
    ).toMatchObject({ ok: true, code: 'PROXY_DISABLED' });
  });
});

describe('代理失败分类', () => {
  it('认证、超时与 PAC 失败给出可恢复建议', () => {
    expect(classifyProxyFailure('HTTP 407 Proxy Authentication Required')).toMatchObject(
      { kind: 'auth', recoverable: true },
    );
    expect(classifyProxyFailure('connect timed out')).toMatchObject({
      kind: 'timeout',
    });
    expect(classifyProxyFailure('PAC 脚本无法解析')).toMatchObject({
      kind: 'pac',
    });
  });

  it('失败原因脱敏并附回退说明', () => {
    const reason = formatProxyFailureReason(
      'ECONNREFUSED http://user:secret@127.0.0.1:8080',
    );
    expect(reason).not.toContain('secret');
    expect(reason).toContain('回退');
    expect(reason).toContain('直连');
  });
});
