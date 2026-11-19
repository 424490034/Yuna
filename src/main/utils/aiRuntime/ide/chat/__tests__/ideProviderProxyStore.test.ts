/**
 * ideProviderProxyStore — 「网络代理」域设置读取与归并核心测试
 *
 * 覆盖 readGlobalProxySettings 形状判定，以及 resolveIdeProviderProxy /
 * resolveIdeProviderFetch 的覆盖归并、env NO_PROXY 合并、环境变量回退链
 * 与「设置页 > env、直连压过 env」优先级语义。
 */
import { StoreStorageKey } from '../../../../../consts';
import { getIdeYunaSettingsStore } from '../ideYunaSettingsStore';
import {
  oauthKindProviderKey,
  readGlobalProxySettings,
  resolveIdeProviderProxy,
  resolveIdeProviderFetch,
} from '../ideProviderProxyStore';
import { systemProxyFetch } from '../../../observability/customFetch';

/** 代理环境变量链键集合（每例前置清理、afterAll 还原，防宿主机 env 污染判定） */
const PROXY_ENV_KEYS = [
  'NO_PROXY',
  'no_proxy',
  'YUNA_PROXY',
  'HTTPS_PROXY',
  'https_proxy',
  'ALL_PROXY',
  'all_proxy',
] as const;

/** 每例前置：清空共享 store 与代理环境变量 */
const SAVED_ENV: Record<string, string | undefined> = {};

beforeEach(() => {
  getIdeYunaSettingsStore().delete(StoreStorageKey.IdeYunaSettingsStore);
  for (const key of PROXY_ENV_KEYS) {
    SAVED_ENV[key] = process.env[key];
    delete process.env[key];
  }
  // info 清理可能残留的提供商专属键（YUNA_PROXY_* 前缀）
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('YUNA_PROXY_')) {
      SAVED_ENV[key] = process.env[key];
      delete process.env[key];
    }
  }
});

afterAll(() => {
  // info 还原环境变量，防泄漏到同进程后续测试文件
  for (const [key, value] of Object.entries(SAVED_ENV)) {
    if (value !== undefined) process.env[key] = value;
  }
});

/** 写入全局代理设置快照 */
function writeGlobalProxy(partial: Record<string, unknown>): void {
  getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
    proxySettings: partial,
  });
}

describe('readGlobalProxySettings', () => {
  it('缺失 proxySettings 键时返回 undefined', () => {
    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
      models: { entries: [] },
    });
    expect(readGlobalProxySettings()).toBeUndefined();
  });

  it('读取已存储的全局代理对象', () => {
    const proxySettings = { enabled: true, url: 'http://127.0.0.1:7890', noProxy: '' };
    writeGlobalProxy(proxySettings);
    expect(readGlobalProxySettings()).toEqual(proxySettings);
  });

  it('非对象形状返回 undefined', () => {
    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
      proxySettings: 'http://127.0.0.1:7890',
    });
    expect(readGlobalProxySettings()).toBeUndefined();
  });

  it('数组形状返回 undefined', () => {
    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
      proxySettings: [{ enabled: true }],
    });
    expect(readGlobalProxySettings()).toBeUndefined();
  });
});

describe('resolveIdeProviderProxy', () => {
  it('无覆盖且全局关闭时返回 null', () => {
    writeGlobalProxy({ enabled: false, url: '', noProxy: '' });
    expect(resolveIdeProviderProxy(undefined)).toBeNull();
  });

  it('无覆盖时回退全局（启用 + 地址）', () => {
    writeGlobalProxy({ enabled: true, url: 'http://127.0.0.1:7890', noProxy: '' });
    const resolved = resolveIdeProviderProxy(undefined);
    expect(resolved).not.toBeNull();
    expect(resolved?.enabled).toBe(true);
    expect(resolved?.url).toBe('http://127.0.0.1:7890');
  });

  it('自定义覆盖优先于全局', () => {
    writeGlobalProxy({ enabled: true, url: 'http://global:1', noProxy: '' });
    const resolved = resolveIdeProviderProxy({ mode: 'custom', url: 'socks5://c:1080' });
    expect(resolved?.url).toBe('socks5://c:1080');
  });

  it('全局关闭但开启跟随系统代理 → 返回系统代理标记（压过环境变量）', () => {
    writeGlobalProxy({ enabled: false, url: '', noProxy: '', useSystemProxy: true });
    process.env.HTTPS_PROXY = 'http://env-https:1';
    const resolved = resolveIdeProviderProxy(undefined);
    expect(resolved).not.toBeNull();
    expect(resolved?.enabled).toBe(false);
    expect(resolved?.useSystemProxy).toBe(true);
  });

  it('none 覆盖压过跟随系统代理', () => {
    writeGlobalProxy({ enabled: false, url: '', noProxy: '', useSystemProxy: true });
    expect(resolveIdeProviderProxy({ mode: 'none' })).toBeNull();
  });

  it('none 覆盖直连（全局开启也无效）', () => {
    writeGlobalProxy({ enabled: true, url: 'http://global:1', noProxy: '' });
    expect(resolveIdeProviderProxy({ mode: 'none' })).toBeNull();
  });

  it('inherit 覆盖回退全局', () => {
    writeGlobalProxy({ enabled: true, url: 'http://global:1', noProxy: '' });
    const resolved = resolveIdeProviderProxy({ mode: 'inherit' });
    expect(resolved?.url).toBe('http://global:1');
  });

  it('平台覆盖优先于本地 provider 覆盖', () => {
    writeGlobalProxy({ enabled: true, url: 'http://global:1', noProxy: '' });
    const resolved = resolveIdeProviderProxy(
      { mode: 'custom', url: 'http://local:1' },
      { mode: 'custom', url: 'http://platform:1' },
    );
    expect(resolved?.url).toBe('http://platform:1');
  });

  it('合并环境变量 NO_PROXY 并去重', () => {
    writeGlobalProxy({ enabled: true, url: 'http://global:1', noProxy: 'a.com, b.com' });
    process.env.NO_PROXY = 'b.com, c.com';
    const resolved = resolveIdeProviderProxy(undefined);
    expect(resolved?.noProxyRules).toEqual(['a.com', 'b.com', 'c.com']);
  });

  it('环境变量小写 no_proxy 兜底', () => {
    writeGlobalProxy({ enabled: true, url: 'http://global:1', noProxy: '' });
    process.env.no_proxy = 'x.com';
    const resolved = resolveIdeProviderProxy(undefined);
    expect(resolved?.noProxyRules).toEqual(['x.com']);
  });

  it('未启用时即便有环境变量规则也返回 null（调用方走默认链）', () => {
    process.env.NO_PROXY = 'only.env';
    const resolved = resolveIdeProviderProxy(undefined);
    expect(resolved).toBeNull();
  });

  it('oauthKindProviderKey 派生 env 键段（与 provider paradigm 同空间）', () => {
    expect(oauthKindProviderKey('claude')).toBe('anthropic');
    expect(oauthKindProviderKey('antigravity')).toBe('gemini');
    expect(oauthKindProviderKey('codex')).toBe('openai-compatible');
  });

  it('设置页未生效时回退 YUNA_PROXY 环境变量', () => {
    process.env.YUNA_PROXY = 'http://env-global:1';
    const resolved = resolveIdeProviderProxy(undefined);
    expect(resolved?.enabled).toBe(true);
    expect(resolved?.url).toBe('http://env-global:1');
  });

  it('设置页未生效时命中 providerKey 专属 env 键', () => {
    process.env.YUNA_PROXY_ANTHROPIC = 'http://env-anthropic:1';
    process.env.YUNA_PROXY = 'http://env-global:1';
    const resolved = resolveIdeProviderProxy(undefined, undefined, 'anthropic');
    expect(resolved?.url).toBe('http://env-anthropic:1');
  });

  it('env 链继续回退 HTTPS_PROXY → ALL_PROXY', () => {
    process.env.HTTPS_PROXY = 'http://env-https:1';
    expect(resolveIdeProviderProxy(undefined, undefined, 'anthropic')?.url).toBe(
      'http://env-https:1',
    );
    delete process.env.HTTPS_PROXY;
    process.env.ALL_PROXY = 'socks5://env-all:1';
    expect(resolveIdeProviderProxy(undefined, undefined, 'anthropic')?.url).toBe(
      'socks5://env-all:1',
    );
  });

  it('设置页全局代理压过环境变量', () => {
    writeGlobalProxy({ enabled: true, url: 'http://settings:1', noProxy: '' });
    process.env.YUNA_PROXY = 'http://env-global:1';
    const resolved = resolveIdeProviderProxy(undefined);
    expect(resolved?.url).toBe('http://settings:1');
  });

  it('自定义覆盖压过环境变量', () => {
    process.env.YUNA_PROXY = 'http://env-global:1';
    const resolved = resolveIdeProviderProxy({
      mode: 'custom',
      url: 'http://custom:1',
    });
    expect(resolved?.url).toBe('http://custom:1');
  });

  it('覆盖直连压过环境变量（none > env）', () => {
    process.env.YUNA_PROXY = 'http://env-global:1';
    process.env.YUNA_PROXY_ANTHROPIC = 'http://env-anthropic:1';
    expect(resolveIdeProviderProxy({ mode: 'none' })).toBeNull();
    expect(
      resolveIdeProviderProxy({ mode: 'none' }, undefined, 'anthropic'),
    ).toBeNull();
  });

  it('env 生效时仍合并设置页 noProxy 与环境变量 NO_PROXY 规则', () => {
    writeGlobalProxy({ enabled: false, url: '', noProxy: 'internal.corp' });
    process.env.YUNA_PROXY = 'http://env-global:1';
    process.env.NO_PROXY = 'no.env';
    const resolved = resolveIdeProviderProxy(undefined);
    expect(resolved?.url).toBe('http://env-global:1');
    expect(resolved?.noProxyRules).toEqual(['internal.corp', 'no.env']);
  });

  it('env 地址非法时继续链上下一环，全链非法返回 null', () => {
    process.env.YUNA_PROXY = 'ftp://bad:21';
    process.env.HTTPS_PROXY = 'not-a-url';
    expect(resolveIdeProviderProxy(undefined)).toBeNull();
    process.env.HTTPS_PROXY = 'http://env-https:1';
    expect(resolveIdeProviderProxy(undefined)?.url).toBe('http://env-https:1');
  });

  it('providerKey 缺省时跳过专属键仅走全局键', () => {
    process.env.YUNA_PROXY_ANTHROPIC = 'http://env-anthropic:1';
    // info 未传 providerKey → 专属键不参与，无全局键 → 未启用
    expect(resolveIdeProviderProxy(undefined)).toBeNull();
  });
});

describe('resolveIdeProviderFetch', () => {
  const fallback = jest.fn(
    async () => ({ status: 200 }) as unknown as Response
  ) as unknown as typeof globalThis.fetch;

  beforeEach(() => {
    // info jsdom 缺 MessagePort（undici 7 加载依赖），主进程 Node 自带
    (globalThis as { MessagePort?: unknown }).MessagePort ??= class MessagePort {};
  });

  it('未启用代理时返回 fallback 引用', async () => {
    writeGlobalProxy({ enabled: false, url: '', noProxy: '' });
    const result = await resolveIdeProviderFetch(undefined, fallback);
    expect(result).toBe(fallback);
  });

  it('开启跟随系统代理时返回系统代理 fetch', async () => {
    writeGlobalProxy({ enabled: false, url: '', noProxy: '', useSystemProxy: true });
    const result = await resolveIdeProviderFetch(undefined, fallback);
    expect(result).toBe(systemProxyFetch);
  });

  it('启用代理时返回可调用的代理 fetch（非 fallback 引用）', async () => {
    writeGlobalProxy({ enabled: true, url: 'http://127.0.0.1:7890', noProxy: '' });
    const result = await resolveIdeProviderFetch(undefined, fallback);
    expect(result).not.toBe(fallback);
    expect(typeof result).toBe('function');
  });

  it('代理构建失败（socks 裸 Node 环境）时降级 fallback', async () => {
    writeGlobalProxy({ enabled: true, url: 'socks5://127.0.0.1:1080', noProxy: '' });
    const result = await resolveIdeProviderFetch(undefined, fallback);
    expect(result).toBe(fallback);
  });
});
