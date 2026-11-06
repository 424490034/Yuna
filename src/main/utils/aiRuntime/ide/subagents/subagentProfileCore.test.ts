/**
 * subagentProfileCore.test — 子代理定义池核心纯函数测试
 */

import {
  normalizeSubagent,
  mergeDefinitionSources,
  filterEnabledDefinitions,
  buildSubagentsSystemAppend,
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
      tools: [],
      thinkingLevel: '',
    });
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

describe('buildSubagentsSystemAppend', () => {
  it('空池返回空串', () => {
    expect(buildSubagentsSystemAppend([])).toBe('');
  });

  it('仅渲染 enabled 项且包含 memoryScope 行', () => {
    const pool = [
      makeDef({ name: 'explorer', description: '只读探索', memoryScope: 'project' }),
      makeDef({ name: 'disabled-one', enabled: false }),
    ];
    const block = buildSubagentsSystemAppend(pool);
    expect(block).toContain('#### Subagents');
    expect(block).toContain('explorer');
    expect(block).toContain('只读探索');
    expect(block).toContain('project');
    expect(block).toContain('TaskCreate');
    expect(block).not.toContain('disabled-one');
  });

  it('主提示只渲染索引，不注入工作指令正文', () => {
    const pool = [
      makeDef({
        name: 'writer',
        description: '写作代理',
        instructions: '第一行指令\n第二行指令\n第三行指令',
      }),
    ];
    const block = buildSubagentsSystemAppend(pool);
    expect(block).toContain('writer');
    expect(block).toContain('写作代理');
    expect(block).not.toContain('工作指令：');
    expect(block).not.toContain('第一行指令');
  });

  it('超长 instructions 不进入主提示（保持前缀稳定）', () => {
    const pool = [
      makeDef({ name: 'huge', instructions: '长'.repeat(5_000) }),
    ];
    const block = buildSubagentsSystemAppend(pool);
    expect(block).not.toContain('长长长');
    expect(block.length).toBeLessThan(3_000);
  });

  it('块总字节预算兜底：超预算条目省略并标注', () => {
    const pool = Array.from({ length: 200 }, (_, i) =>
      makeDef({
        name: `agent-${i}`,
        description: `代理-${i}`,
        instructions: '指令'.repeat(1_200),
        origin: 'disk',
      }),
    );
    const block = buildSubagentsSystemAppend(pool);
    expect(Buffer.byteLength(block, 'utf8')).toBeLessThan(10_000);
    expect(block).toContain('agent-0');
    expect(block).toContain('省略');
  });

  it('指令缺省时索引条目不出现工作指令段', () => {
    const block = buildSubagentsSystemAppend([makeDef({ name: 'bare', instructions: '' })]);
    expect(block).toContain('bare');
    expect(block).not.toContain('工作指令：');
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
