// info pluginCore 单测：清单解析（合法/缺字段/坏 JSON/命令规范化）与运行态聚合
import {
  aggregateRuntimeState,
  parsePluginManifest,
} from './pluginCore';

describe('parsePluginManifest', () => {
  it('合法清单完整解析', () => {
    const raw = JSON.stringify({
      id: 'my-plugin',
      name: 'My Plugin',
      version: '1.2.0',
      description: '测试插件',
      contribution: {
        skillsDir: 'custom-skills',
        commands: [
          { name: 'plan', description: '生成计划', slash: '/plan', body: '请制定计划：{{args}}' },
          { name: 'review', body: '请审查 {{args}}' },
        ],
      },
    });
    const r = parsePluginManifest('my-plugin', raw);
    expect(r.ok).toBe(true);
    expect(r.pluginId).toBe('my-plugin');
    expect(r.name).toBe('My Plugin');
    expect(r.version).toBe('1.2.0');
    expect(r.skillsDir).toBe('custom-skills');
    expect(r.commands).toHaveLength(2);
    expect(r.commands[0]).toEqual({
      id: 'my-plugin:plan',
      name: 'plan',
      description: '生成计划',
      slash: '/plan',
      body: '请制定计划：{{args}}',
    });
    // info slash 缺省时由 name 推导
    expect(r.commands[1].slash).toBe('/review');
  });

  it('id 缺省取目录名、skillsDir 缺省 skills', () => {
    const raw = JSON.stringify({ name: 'Simple' });
    const r = parsePluginManifest('simple-dir', raw);
    expect(r.ok).toBe(true);
    expect(r.pluginId).toBe('simple-dir');
    expect(r.name).toBe('Simple');
    expect(r.skillsDir).toBe('skills');
    expect(r.commands).toEqual([]);
  });

  it('坏 JSON 返回 ok=false 与 error', () => {
    const r = parsePluginManifest('broken', '{not-json');
    expect(r.ok).toBe(false);
    expect(r.error).toContain('invalid-json');
  });

  it('非对象 JSON 返回 ok=false', () => {
    const r = parsePluginManifest('broken', '"just-a-string"');
    expect(r.ok).toBe(false);
    expect(r.error).toBe('manifest-not-object');
  });

  it('非法命令条目被跳过（缺 name 或 body）', () => {
    const raw = JSON.stringify({
      name: 'P',
      contribution: {
        commands: [
          { name: 'ok1', body: 'b' },
          { body: 'no-name' },
          { name: 'no-body' },
          'not-an-object',
        ],
      },
    });
    const r = parsePluginManifest('p', raw);
    expect(r.ok).toBe(true);
    expect(r.commands).toHaveLength(1);
    expect(r.commands[0].name).toBe('ok1');
  });
});

describe('aggregateRuntimeState', () => {
  it('扁平聚合多插件贡献', () => {
    const a = {
      pluginId: 'a', pluginName: 'A', installDir: '/a', scope: 'user' as const,
      skills: [{ id: 's1' }], commands: [{ id: 'c1' }], mcpServers: [{ id: 'm1' }],
    };
    const b = {
      pluginId: 'b', pluginName: 'B', installDir: '/b', scope: 'project' as const,
      skills: [{ id: 's2' }], commands: [], mcpServers: [{ id: 'm2' }],
    };
    const r = aggregateRuntimeState([a, b]);
    expect(r.plugins).toHaveLength(2);
    expect(r.skills.map((s) => s.id)).toEqual(['s1', 's2']);
    expect(r.commands).toHaveLength(1);
    expect(r.mcpServers.map((m) => m.id)).toEqual(['m1', 'm2']);
  });

  it('空输入返回空聚合', () => {
    const r = aggregateRuntimeState([]);
    expect(r.plugins).toEqual([]);
    expect(r.skills).toEqual([]);
    expect(r.commands).toEqual([]);
    expect(r.mcpServers).toEqual([]);
  });
});
