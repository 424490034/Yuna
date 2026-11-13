// info 网页搜索源预设元数据完整性测试
import {
  WEB_SEARCH_PROVIDER_PRESETS,
  WEB_SEARCH_PROVIDER_PRESET_MAP,
  applyProviderPresets,
} from '../providerPresets';

describe('WEB_SEARCH_PROVIDER_PRESETS 元数据完整性', () => {
  // info 预设数量固定为 19 个
  it('覆盖 19 个内置搜索源', () => {
    expect(WEB_SEARCH_PROVIDER_PRESETS).toHaveLength(19);
  });

  // info 每个元数据字段均非空
  it('每个源均有描述、文档链接与 Key 提示', () => {
    for (const preset of WEB_SEARCH_PROVIDER_PRESETS) {
      expect(preset.description.trim().length).toBeGreaterThan(0);
      expect(preset.docsUrl.trim().length).toBeGreaterThan(0);
      expect(preset.keyPlaceholder.trim().length).toBeGreaterThan(0);
      expect(preset.defaultBaseUrl.trim().length).toBeGreaterThan(0);
    }
  });

  // info 文档链接必须为 http/https
  it('文档链接均为合法外链', () => {
    for (const preset of WEB_SEARCH_PROVIDER_PRESETS) {
      expect(() => new URL(preset.docsUrl)).not.toThrow();
      expect(['http:', 'https:']).toContain(new URL(preset.docsUrl).protocol);
    }
  });

  // info 自建源必须允许自定义 Base URL
  it('自建源支持自定义 Base URL', () => {
    const selfHosted = WEB_SEARCH_PROVIDER_PRESETS.filter((preset) => preset.group === 'self-hosted');
    expect(selfHosted.map((preset) => preset.id).sort()).toEqual(['ollama', 'searxng']);
    for (const preset of selfHosted) {
      expect(preset.supportsBaseUrl).toBe(true);
      expect(preset.requiresKey).toBe(false);
    }
  });

  // info 无 Key 源使用统一提示（可选 Key 源单独提示）
  it('无 Key 源的 Key 提示为无需 Key', () => {
    const free = WEB_SEARCH_PROVIDER_PRESETS.filter((preset) => !preset.requiresKey && !preset.keyOptional);
    expect(free.length).toBeGreaterThan(0);
    for (const preset of free) {
      expect(preset.keyPlaceholder).toBe('无需 Key');
    }
  });

  // info Keenable 可无 Key 使用公共端点，也可选择性配置 Key
  it('Keenable 声明可选 Key 语义', () => {
    const keenable = WEB_SEARCH_PROVIDER_PRESET_MAP.keenable;
    expect(keenable.requiresKey).toBe(false);
    expect(keenable.keyOptional).toBe(true);
  });

  // info 分组集合与索引保持一致
  it('分组仅包含三类且索引可回查', () => {
    const groups = new Set(WEB_SEARCH_PROVIDER_PRESETS.map((preset) => preset.group));
    expect([...groups].sort()).toEqual(['cn', 'global', 'self-hosted']);
    for (const preset of WEB_SEARCH_PROVIDER_PRESETS) {
      expect(WEB_SEARCH_PROVIDER_PRESET_MAP[preset.id]).toBe(preset);
    }
  });
});

describe('applyProviderPresets 表单值应用', () => {
  // info baseUrl 与 apiKey/enabled 一并写回
  it('写回 apiKey、enabled 与 baseUrl', () => {
    const rows = applyProviderPresets([], {
      'provider.searxng.baseUrl': 'http://10.0.0.2:8080',
      'provider.tavily.apiKey': 'tvly-key',
      'provider.tavily.enabled': true,
    });
    const searxng = rows.find((row) => row.id === 'searxng');
    const tavily = rows.find((row) => row.id === 'tavily');
    expect(searxng?.baseUrl).toBe('http://10.0.0.2:8080');
    expect(tavily?.apiKey).toBe('tvly-key');
    expect(tavily?.enabled).toBe(true);
  });
});
