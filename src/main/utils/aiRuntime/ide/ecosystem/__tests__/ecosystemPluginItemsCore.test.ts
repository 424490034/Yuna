/**
 * ecosystemPluginItemsCore 单测：插件运行态投影的 path 非空兜底。
 *
 * 背景：cordis 行包贡献视图无磁盘安装目录（installDir / 基目录为空串），
 * `??` 不拦空串——投影若不逐级回落，多条贡献的发现项 path 同为空串，
 * 渲染 key（source:path 等）退化相同，触发 React duplicate-key 警告。
 */
import { projectPluginRuntimeItems } from '../ecosystemPluginItemsCore';

describe('projectPluginRuntimeItems', () => {
  it('磁盘插件投影：path 取安装目录', () => {
    const items = projectPluginRuntimeItems({
      plugins: [
        { pluginId: 'user:D:/p/demo', pluginName: 'demo', installDir: 'D:/p/demo' },
      ],
      skills: [],
      commands: [],
    });
    expect(items).toEqual([
      { kind: 'plugin', name: 'demo', source: 'plugin', path: 'D:/p/demo' },
    ]);
  });

  it('cordis 视图投影：installDir 为空串时 path 回落贡献键 cordis:<pluginId>', () => {
    const items = projectPluginRuntimeItems({
      plugins: [
        { pluginId: 'cordis:cua-runtime', pluginName: 'cua-runtime', installDir: '' },
      ],
      skills: [],
      commands: [],
    });
    expect(items).toHaveLength(1);
    expect(items[0].path).toBe('cordis:cordis:cua-runtime');
    expect(items[0].name).toBe('cua-runtime');
  });

  it('技能投影：基目录空串逐级回落到贡献条目 id', () => {
    const items = projectPluginRuntimeItems({
      plugins: [],
      skills: [
        {
          name: 's1',
          skillBaseDirAbs: '',
          pluginRootAbs: 'D:/p/demo',
          id: 'cordis-skill:p:s1',
          description: '描述',
          pluginSourceName: 'demo',
        },
        {
          name: 's2',
          skillBaseDirAbs: '',
          pluginRootAbs: '',
          id: 'cordis-skill:p:s2',
        },
      ],
      commands: [],
    });
    expect(items).toHaveLength(2);
    expect(items[0].path).toBe('D:/p/demo');
    expect(items[1].path).toBe('cordis-skill:p:s2');
    // version 仅在 pluginSourceName 存在时携带
    expect((items[0] as { version?: string }).version).toBe('demo');
    expect((items[1] as { version?: string }).version).toBeUndefined();
  });

  it('命令投影：pluginRootAbs 空串回落贡献条目 id', () => {
    const items = projectPluginRuntimeItems({
      plugins: [],
      skills: [],
      commands: [
        { name: 'deploy', pluginRootAbs: '', id: 'cordis-command:p:deploy' },
        { name: 'build', pluginRootAbs: 'D:/p/demo', id: 'cordis-command:p:build', description: '构建' },
      ],
    });
    expect(items).toHaveLength(2);
    expect(items[0].path).toBe('cordis-command:p:deploy');
    expect(items[1].path).toBe('D:/p/demo');
    expect(items[1].description).toBe('构建');
  });

  it('全空输入不产出空 path 条目（duplicate-key 防线回归）', () => {
    const items = projectPluginRuntimeItems({
      plugins: [
        { pluginId: 'cordis:a', pluginName: 'a', installDir: '' },
        { pluginId: 'cordis:b', pluginName: 'b', installDir: '' },
      ],
      skills: [
        { name: 'x', skillBaseDirAbs: '', pluginRootAbs: '', id: 'cordis-skill:a:x' },
        { name: 'y', skillBaseDirAbs: '', pluginRootAbs: '', id: 'cordis-skill:b:y' },
      ],
      commands: [
        { name: 'z', pluginRootAbs: '', id: 'cordis-command:a:z' },
      ],
    });
    for (const item of items) {
      expect(item.path.length).toBeGreaterThan(0);
    }
  });
});
