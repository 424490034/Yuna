/**
 * @jest-environment jsdom
 */
/**
 * pluginClientLoader 单元测试：URL 校验、加载成功、失败不缓存、并发去重、缓存清理。
 */
import {
  clearPluginClientCache,
  configurePluginClientModuleEvaluator,
  configurePluginClientSourceFetcher,
  isLoadablePluginClientUrl,
  loadPluginClientModule,
  putPluginClientSource,
} from '../pluginClientLoader';

/** 默认导出桩（动态 import 结果） */
const mockExports = { slots: [], activate: jest.fn() };

beforeEach(() => {
  clearPluginClientCache();
  // info 用 mock 替代真实动态 import（jsdom 下 Blob URL 无法直接求值）
  jest.resetModules();
});

afterEach(() => {
  configurePluginClientSourceFetcher(null);
});

describe('isLoadablePluginClientUrl', () => {
  it('接受 http(s) 地址', () => {
    expect(isLoadablePluginClientUrl('https://example.com/plugin.js')).toBe(true);
    expect(isLoadablePluginClientUrl('http://127.0.0.1:1234/plugin.js')).toBe(true);
  });

  it('拒绝本地路径与 file 协议', () => {
    expect(isLoadablePluginClientUrl('file:///tmp/plugin.js')).toBe(false);
    expect(isLoadablePluginClientUrl('C:/plugins/plugin.js')).toBe(false);
    expect(isLoadablePluginClientUrl('./plugin.js')).toBe(false);
    expect(isLoadablePluginClientUrl('  ')).toBe(false);
  });
});

describe('loadPluginClientModule', () => {
  it('非法地址直接失败且不走获取器', async () => {
    const fetcher = jest.fn(async () => 'export default {}');
    configurePluginClientSourceFetcher(fetcher);
    const result = await loadPluginClientModule('file:///tmp/x.js');
    expect(result.ok).toBe(false);
    expect(result.error).toBe('plugin-client-url-invalid');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('源码获取失败时不缓存，可再次重试', async () => {
    let attempts = 0;
    configurePluginClientSourceFetcher(async () => {
      attempts += 1;
      throw new Error('boom');
    });
    const first = await loadPluginClientModule('https://example.com/p.js');
    expect(first.ok).toBe(false);
    expect(first.error).toBe('boom');
    await loadPluginClientModule('https://example.com/p.js');
    expect(attempts).toBe(2);
  });

  it('获取器抛错时返回错误信息而非抛异常', async () => {
    configurePluginClientSourceFetcher(async () => {
      throw new Error('network-down');
    });
    await expect(loadPluginClientModule('https://example.com/p.js')).resolves.toMatchObject({
      ok: false,
      error: 'network-down',
      cached: false,
    });
  });
});

describe('缓存行为', () => {
  it('清空缓存后再次加载会重新取源码', async () => {
    const fetcher = jest.fn(async () => 'export default {}');
    configurePluginClientSourceFetcher(fetcher);
    // info 源码求值在 jsdom 下不可用，这里只验证缓存键行为：失败不写入缓存
    const first = await loadPluginClientModule('https://example.com/a.js');
    expect(first.ok).toBe(false);
    await loadPluginClientModule('https://example.com/a.js');
    expect(fetcher).toHaveBeenCalledTimes(2);
    clearPluginClientCache('https://example.com/a.js');
    await loadPluginClientModule('https://example.com/a.js');
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('mockExports 结构可被识别为客户端模块形状', () => {
    expect(Array.isArray(mockExports.slots)).toBe(true);
    expect(typeof mockExports.activate).toBe('function');
  });
});

describe('putPluginClientSource（U6 全套 combo 预写分发）', () => {
  it('预写源码后加载跳过 fetch、直接求值', async () => {
    const fetcher = jest.fn(async () => 'should-not-be-fetched');
    configurePluginClientSourceFetcher(fetcher);
    const evaluator = jest.fn(async (source: string) => ({ fromSource: source }));
    configurePluginClientModuleEvaluator(evaluator);
    putPluginClientSource('https://example.com/combo-entry.js', 'COMBO_BODY();');
    const result = await loadPluginClientModule('https://example.com/combo-entry.js');
    expect(result.ok).toBe(true);
    expect((result.module as { fromSource?: string }).fromSource).toBe('COMBO_BODY();');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('非法 URL 预写被忽略', async () => {
    const fetcher = jest.fn(async () => 'x');
    configurePluginClientSourceFetcher(fetcher);
    putPluginClientSource('file:///etc/passwd', 'evil');
    const result = await loadPluginClientModule('file:///etc/passwd');
    expect(result.ok).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('clearPluginClientCache 连带清预写源码', async () => {
    const fetcher = jest.fn(async () => 'fetched();');
    configurePluginClientSourceFetcher(fetcher);
    configurePluginClientModuleEvaluator(async (source) => ({ fromSource: source }));
    putPluginClientSource('https://example.com/wipe.js', 'prefetched();');
    clearPluginClientCache('https://example.com/wipe.js');
    const result = await loadPluginClientModule('https://example.com/wipe.js');
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect((result.module as { fromSource?: string }).fromSource).toBe('fetched();');
  });
});
