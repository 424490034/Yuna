// info App 级 Provider 类型合并测试
// info 覆盖：appProviderIds 别名查找、getAllProviderIds、isRegisteredProviderId

// info 直接使用 extensionRegistry 注册测试用 extension（避免依赖完整 extensions 系统）
import { extensionRegistry } from '../../../aiHelper/aiCore/core/providers/core/ExtensionRegistry';
import { ProviderExtension } from '../../../aiHelper/aiCore/core/providers/core/ProviderExtension';

import {
  appProviderIds,
  type AppProviderId,
  type AppProviderSettingsMap,
  type AppRuntimeConfig,
  getAllProviderIds,
  isRegisteredProviderId,
} from '../types/merged';

// info 测试前注册一组固定的测试 extensions
beforeAll(() => {
  extensionRegistry.register(
    ProviderExtension.create({
      name: 'openai',
      aliases: ['oai'] as const,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      create: (() => ({})) as any,
    }),
  );
  extensionRegistry.register(
    ProviderExtension.create({
      name: 'anthropic',
      aliases: ['claude'] as const,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      create: (() => ({})) as any,
    }),
  );
  extensionRegistry.register(
    ProviderExtension.create({
      name: 'google',
      aliases: ['gemini'] as const,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      create: (() => ({})) as any,
    }),
  );
});

// info 每个测试前清空 merged 缓存，确保从 extensionRegistry 重建
beforeEach(() => {
  appProviderIds.clear();
});

describe('appProviderIds', () => {
  // info openai 别名应解析到 openai
  it('should resolve openai alias', () => {
    expect(appProviderIds.get('openai')).toBe('openai');
  });

  // info oai 别名应解析到 openai
  it('should resolve oai alias to openai', () => {
    expect(appProviderIds.get('oai')).toBe('openai');
  });

  // info anthropic 别名应解析到 anthropic
  it('should resolve anthropic alias', () => {
    expect(appProviderIds.get('anthropic')).toBe('anthropic');
  });

  // info claude 别名应解析到 anthropic
  it('should resolve claude alias to anthropic', () => {
    expect(appProviderIds.get('claude')).toBe('anthropic');
  });

  // info google 应解析为 google
  it('should resolve google', () => {
    expect(appProviderIds.get('google')).toBe('google');
  });

  // info 未知 id 应回退到 openai-compatible
  it('should fallback to openai-compatible for unknown id', () => {
    expect(appProviderIds.get('totally-unknown-xyz')).toBe('openai-compatible');
  });
});

describe('getAllProviderIds', () => {
  // info 返回非空数组
  it('should return non-empty array', () => {
    const ids = getAllProviderIds();
    expect(Array.isArray(ids)).toBe(true);
    expect(ids.length).toBeGreaterThan(0);
  });

  // info 包含 openai
  it('should include openai', () => {
    const ids = getAllProviderIds();
    expect(ids).toContain('openai');
  });
});

describe('isRegisteredProviderId', () => {
  // info openai 已注册
  it('should return true for openai', () => {
    expect(isRegisteredProviderId('openai')).toBe(true);
  });

  // info 别名也算已注册
  it('should return true for alias oai', () => {
    expect(isRegisteredProviderId('oai')).toBe(true);
  });

  // info 未注册的 id
  it('should return false for unknown id', () => {
    expect(isRegisteredProviderId('totally-unknown-xyz-123')).toBe(false);
  });
});

describe('type exports (compile-time)', () => {
  // info 类型导出存在性检查（运行时无操作）
  it('should export types without runtime error', () => {
    const _typeCheck: AppProviderId = 'openai';
    const _settingsMap: AppProviderSettingsMap = {} as AppProviderSettingsMap;
    const _runtimeCfg: AppRuntimeConfig = {} as AppRuntimeConfig;
    expect(_typeCheck).toBe('openai');
    expect(_settingsMap).toBeDefined();
    expect(_runtimeCfg).toBeDefined();
  });
});
