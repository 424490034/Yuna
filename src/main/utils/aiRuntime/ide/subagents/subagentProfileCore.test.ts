/**
 * subagentProfileCore.test — 子代理定义池核心纯函数测试
 */

import {
  normalizeSubagent,
  mergeDefinitionSources,
  filterEnabledDefinitions,
  buildSubagentsToolCatalog,
  matchSubagentByType,
  type RuntimeSubagentDefinition,
} from './subagentProfileCore';

/** 构造合法定义 */
function makeDef(overrides: Partial<RuntimeSubagentDefinition>): RuntimeSubagentDefinition {
  return {
    id: 'subagent-test',
    name: 'tester',
    description: '测试用子代理',
    instructions: '按测试规范执行',
    memoryScope: 'none',
    enabled: true,
    origin: 'user',
    model: '',
    tools: [],
    thinkingLevel: '',
    ...overrides,
  };
}

describe('normalizeSubagent', () => {
  it('合法输入完整归一', () => {
    const def = normalizeSubagent(
      {
        id: 'subagent-1',
        name: 'reviewer',
        description: '代码审查',
        instructions: '审查代码',
        memoryScope: 'project',
        enabled: false,
      },
      'user',
    );
    expect(def).toEqual({
      id: 'subagent-1',
      name: 'reviewer',
      description: '代码审查',
      instructions: '审查代码',
      memoryScope: 'project',
      enabled: false,
      origin: 'user',
      model: '',
      thinkingLevel: '',
    });
  });

  it('tools 缺省不写入（继承默认），显式空数组保留为空允许清单', () => {
    expect(normalizeSubagent({ id: 'a', name: 'a' }, 'user')).not.toHaveProperty('tools');
    expect(normalizeSubagent({ id: 'b', name: 'b', tools: [] }, 'user')?.tools).toEqual([]);
  });

  it('tools 非法声明按空允许清单收紧（不放宽权限）', () => {
    const def = normalizeSubagent({ id: 'a', name: 'a', tools: 42 }, 'disk');
    expect(def?.tools).toEqual([]);
  });

  it('model/tools/thinkingLevel frontmatter 归一', () => {
    const def = normalizeSubagent(
      {
        id: 'a',
        name: 'cheap-worker',
        model: ' gpt-4o-mini ',
        tools: 'read_file, grep, glob',
        thinkingLevel: 'low',
      },
      'disk',
    );
    expect(def?.model).toBe('gpt-4o-mini');
    expect(def?.tools).toEqual(['read_file', 'grep', 'glob']);
    expect(def?.thinkingLevel).toBe('low');
  });

  it('spawns/output 归一：布尔/名单/JSON 字符串', () => {
    const def = normalizeSubagent(
      {
        id: 'a',
        name: 'spawner',
        spawns: 'scout, explorer',
        output: '{"type":"object","required":["summary"]}',
      },
      'disk',
    );
    expect(def?.spawns).toBe('scout, explorer');
    expect(def?.output).toEqual({ type: 'object', required: ['summary'] });

    const falseDef = normalizeSubagent({ id: 'b', name: 'b', spawns: 'false' }, 'disk');
    expect(falseDef?.spawns).toBe(false);

    const objectDef = normalizeSubagent(
      { id: 'c', name: 'c', output: { type: 'object' } },
      'user',
    );
    expect(objectDef?.output).toEqual({ type: 'object' });
  });

  it('spawns/output 非法或缺失不写入定义', () => {
    const def = normalizeSubagent(
      { id: 'a', name: 'a', spawns: '   ', output: '[1,2]' },
      'disk',
    );
    expect(def).not.toHaveProperty('spawns');
    expect(def).not.toHaveProperty('output');
  });

  it('model/tools/thinkingLevel 非法或缺省回落空态', () => {
    const def = normalizeSubagent(
      {
        id: 'a',
        name: 'b',
        model: 123,
        tools: 'read_file,,',
        thinkingLevel: 'ultra',
      },
      'disk',
    );
    expect(def?.model).toBe('');
    expect(def?.tools).toEqual(['read_file']);
    expect(def?.thinkingLevel).toBe('');
  });

  it('缺 name 返回 null；缺 id 以 name 兜底（对齐 Async 允许仅 name）', () => {
    expect(normalizeSubagent({ name: 'x' }, 'user')).toMatchObject({ id: 'x', name: 'x' });
    expect(normalizeSubagent({ id: 'a' }, 'user')).toBeNull();
    expect(normalizeSubagent(null, 'user')).toBeNull();
  });

  it('携带 runtime 时归一扩展配置；旧定义不生成 runtime', () => {
    const def = normalizeSubagent(
      {
        id: 'custom:reviewer',
        name: 'reviewer',
        runtime: {
          slug: ' reviewer ',
          whenToCall: '需要审查时',
          permissionMode: 'plan',
          maxTurns: 8,
          disabledTools: ['write'],
        },
      },
      'user',
    );
    expect(def?.runtime).toMatchObject({
      slug: 'reviewer',
      whenToCall: '需要审查时',
      permissionMode: 'plan',
      maxTurns: 8,
      disabledTools: ['write'],
      callableAsSubagent: true,
    });
    expect(normalizeSubagent({ id: 'old', name: 'old' }, 'user')?.runtime).toBeUndefined();
  });

  it('memoryScope 非法回退 none；缺省字段补默认', () => {
    const def = normalizeSubagent(
      { id: 'a', name: 'b', memoryScope: 'galaxy', description: 42 },
      'project',
    );
    expect(def?.memoryScope).toBe('none');
    expect(def?.description).toBe('');
    expect(def?.enabled).toBe(true);
    expect(def?.instructions).toBe('');
  });

  it('inheritMainCapabilities 仅显式 true 写入，旧定义保持原形状', () => {
    const legacy = normalizeSubagent({ id: 'legacy', name: 'legacy' }, 'user');
    expect(legacy).not.toHaveProperty('inheritMainCapabilities');
    const offBool = normalizeSubagent(
      { id: 'off-b', name: 'off-b', inheritMainCapabilities: false },
      'user',
    );
    expect(offBool).not.toHaveProperty('inheritMainCapabilities');
    const offStr = normalizeSubagent(
      { id: 'off-s', name: 'off-s', inheritMainCapabilities: 'false' },
      'disk',
    );
    expect(offStr).not.toHaveProperty('inheritMainCapabilities');
    const onBool = normalizeSubagent(
      { id: 'on-b', name: 'on-b', inheritMainCapabilities: true },
      'user',
    );
    expect(onBool?.inheritMainCapabilities).toBe(true);
    const onStr = normalizeSubagent(
      { id: 'on-s', name: 'on-s', inheritMainCapabilities: ' true ' },
      'disk',
    );
    expect(onStr?.inheritMainCapabilities).toBe(true);
    const invalid = normalizeSubagent(
      { id: 'bad', name: 'bad', inheritMainCapabilities: 1 },
      'user',
    );
    expect(invalid).not.toHaveProperty('inheritMainCapabilities');
  });
});

describe('mergeDefinitionSources', () => {
  it('settings 同名覆盖 disk', () => {
    const settings = [makeDef({ name: 'shared', description: '来自设置', origin: 'user' })];
    const disk = [makeDef({ name: 'shared', description: '来自磁盘', origin: 'disk' })];
    const merged = mergeDefinitionSources(settings, disk);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.description).toBe('来自设置');
    expect(merged[0]?.origin).toBe('user');
  });

  it('互不重名时合并保序（settings 在前）', () => {
    const settings = [makeDef({ name: 'a' })];
    const disk = [makeDef({ name: 'b', origin: 'disk' })];
    const merged = mergeDefinitionSources(settings, disk);
    expect(merged.map((d) => d.name)).toEqual(['a', 'b']);
  });
});

describe('filterEnabledDefinitions', () => {
  it('过滤 enabled=false 项', () => {
    const pool = [makeDef({ name: 'on' }), makeDef({ name: 'off', enabled: false })];
    expect(filterEnabledDefinitions(pool).map((d) => d.name)).toEqual(['on']);
  });
});

describe('buildSubagentsToolCatalog', () => {
  it('空池返回空串', () => {
    expect(buildSubagentsToolCatalog([])).toBe('');
  });

  it('omp 同款目录只保留名称与单行描述，不注入 origin/memoryScope', () => {
    const pool = [
      makeDef({ name: 'explorer', description: '只读探索', memoryScope: 'project', origin: 'disk' }),
      makeDef({ name: 'disabled-one', enabled: false }),
    ];
    const catalog = buildSubagentsToolCatalog(pool);
    expect(catalog).toContain('# Available Agents');
    expect(catalog).toContain('- `explorer`: 只读探索');
    expect(catalog).not.toContain('memoryScope');
    expect(catalog).not.toContain('磁盘');
    expect(catalog).not.toContain('disabled-one');
  });

  it('长描述按工具目录上限截断', () => {
    const catalog = buildSubagentsToolCatalog([
      makeDef({ name: 'long-desc', description: '长'.repeat(300) }),
    ]);
    expect(catalog).toContain('long-desc');
    expect(catalog.length).toBeLessThan(300);
  });
});

describe('matchSubagentByType', () => {
  it('name 精确匹配', () => {
    const pool = [makeDef({ name: 'explorer' }), makeDef({ name: 'writer' })];
    expect(matchSubagentByType(pool, 'writer')?.name).toBe('writer');
  });

  it('禁用项不命中；未命中返回 null', () => {
    const pool = [makeDef({ name: 'off', enabled: false })];
    expect(matchSubagentByType(pool, 'off')).toBeNull();
    expect(matchSubagentByType(pool, 'missing')).toBeNull();
  });
});
