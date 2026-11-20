// info WebSearch 配置归一化与读取容错测试
// info 覆盖缺 providers / 空对象 / JSON 损坏 / 正常路径
import {
  DEFAULT_WEB_SEARCH_CONFIG,
  WebSearchConfigStore,
  normalizeWebSearchConfig,
  parseStoredWebSearchConfig,
} from '../webSearch';

describe('normalizeWebSearchConfig', () => {
  // info 正常配置原样保留
  it('正常配置原样保留', () => {
    const input = {
      enabled: false,
      defaultSearchProvider: 'deepseek',
      defaultFetchProvider: 'fetch',
      timeoutSeconds: 60,
      providers: [
        {
          id: 'deepseek',
          name: 'DeepSeek 搜索',
          type: 'search' as const,
          apiKey: 'key-1',
          baseUrl: 'https://api.deepseek.com',
          enabled: true,
        },
      ],
    };
    expect(normalizeWebSearchConfig(input)).toEqual(input);
  });

  // info 空对象补齐默认配置
  it('空对象补齐默认配置', () => {
    const config = normalizeWebSearchConfig({});
    expect(config.enabled).toBe(DEFAULT_WEB_SEARCH_CONFIG.enabled);
    expect(config.defaultSearchProvider).toBe(DEFAULT_WEB_SEARCH_CONFIG.defaultSearchProvider);
    expect(config.defaultFetchProvider).toBe(DEFAULT_WEB_SEARCH_CONFIG.defaultFetchProvider);
    expect(config.providers).toHaveLength(DEFAULT_WEB_SEARCH_CONFIG.providers.length);
  });

  // info providers 非数组回退默认
  it('providers 非数组回退默认', () => {
    const config = normalizeWebSearchConfig({ providers: 'broken' });
    expect(Array.isArray(config.providers)).toBe(true);
    expect(config.providers).toHaveLength(DEFAULT_WEB_SEARCH_CONFIG.providers.length);
  });

  // info 缺失顶层字段回退默认值
  it('缺失顶层字段回退默认值', () => {
    const config = normalizeWebSearchConfig({ providers: [] });
    expect(config.enabled).toBe(DEFAULT_WEB_SEARCH_CONFIG.enabled);
    expect(config.defaultSearchProvider).toBe(DEFAULT_WEB_SEARCH_CONFIG.defaultSearchProvider);
    expect(config.defaultFetchProvider).toBe(DEFAULT_WEB_SEARCH_CONFIG.defaultFetchProvider);
    expect(config.providers).toEqual([]);
  });

  // info 非法 provider 行被过滤
  it('过滤结构异常的 provider 行', () => {
    const config = normalizeWebSearchConfig({
      providers: [null, { id: '' }, { id: 'jina', name: '', type: 'search', enabled: true }],
    });
    expect(config.providers).toEqual([
      { id: 'jina', name: 'jina', type: 'search', apiKey: '', baseUrl: '', enabled: true },
    ]);
  });

  // info 检索超时保留并夹取到 1~300 秒
  it('归一化检索超时并在越界时夹取', () => {
    expect(normalizeWebSearchConfig({ timeoutSeconds: 45 }).timeoutSeconds).toBe(45);
    expect(normalizeWebSearchConfig({ timeoutSeconds: 0 }).timeoutSeconds).toBe(60);
    expect(normalizeWebSearchConfig({ timeoutSeconds: 9999 }).timeoutSeconds).toBe(300);
    expect(normalizeWebSearchConfig({ timeoutSeconds: 'nope' }).timeoutSeconds).toBe(60);
  });

  // info 缺失超时补默认值，避免读取时丢字段
  it('缺失检索超时补默认值', () => {
    expect(normalizeWebSearchConfig({}).timeoutSeconds).toBe(60);
  });
});

describe('parseStoredWebSearchConfig', () => {
  // info JSON 损坏回退默认配置
  it('坏 JSON 回退默认配置', () => {
    const config = parseStoredWebSearchConfig('{broken');
    expect(config.providers).toHaveLength(DEFAULT_WEB_SEARCH_CONFIG.providers.length);
    expect(config.defaultSearchProvider).toBe(DEFAULT_WEB_SEARCH_CONFIG.defaultSearchProvider);
  });

  // info 空对象 JSON 归一为默认配置
  it('空对象 JSON 归一为默认配置', () => {
    const config = parseStoredWebSearchConfig('{}');
    expect(config.providers).toHaveLength(DEFAULT_WEB_SEARCH_CONFIG.providers.length);
    expect(config.enabled).toBe(true);
  });
});

describe('WebSearchConfigStore.getConfig', () => {
  // info 每个用例后恢复查询替身
  afterEach(() => {
    jest.restoreAllMocks();
  });

  // info 库中坏 JSON 时 getConfig 不抛错
  it('库中坏 JSON 时返回默认配置', async () => {
    jest.spyOn(WebSearchConfigStore, 'querySql').mockResolvedValue({
      total: 1,
      list: [{ id: 1, config: '{broken', createTime: 0, updateTime: 0 }],
    } as never);

    const config = await WebSearchConfigStore.getConfig();
    expect(config.providers).toHaveLength(DEFAULT_WEB_SEARCH_CONFIG.providers.length);
    expect(config.defaultSearchProvider).toBe(DEFAULT_WEB_SEARCH_CONFIG.defaultSearchProvider);
  });

  // info 库中为空对象时 getConfig 返回完整默认骨架
  it('库中为空对象时返回默认骨架', async () => {
    jest.spyOn(WebSearchConfigStore, 'querySql').mockResolvedValue({
      total: 1,
      list: [{ id: 1, config: '{}', createTime: 0, updateTime: 0 }],
    } as never);

    const config = await WebSearchConfigStore.getConfig();
    expect(config.providers).toHaveLength(DEFAULT_WEB_SEARCH_CONFIG.providers.length);
    expect(config.defaultFetchProvider).toBe(DEFAULT_WEB_SEARCH_CONFIG.defaultFetchProvider);
  });
});
