/**
 * @jest-environment node
 */
/**
 * pluginCompatibilityCore 单元测试：依赖 vs 已提供的兼容性判定与错误码。
 */
import {
  evaluatePluginCompatibility,
  formatIncompatibleServicesError,
  parseIncompatibleServicesError,
} from '../pluginCompatibilityCore';

describe('evaluatePluginCompatibility', () => {
  it('未声明依赖视为兼容', () => {
    expect(evaluatePluginCompatibility({ inject: null, providedServices: [] })).toEqual({
      compatible: true,
      missingServices: [],
      clientOnlyServices: [],
    });
    expect(evaluatePluginCompatibility({ inject: [], providedServices: ['tools'] })).toEqual({
      compatible: true,
      missingServices: [],
      clientOnlyServices: [],
    });
  });

  it('依赖全部提供时兼容', () => {
    const result = evaluatePluginCompatibility({
      inject: ['tools', 'sessionProjections'],
      providedServices: ['tools', 'sessionProjections', 'fs'],
    });
    expect(result.compatible).toBe(true);
    expect(result.missingServices).toEqual([]);
  });

  it('缺少宿主服务时不兼容并列出缺口', () => {
    const result = evaluatePluginCompatibility({
      inject: ['tools', 'terminals', 'cliAccounts'],
      providedServices: ['tools'],
    });
    expect(result.compatible).toBe(false);
    expect(result.missingServices).toEqual(['terminals', 'cliAccounts']);
  });

  it('客户端 UI 键不计入缺失，仅记为不适用', () => {
    const result = evaluatePluginCompatibility({
      inject: ['tools', 'slots', 'theme', 'locale'],
      providedServices: ['tools'],
    });
    expect(result.compatible).toBe(true);
    expect(result.missingServices).toEqual([]);
    expect(result.clientOnlyServices).toEqual(['slots', 'theme', 'locale']);
  });

  it('remote. 前缀的客户端代理键同样按不适用处理', () => {
    const result = evaluatePluginCompatibility({
      inject: ['remote.toolResults', 'remote.settings'],
      providedServices: [],
    });
    expect(result.compatible).toBe(true);
    expect(result.clientOnlyServices).toEqual(['remote.toolResults', 'remote.settings']);
  });

  it('同时缺宿主服务与客户端键时仍判不兼容且只报宿主缺口', () => {
    const result = evaluatePluginCompatibility({
      inject: ['slots', 'mcpManager'],
      providedServices: [],
    });
    expect(result.compatible).toBe(false);
    expect(result.missingServices).toEqual(['mcpManager']);
    expect(result.clientOnlyServices).toEqual(['slots']);
  });

  it('声明去空白与去重，保持原始顺序', () => {
    const result = evaluatePluginCompatibility({
      inject: [' tools ', 'tools', '', 'jobs'],
      providedServices: ['jobs'],
    });
    expect(result.missingServices).toEqual(['tools']);
  });

  it('非字符串条目被忽略', () => {
    const result = evaluatePluginCompatibility({
      inject: ['tools', 42 as unknown as string],
      providedServices: ['tools'],
    });
    expect(result.compatible).toBe(true);
  });
});

describe('不兼容错误码', () => {
  it('格式化后包含全部缺口，可被解析还原', () => {
    const message = formatIncompatibleServicesError(['terminals', 'cliAccounts']);
    expect(message).toBe('incompatible-services:terminals, cliAccounts');
    expect(parseIncompatibleServicesError(message)).toEqual(['terminals', 'cliAccounts']);
  });

  it('非该前缀的错误返回 null', () => {
    expect(parseIncompatibleServicesError('manifest-not-found')).toBeNull();
    expect(parseIncompatibleServicesError(undefined)).toBeNull();
  });
});
