/**
 * @jest-environment node
 */
// info electronSessionProxyCore 单元测试 — resolveProxy 规则解析与主进程代理探测
import {
  detectElectronSessionProxyActive,
  hasActiveProxyRule,
} from '../electronSessionProxyCore';

const mockResolveProxy = jest.fn<Promise<string>, [string]>();

jest.mock(
  'electron',
  () => ({
    session: {
      defaultSession: {
        resolveProxy: (url: string) => mockResolveProxy(url),
      },
    },
  }),
  { virtual: true },
);

describe('hasActiveProxyRule', () => {
  it('DIRECT 视为无代理', () => {
    expect(hasActiveProxyRule('DIRECT')).toBe(false);
    expect(hasActiveProxyRule('  ')).toBe(false);
  });

  it('PROXY/SOCKS 规则视为命中代理', () => {
    expect(hasActiveProxyRule('PROXY 127.0.0.1:7890')).toBe(true);
    expect(hasActiveProxyRule('SOCKS5 127.0.0.1:1080')).toBe(true);
  });

  it('多规则中任意非 DIRECT 即命中', () => {
    expect(hasActiveProxyRule('DIRECT;PROXY 127.0.0.1:7890')).toBe(true);
    expect(hasActiveProxyRule('DIRECT; DIRECT')).toBe(false);
  });
});

/** 覆写 process.versions.electron（类型声明只读，测试用 defineProperty） */
function setElectronVersion(value: string | undefined): void {
  Object.defineProperty(process.versions, 'electron', {
    value,
    configurable: true,
    writable: true,
  });
}

describe('detectElectronSessionProxyActive', () => {
  const originalElectron = process.versions.electron;

  afterEach(() => {
    jest.clearAllMocks();
    setElectronVersion(originalElectron);
  });

  it('非 Electron 环境不探测并放行', async () => {
    setElectronVersion(undefined);
    await expect(detectElectronSessionProxyActive('https://example.com')).resolves.toBe(false);
    expect(mockResolveProxy).not.toHaveBeenCalled();
  });

  it('主进程命中原生代理时返回 true', async () => {
    setElectronVersion('test');
    mockResolveProxy.mockResolvedValue('PROXY 127.0.0.1:7890');
    await expect(detectElectronSessionProxyActive('https://example.com')).resolves.toBe(true);
    expect(mockResolveProxy).toHaveBeenCalledWith('https://example.com');
  });

  it('主进程直连返回 false', async () => {
    setElectronVersion('test');
    mockResolveProxy.mockResolvedValue('DIRECT');
    await expect(detectElectronSessionProxyActive('https://example.com')).resolves.toBe(false);
  });

  it('解析失败不阻断 WebSocket', async () => {
    setElectronVersion('test');
    mockResolveProxy.mockRejectedValue(new Error('session unavailable'));
    await expect(detectElectronSessionProxyActive('https://example.com')).resolves.toBe(false);
  });
});
