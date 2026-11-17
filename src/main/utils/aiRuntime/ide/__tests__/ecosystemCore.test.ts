/**
 * 生态内核单测（P-6）：发现去重 / 技能包校验 / 钩子契约 / 命令注册表
 */
import { dedupeDiscoveredItems, type DiscoveredItem } from '../plugins/ecosystemDiscoveryCore';
import { buildSkillPackageIndex, validateSkillManifest } from '../skills/skillPackageCore';
import { runHooks, type HookDefinition } from '../../core/hookContractCore';
import { createSlashCommandRegistry, normalizeCommandName } from '../chat/slashCommandRegistryCore';

describe('生态发现去重', () => {
  const items: DiscoveredItem[] = [
    { kind: 'skill', name: 'review', source: 'builtin', path: '/b/review' },
    { kind: 'skill', name: 'review', source: 'project', path: '/p/review' },
    { kind: 'command', name: 'deploy', source: 'user', path: '/u/deploy' },
    { kind: 'skill', name: 'review', source: 'plugin', path: '/x/review' },
  ];

  it('同名同类型只保留优先级最高者并记录覆盖', () => {
    const result = dedupeDiscoveredItems(items);
    const review = result.items.filter((item) => item.kind === 'skill' && item.name === 'review');
    expect(review).toHaveLength(1);
    expect(review[0].source).toBe('project');
    expect(result.duplicates).toHaveLength(1);
    expect(result.duplicates[0].dropped).toHaveLength(2);
  });

  it('不同名称互不影响', () => {
    const result = dedupeDiscoveredItems(items);
    expect(result.items.some((item) => item.name === 'deploy')).toBe(true);
  });

  it('优先级可覆盖', () => {
    const result = dedupeDiscoveredItems(items, { priority: { builtin: 0 } });
    const review = result.items.find((item) => item.kind === 'skill' && item.name === 'review');
    expect(review?.source).toBe('builtin');
  });

  it('空输入返回空结论', () => {
    expect(dedupeDiscoveredItems([])).toEqual({ items: [], disabled: [], suppressed: [], duplicates: [] });
  });

  it('filter 剔除的条目不存活也不占用去重键', () => {
    const result = dedupeDiscoveredItems(
      [
        { kind: 'skill', name: 'review', source: 'project', path: '/p' },
        { kind: 'skill', name: 'review', source: 'user', path: '/u' },
      ],
      { filter: (item) => item.source === 'project' },
    );
    expect(result.items.map((item) => item.path)).toEqual(['/u']);
    expect(result.duplicates).toEqual([]);
  });

  it('suppress 条目占用去重键但不存活', () => {
    const result = dedupeDiscoveredItems(
      [
        { kind: 'skill', name: 'review', source: 'project', path: '/p' },
        { kind: 'skill', name: 'review', source: 'user', path: '/u' },
      ],
      { suppress: (item) => item.source === 'project' },
    );
    expect(result.items).toEqual([]);
    expect(result.suppressed.map((item) => item.path)).toEqual(['/p']);
    expect(result.duplicates).toHaveLength(1);
    expect(result.duplicates[0].kept.path).toBe('/p');
    expect(result.duplicates[0].dropped.map((item) => item.path)).toEqual(['/u']);
  });

  it('suppress 条目不做等价遮蔽，等价项仍可存活', () => {
    const result = dedupeDiscoveredItems(
      [
        { kind: 'skill', name: 'alpha', source: 'project', path: '/p' },
        { kind: 'skill', name: 'beta', source: 'user', path: '/u' },
      ],
      {
        suppress: (item) => item.source === 'project',
        equivalent: () => true,
      },
    );
    expect(result.items.map((item) => item.path)).toEqual(['/u']);
    expect(result.suppressed.map((item) => item.path)).toEqual(['/p']);
  });

  it('equivalent 跨键等价只保留优先级最高者并记录覆盖', () => {
    const result = dedupeDiscoveredItems(
      [
        { kind: 'skill', name: 'alpha', source: 'project', path: '/p' },
        { kind: 'skill', name: 'beta', source: 'user', path: '/u' },
      ],
      { equivalent: (left, right) => left.kind === right.kind },
    );
    expect(result.items.map((item) => item.path)).toEqual(['/p']);
    expect(result.duplicates).toHaveLength(1);
    expect(result.duplicates[0].kept.path).toBe('/p');
    expect(result.duplicates[0].dropped.map((item) => item.path)).toEqual(['/u']);
  });

  it('filter 态：去重前丢弃且不占同名键', () => {
    const result = dedupeDiscoveredItems(
      [
        { kind: 'skill', name: 'review', source: 'project', path: '/p' },
        { kind: 'skill', name: 'review', source: 'user', path: '/u' },
      ],
      { filter: (item) => item.source === 'project' },
    );
    expect(result.items.map((item) => item.path)).toEqual(['/u']);
    expect(result.filtered?.map((item) => item.path)).toEqual(['/p']);
    expect(result.duplicates).toEqual([]);
  });

  it('suppress 态：占同名键但不出现在结果中', () => {
    const result = dedupeDiscoveredItems(
      [
        { kind: 'skill', name: 'review', source: 'project', path: '/p' },
        { kind: 'skill', name: 'review', source: 'user', path: '/u' },
      ],
      { suppress: (item) => item.path === '/p' },
    );
    expect(result.items).toEqual([]);
    expect(result.suppressed?.map((item) => item.path)).toEqual(['/p']);
  });

  it('equivalent 态：不同键的同一文件只保留优先级最高者', () => {
    const result = dedupeDiscoveredItems(
      [
        { kind: 'skill', name: 'alpha', source: 'user', path: 'C:\\ws\\skills\\shared' },
        { kind: 'skill', name: 'beta', source: 'project', path: 'c:/ws/skills/shared' },
      ],
      {
        equivalent: (left, right) =>
          left.path.replaceAll('\\', '/').toLowerCase() ===
          right.path.replaceAll('\\', '/').toLowerCase(),
      },
    );
    expect(result.items.map((item) => item.name)).toEqual(['beta']);
    expect(result.equivalentShadowed?.map((item) => item.name)).toEqual(['alpha']);
  });

  it('停用来源不占同名键且单独登记', () => {
    const result = dedupeDiscoveredItems(
      [
        { kind: 'skill', name: 'review', source: 'project', path: '/p', provider: 'claude' },
        { kind: 'skill', name: 'review', source: 'user', path: '/u', provider: 'user' },
      ],
      { isItemDisabled: (item) => item.provider === 'claude' },
    );
    expect(result.items.map((item) => item.path)).toEqual(['/u']);
    expect(result.disabled.map((item) => item.path)).toEqual(['/p']);
    expect(result.duplicates).toEqual([]);
  });
});

describe('技能包校验', () => {
  it('合法清单通过并规范化', () => {
    const result = validateSkillManifest({
      name: 'code-review',
      version: '1.2.3',
      description: '代码评审技能',
      entry: 'SKILL.md',
      files: ['SKILL.md', 'refs/a.md'],
    });
    expect(result.ok).toBe(true);
    expect(result.manifest?.name).toBe('code-review');
    expect(result.manifest?.files).toHaveLength(2);
  });

  it('缺名与非法名被拒', () => {
    expect(validateSkillManifest({}).ok).toBe(false);
    expect(validateSkillManifest({ name: 'bad name' }).ok).toBe(false);
    expect(validateSkillManifest(null).ok).toBe(false);
  });

  it('入口路径越界被拒，版本非语义化只告警', () => {
    expect(validateSkillManifest({ name: 'x', entry: '../escape.md' }).ok).toBe(false);
    const result = validateSkillManifest({ name: 'x', version: 'v1' });
    expect(result.ok).toBe(true);
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it('建索引时同名冲突可见', () => {
    const index = buildSkillPackageIndex([
      { name: 'review' },
      { name: 'Review', description: '另一个' },
      { name: 'deploy' },
    ]);
    expect(index.byName.size).toBe(2);
    expect(index.conflicts).toHaveLength(1);
    expect(index.conflicts[0].manifests).toHaveLength(2);
  });
});

describe('钩子契约', () => {
  const preHook: HookDefinition = {
    name: 'pre-guard',
    kind: 'pre-tool',
    handler: () => ({ mutatedInput: { safe: true } }),
  };

  it('前置钩子可改写入参', async () => {
    const result = await runHooks('pre-tool', [preHook], { toolName: 'write', input: { safe: false } });
    expect(result.allowed).toBe(true);
    expect(result.input).toEqual({ safe: true });
  });

  it('前置钩子拒绝时短路并给出原因', async () => {
    const deny: HookDefinition = {
      name: 'deny',
      kind: 'pre-tool',
      handler: () => ({ allow: false, reason: '禁止写生产配置' }),
    };
    const after: HookDefinition = { name: 'after', kind: 'pre-tool', handler: () => ({ allow: true }) };
    const result = await runHooks('pre-tool', [deny, after], { toolName: 'write' });
    expect(result.allowed).toBe(false);
    expect(result.blockedBy).toBe('deny');
    expect(result.results).toHaveLength(1);
  });

  it('钩子异常被隔离且不阻断', async () => {
    const boom: HookDefinition = {
      name: 'boom',
      kind: 'post-tool',
      handler: () => {
        throw new Error('钩子炸了');
      },
    };
    const note: HookDefinition = {
      name: 'note',
      kind: 'post-tool',
      handler: () => ({ note: '已记录' }),
    };
    const result = await runHooks('post-tool', [boom, note], { toolName: 'read' });
    expect(result.allowed).toBe(true);
    expect(result.errors[0].name).toBe('boom');
    expect(result.notes).toEqual(['已记录']);
  });

  it('只执行指定类型的钩子', async () => {
    let called = 0;
    const sessionHook: HookDefinition = {
      name: 'session',
      kind: 'session-end',
      handler: () => {
        called += 1;
      },
    };
    await runHooks('pre-tool', [sessionHook], {});
    expect(called).toBe(0);
  });
});

describe('斜杠命令注册表', () => {
  it('归一化去前导斜杠并小写', () => {
    expect(normalizeCommandName('  /Review ')).toBe('review');
    expect(normalizeCommandName('///')).toBe('');
  });

  it('同名同来源允许覆盖', () => {
    const registry = createSlashCommandRegistry();
    expect(registry.register({ name: '/review', source: 'user', description: 'v1' }).ok).toBe(true);
    expect(registry.register({ name: 'review', source: 'user', description: 'v2' }).ok).toBe(true);
    expect(registry.resolve('REVIEW')?.description).toBe('v2');
  });

  it('同名跨来源冲突并记录', () => {
    const registry = createSlashCommandRegistry();
    registry.register({ name: 'review', source: 'user' });
    const result = registry.register({ name: 'review', source: 'plugin' });
    expect(result.ok).toBe(false);
    expect(result.conflict?.existingSource).toBe('user');
    expect(registry.conflicts()).toHaveLength(1);
  });

  it('注销受来源约束', () => {
    const registry = createSlashCommandRegistry();
    registry.register({ name: 'review', source: 'user' });
    expect(registry.unregister('review', 'plugin')).toBe(false);
    expect(registry.unregister('review', 'user')).toBe(true);
    expect(registry.resolve('review')).toBeUndefined();
  });

  it('列表按名称升序', () => {
    const registry = createSlashCommandRegistry();
    registry.register({ name: 'zeta' });
    registry.register({ name: 'alpha' });
    expect(registry.list().map((item) => item.normalizedName)).toEqual(['alpha', 'zeta']);
  });
});
