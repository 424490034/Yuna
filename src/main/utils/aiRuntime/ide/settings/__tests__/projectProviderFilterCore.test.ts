// info 项目层 provider 启停过滤核心单测：授权边界、默认关闭、路径追加与审计
import {
  PROJECT_DISABLED_PROVIDERS_ID,
  PROJECT_PROVIDER_FILTER_ENABLED_ID,
  buildProjectProviderFilterAudit,
  emptyProjectProviderFilter,
  isProjectProviderDisabled,
  normalizeProviderIds,
  resolveProjectProviderFilter,
} from '../projectProviderFilterCore';
import type { SettingsFileLayers } from '../settingsScopeTypes';

/** 构造分层快照（默认空项目/用户层，无路径作用域） */
function layersOf(input: Partial<SettingsFileLayers>): SettingsFileLayers {
  return { user: {}, project: {}, scopes: [], ...input };
}

describe('projectProviderFilterCore', () => {
  it('未启用时返回默认关闭，行为不变', () => {
    const filter = resolveProjectProviderFilter({
      layers: layersOf({
        project: { [PROJECT_DISABLED_PROVIDERS_ID]: ['openai'] },
      }),
      cwd: '/ws',
      platform: 'linux',
    });
    expect(filter).toEqual(emptyProjectProviderFilter());
    expect(isProjectProviderDisabled(filter, 'openai')).toBe(false);
  });

  it('用户层不能作为授权来源', () => {
    const filter = resolveProjectProviderFilter({
      layers: layersOf({
        user: {
          [PROJECT_PROVIDER_FILTER_ENABLED_ID]: true,
          [PROJECT_DISABLED_PROVIDERS_ID]: ['openai'],
        },
      }),
      cwd: '/ws',
      platform: 'linux',
    });
    expect(filter.enabled).toBe(false);
    expect(filter.disabledProviderIds).toEqual([]);
  });

  it('项目层显式启用后按项目层禁用列表过滤', () => {
    const filter = resolveProjectProviderFilter({
      layers: layersOf({
        project: {
          [PROJECT_PROVIDER_FILTER_ENABLED_ID]: true,
          [PROJECT_DISABLED_PROVIDERS_ID]: [' openai ', 'OpenAI', 'anthropic'],
        },
      }),
      cwd: '/ws',
      platform: 'linux',
    });
    expect(filter.enabled).toBe(true);
    expect(filter.provenance).toBe('project');
    expect(filter.disabledProviderIds).toEqual(['openai', 'anthropic']);
    expect(isProjectProviderDisabled(filter, 'Anthropic')).toBe(true);
  });

  it('路径作用域只能收紧开关，不能关闭项目层已启用的过滤', () => {
    const filter = resolveProjectProviderFilter({
      layers: layersOf({
        project: {
          [PROJECT_PROVIDER_FILTER_ENABLED_ID]: true,
          [PROJECT_DISABLED_PROVIDERS_ID]: ['openai'],
        },
        scopes: [
          {
            paths: ['/ws/pkg'],
            values: {
              [PROJECT_PROVIDER_FILTER_ENABLED_ID]: false,
              [PROJECT_DISABLED_PROVIDERS_ID]: ['anthropic'],
            },
          },
        ],
      }),
      cwd: '/ws/pkg/src',
      platform: 'linux',
    });
    expect(filter.enabled).toBe(true);
    expect(filter.provenance).toBe('project');
    expect(filter.disabledProviderIds).toEqual(['openai', 'anthropic']);
  });

  it('路径作用域启用时禁用列表为项目层与路径层并集', () => {
    const filter = resolveProjectProviderFilter({
      layers: layersOf({
        project: {
          [PROJECT_PROVIDER_FILTER_ENABLED_ID]: true,
          [PROJECT_DISABLED_PROVIDERS_ID]: ['openai'],
        },
        scopes: [
          {
            paths: ['/ws/pkg'],
            values: {
              [PROJECT_PROVIDER_FILTER_ENABLED_ID]: true,
              [PROJECT_DISABLED_PROVIDERS_ID]: ['anthropic', 'openai'],
            },
          },
        ],
      }),
      cwd: '/ws/pkg/src',
      platform: 'linux',
    });
    expect(filter.enabled).toBe(true);
    expect(filter.provenance).toBe('path');
    expect(filter.disabledProviderIds).toEqual(['openai', 'anthropic']);
  });

  it('命中判断支持别名且大小写不敏感', () => {
    const filter = {
      enabled: true,
      disabledProviderIds: ['vendor-a'],
      provenance: 'project' as const,
    };
    expect(isProjectProviderDisabled(filter, 'prov-a', ['vendor-a'])).toBe(true);
    expect(isProjectProviderDisabled(filter, 'prov-b', ['vendor-b'])).toBe(false);
  });

  it('审计记录仅在命中时生成', () => {
    const filter = {
      enabled: true,
      disabledProviderIds: ['openai'],
      provenance: 'project' as const,
    };
    expect(buildProjectProviderFilterAudit(filter, 'openai')).toEqual({
      type: 'project-provider-filtered',
      providerId: 'openai',
      provenance: 'project',
      disabledProviderIds: ['openai'],
    });
    expect(buildProjectProviderFilterAudit(filter, 'anthropic')).toBeNull();
    expect(buildProjectProviderFilterAudit(emptyProjectProviderFilter(), 'openai')).toBeNull();
  });

  it('列表归一化丢弃非法值并按小写去重', () => {
    expect(normalizeProviderIds([' a ', 'A', 1, null, 'b'])).toEqual(['a', 'b']);
    expect(normalizeProviderIds('not-array')).toEqual([]);
    expect(normalizeProviderIds([])).toEqual([]);
  });
});
