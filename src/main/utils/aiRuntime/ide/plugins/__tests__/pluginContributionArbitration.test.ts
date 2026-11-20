/**
 * @jest-environment node
 */
/**
 * 插件贡献仲裁测试：项目域优先、同域先到先得、冲突可观测。
 */
import { arbitratePluginContributions } from '../pluginContributionArbitration';

/** 构造候选条目 */
function candidate(params: {
  key: string;
  scope: 'user' | 'project';
  pluginName: string;
  label: string;
  type?: 'skill' | 'command' | 'agent' | 'mcp' | 'lsp' | 'hook' | 'tool' | 'setting';
}) {
  return {
    item: params.label,
    key: params.key,
    type: params.type ?? 'skill',
    scope: params.scope,
    pluginName: params.pluginName,
    pluginId: `${params.scope}:${params.pluginName}`,
  };
}

describe('arbitratePluginContributions 冲突裁决', () => {
  it('项目域覆盖用户域同名贡献', () => {
    const result = arbitratePluginContributions([
      candidate({ key: 'alpha', scope: 'user', pluginName: 'u', label: 'user-alpha' }),
      candidate({ key: 'alpha', scope: 'project', pluginName: 'p', label: 'project-alpha' }),
    ]);
    expect(result.items).toEqual(['project-alpha']);
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0].key).toBe('alpha');
    expect(result.conflicts[0].dropped[0].pluginName).toBe('u');
  });

  it('同域同名保持扫描顺序先到先得', () => {
    const result = arbitratePluginContributions([
      candidate({ key: 'beta', scope: 'project', pluginName: 'a', label: 'first' }),
      candidate({ key: 'beta', scope: 'project', pluginName: 'b', label: 'second' }),
    ]);
    expect(result.items).toEqual(['first']);
    expect(result.conflicts[0].dropped[0].pluginName).toBe('b');
  });

  it('不同贡献类型即便同键也互不遮蔽', () => {
    const result = arbitratePluginContributions([
      candidate({ key: 'same', scope: 'user', pluginName: 'a', label: 'skill', type: 'skill' }),
      candidate({ key: 'same', scope: 'user', pluginName: 'b', label: 'command', type: 'command' }),
    ]);
    expect(result.items).toEqual(['skill', 'command']);
    expect(result.conflicts).toHaveLength(0);
  });

  it('空键不参与冲突（保留全部）', () => {
    const result = arbitratePluginContributions([
      candidate({ key: '', scope: 'user', pluginName: 'a', label: 'one' }),
      candidate({ key: '', scope: 'user', pluginName: 'b', label: 'two' }),
    ]);
    expect(result.items).toEqual(['one', 'two']);
    expect(result.conflicts).toHaveLength(0);
  });
});
