// info 项目设置文件解析与序列化：相对作用域路径归一、坏文件隔离、往返稳定
import { parseProjectSettingsFile, serializeProjectSettings } from '../settingsScopedFileCore';

describe('settingsScopedFileCore', () => {
  it('解析 settings 与 pathScopes，相对路径按工作区根展开', () => {
    const parsed = parseProjectSettingsFile({
      text: JSON.stringify({
        settings: { 'agent.xdevTools': false },
        pathScopes: [{ paths: ['packages/app', '/opt/shared'], values: { 'agent.xdevTools': true } }],
      }),
      workspaceRoot: '/ws',
      platform: 'linux',
    });
    expect(parsed.project).toEqual({ 'agent.xdevTools': false });
    expect(parsed.scopes).toEqual([
      {
        paths: ['/ws/packages/app', '/opt/shared'],
        rawPaths: ['packages/app', '/opt/shared'],
        values: { 'agent.xdevTools': true },
      },
    ]);
  });

  it('坏 JSON 返回空层并只告警一次', () => {
    const warnings: string[] = [];
    const parsed = parseProjectSettingsFile({
      text: '{ not-json',
      workspaceRoot: '/ws',
      platform: 'linux',
      warn: (message) => warnings.push(message),
    });
    expect(parsed).toEqual({ project: {}, scopes: [] });
    expect(warnings).toHaveLength(1);
  });

  it('过滤无效作用域条目并保留合法条目', () => {
    const parsed = parseProjectSettingsFile({
      text: JSON.stringify({
        pathScopes: [
          { paths: ['a'], values: { 'a.flag': true } },
          { paths: 'a', values: { 'a.flag': false } },
          { paths: ['b'], values: [] },
          { values: { 'a.flag': false } },
        ],
      }),
      workspaceRoot: '/ws',
      platform: 'linux',
    });
    expect(parsed.scopes).toEqual([
      { paths: ['/ws/a'], rawPaths: ['a'], values: { 'a.flag': true } },
    ]);
  });

  it('接受单数 path 与 items 别名', () => {
    const parsed = parseProjectSettingsFile({
      text: JSON.stringify({ pathScopes: [{ path: '/ws/a', items: { 'a.flag': true } }] }),
      workspaceRoot: '/ws',
      platform: 'linux',
    });
    expect(parsed.scopes).toEqual([
      { paths: ['/ws/a'], rawPaths: ['/ws/a'], values: { 'a.flag': true } },
    ]);
  });

  it('序列化后可重新解析出同一内容', () => {
    const text = serializeProjectSettings({
      project: { 'agent.xdevTools': true },
      scopes: [
        {
          paths: ['/ws/pkg'],
          rawPaths: ['/ws/pkg'],
          values: { 'agent.xdevTools': false },
        },
      ],
    });
    const parsed = parseProjectSettingsFile({ text, workspaceRoot: '/ws', platform: 'linux' });
    expect(parsed).toEqual({
      project: { 'agent.xdevTools': true },
      scopes: [
        {
          paths: ['/ws/pkg'],
          rawPaths: ['/ws/pkg'],
          values: { 'agent.xdevTools': false },
        },
      ],
    });
  });

  it('序列化保留用户原始相对路径写法', () => {
    const text = serializeProjectSettings({
      project: {},
      scopes: [
        {
          paths: ['/ws/packages/app'],
          rawPaths: ['packages/app'],
          values: { 'a.flag': true },
        },
      ],
    });
    const root = JSON.parse(text) as { pathScopes: Array<{ paths: string[] }> };
    expect(root.pathScopes[0].paths).toEqual(['packages/app']);
  });
});
