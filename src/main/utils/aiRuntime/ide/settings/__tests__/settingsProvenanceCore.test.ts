// info 设置来源解析：分层优先级、就近路径覆盖、环境变量让位与默认值回填
import {
  flattenSettingsSnapshot,
  resolveSettingProvenance,
  resolveSettingsProvenance,
} from '../settingsProvenanceCore';
import type { SettingsFileLayers } from '../settingsScopeTypes';

// info 构造分层快照
function layersOf(input: Partial<SettingsFileLayers>): SettingsFileLayers {
  return { user: {}, project: {}, scopes: [], ...input };
}

describe('flattenSettingsSnapshot', () => {
  it('保留记录型设置节点并继续展开子键', () => {
    const flat = flattenSettingsSnapshot({
      agent: { costGate: { sessionBudget: 3 }, flag: true },
      list: [1, 2],
    });
    expect(flat['agent.costGate']).toEqual({ sessionBudget: 3 });
    expect(flat['agent.costGate.sessionBudget']).toBe(3);
    expect(flat['agent.flag']).toBe(true);
    expect(flat.list).toEqual([1, 2]);
  });
});

describe('resolveSettingProvenance', () => {
  it('路径作用域就近覆盖项目层与用户层', () => {
    const result = resolveSettingProvenance({
      key: 'agent.flag',
      cwd: '/ws/pkg/src',
      platform: 'linux',
      layers: layersOf({
        user: { 'agent.flag': 'user' },
        project: { 'agent.flag': 'project' },
        scopes: [
          { paths: ['/ws'], values: { 'agent.flag': 'wide' } },
          { paths: ['/ws/pkg'], values: { 'agent.flag': 'near' } },
        ],
      }),
    });
    expect(result).toEqual({ value: 'near', provenance: 'path' });
  });

  it('项目层覆盖用户层', () => {
    const result = resolveSettingProvenance({
      key: 'agent.flag',
      cwd: '/ws',
      platform: 'linux',
      layers: layersOf({
        user: { 'agent.flag': false },
        project: { 'agent.flag': true },
      }),
    });
    expect(result).toEqual({ value: true, provenance: 'project' });
  });

  it('无层命中时返回默认值', () => {
    const result = resolveSettingProvenance({
      key: 'agent.flag',
      cwd: '/ws',
      platform: 'linux',
      layers: layersOf({}),
      defaultFor: () => false,
    });
    expect(result).toEqual({ value: false, provenance: 'default' });
  });

  it('环境变量优先，声明 fallback 时让位于已配置层', () => {
    const layers = layersOf({ project: { 'agent.flag': false } });
    const env = {
      read: () => ({ hit: true, value: true }),
      yieldsToConfigured: () => false,
    };
    expect(
      resolveSettingProvenance({ key: 'agent.flag', cwd: '/ws', platform: 'linux', layers, env }),
    ).toEqual({ value: true, provenance: 'env' });

    const fallbackEnv = {
      read: () => ({ hit: true, value: true }),
      yieldsToConfigured: () => true,
    };
    expect(
      resolveSettingProvenance({
        key: 'agent.flag',
        cwd: '/ws',
        platform: 'linux',
        layers,
        env: fallbackEnv,
      }),
    ).toEqual({ value: false, provenance: 'project' });
  });
});

describe('resolveSettingsProvenance', () => {
  it('批量解析仅为请求键返回条目', () => {
    const result = resolveSettingsProvenance({
      keys: ['a', 'b'],
      cwd: '/ws',
      platform: 'linux',
      layers: layersOf({ user: { a: 1 } }),
      defaultFor: () => 0,
    });
    expect(result).toEqual({
      a: { value: 1, provenance: 'user' },
      b: { value: 0, provenance: 'default' },
    });
  });
});
