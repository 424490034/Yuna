// info CodeCliStore 迁移与持久化测试
// info 聚焦纯函数：isLegacyConfigShape / migrateLegacyConfig / createEmptyConfigs

import {
  createEmptyConfigs,
  isLegacyConfigShape,
  migrateLegacyConfig,
} from '../codeCli';

describe('createEmptyConfigs', () => {
  // info 返回空 map
  it('返回空对象', () => {
    expect(createEmptyConfigs()).toEqual({});
  });
});

describe('isLegacyConfigShape', () => {
  // info 识别旧结构
  it('含 tools 数组判定为旧结构', () => {
    expect(isLegacyConfigShape({ tools: [] })).toBe(true);
  });

  // info 识别新结构
  it('不含 tools 数组判定为新结构', () => {
    expect(isLegacyConfigShape({ 'claude-code': { providers: {} } })).toBe(false);
  });

  // info 非法输入
  it('null/undefined/非对象判定为假', () => {
    expect(isLegacyConfigShape(null)).toBe(false);
    expect(isLegacyConfigShape(undefined)).toBe(false);
    expect(isLegacyConfigShape('tools')).toBe(false);
  });
});

describe('migrateLegacyConfig', () => {
  // info 空工具列表迁移为空 map
  it('空 tools 迁移为空 map', () => {
    expect(migrateLegacyConfig({ tools: [], globalProvider: 'openai' })).toEqual({});
  });

  // info 完整迁移：状态/版本/provider 汇入对应 tool state
  it('迁移工具状态与版本', () => {
    const legacy = {
      tools: [
        {
          id: 'claude-code',
          name: 'Claude Code',
          description: 'Anthropic 官方终端编码代理',
          status: 'installed' as const,
          version: '2.0.1',
          provider: 'openai',
          providerId: 'openai-account-1',
          modelId: 'claude-sonnet-4',
          enabled: true,
        },
        {
          id: 'opencode',
          name: 'OpenCode',
          description: '开源终端编码代理',
          status: 'not-installed' as const,
          provider: 'openai',
          enabled: false,
        },
      ],
      globalProvider: 'openai',
    };

    const result = migrateLegacyConfig(legacy);
    expect(result['claude-code']).toEqual({
      providers: { 'openai-account-1': { modelId: 'claude-sonnet-4' } },
      current: 'openai-account-1',
      version: '2.0.1',
      installStatus: 'installed',
    });
    expect(result['opencode']?.installStatus).toBe('not-installed');
  });

  // info updating 状态映射为 installing
  it('updating 状态映射为 installing', () => {
    const legacy = {
      tools: [{ id: 'openai-codex', name: 'Codex', description: 'OpenAI 官方终端编码代理', status: 'updating' as const, provider: 'openai', enabled: true }],
      globalProvider: 'openai',
    };
    expect(migrateLegacyConfig(legacy)['openai-codex']?.installStatus).toBe('installing');
  });

  // info 无 providerId 时 current 为 null
  it('无 providerId 时 current 为 null', () => {
    const legacy = {
      tools: [{ id: 'pi', name: 'Pi', description: '开源终端编码代理', status: 'installed' as const, provider: 'openai', enabled: true }],
      globalProvider: 'openai',
    };
    const state = migrateLegacyConfig(legacy).pi;
    expect(state?.current).toBeNull();
    expect(state?.providers).toEqual({});
  });
});
