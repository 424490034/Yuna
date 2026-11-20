/**
 * ruleBuckets 单测：规则六桶漏斗分流语义。
 * 优先级：disabled 先于一切 → builtin 开关 → agents 域 → TTSR → alwaysApply → rulebook。
 */
import { bucketRules, createNoopTtsrManager, type TtsrManagerLike } from '../ruleBuckets';
import { BUILTIN_DEFAULTS_PROVIDER_ID, type Rule } from '../ruleTypes';

/** 构造测试规则（缺省无任何分流字段） */
function makeRule(overrides: Partial<Rule> & { name: string }): Rule {
  return {
    path: `rules/${overrides.name}.md`,
    content: `${overrides.name} 正文`,
    _source: { provider: 'project', path: `rules/${overrides.name}.md` },
    ...overrides,
  };
}

/** 记录注册调用的桩管理器（验证 TTSR 副作用） */
function makeSpyManager(accepts = true): TtsrManagerLike & { added: string[]; replaced: string[][] } {
  const manager = {
    added: [] as string[],
    replaced: [] as string[][],
    addRule(rule: Rule): boolean {
      manager.added.push(rule.name);
      return accepts;
    },
    replaceRules(rules: readonly Rule[]): Set<string> {
      manager.replaced.push(rules.map((r) => r.name));
      return new Set(rules.map((r) => r.name));
    },
  };
  return manager;
}

describe('bucketRules 六桶分流', () => {
  it('disabled 命名剔除先于一切（不进 TTSR 也不进 rulebook 输出）', () => {
    const manager = makeSpyManager();
    const rules = [
      makeRule({ name: 'alpha', description: 'A' }),
      makeRule({ name: 'beta', description: 'B', condition: ['error'] }),
    ];
    const out = bucketRules(rules, manager, { disabledRules: [' alpha ', ''] });
    // info 空白裁剪后的名单生效；空串名单忽略
    expect(out.rulebookRules).toHaveLength(0);
    expect(out.alwaysApplyRules).toHaveLength(0);
    // info 被 disabled 的规则即使带 condition 也不注册 TTSR，仅入围 beta 注册
    expect(manager.added).toEqual(['beta']);
  });

  it('builtinRules=false 剔除 builtin-defaults provider 规则', () => {
    const manager = makeSpyManager();
    const rules = [
      makeRule({ name: 'bundled-a', description: 'A', _source: { provider: BUILTIN_DEFAULTS_PROVIDER_ID, path: 'x' } }),
      makeRule({ name: 'user-a', description: 'B' }),
    ];
    const out = bucketRules(rules, manager, { builtinRules: false });
    expect(out.rulebookRules.map((r) => r.name)).toEqual(['user-a']);
  });

  it('builtinRules 缺省视为开启（builtin-defaults 保留）', () => {
    const manager = makeSpyManager();
    const rules = [makeRule({ name: 'bundled-a', description: 'A', _source: { provider: BUILTIN_DEFAULTS_PROVIDER_ID, path: 'x' } })];
    const out = bucketRules(rules, manager, {});
    expect(out.rulebookRules.map((r) => r.name)).toEqual(['bundled-a']);
  });

  it('agents globs 不匹配 agentName 时剔除（大小写不敏感）', () => {
    const manager = makeSpyManager();
    const rules = [
      makeRule({ name: 'only-main', description: 'A', agents: ['main'] }),
      makeRule({ name: 'only-reviewer', description: 'B', agents: ['REVIEWER'] }),
      makeRule({ name: 'wildcard', description: 'C', agents: ['rev*'] }),
      makeRule({ name: 'anywhere', description: 'D' }),
    ];
    const out = bucketRules(rules, manager, { agentName: 'reviewer' });
    expect(out.rulebookRules.map((r) => r.name)).toEqual(['only-reviewer', 'wildcard', 'anywhere']);
  });

  it('agentName 缺省关闭 agents 域过滤', () => {
    const manager = makeSpyManager();
    const rules = [makeRule({ name: 'only-main', description: 'A', agents: ['main'] })];
    const out = bucketRules(rules, manager, {});
    expect(out.rulebookRules.map((r) => r.name)).toEqual(['only-main']);
  });

  it('TTSR 桶：condition/astCondition/question 命中且管理器接受时跳过静态桶', () => {
    const manager = makeSpyManager(true);
    const rules = [
      makeRule({ name: 'cond', description: 'A', condition: ['error'] }),
      makeRule({ name: 'ast', description: 'B', astCondition: ['fn($$$)'] }),
      makeRule({ name: 'questioned', description: 'C', question: '是否越权？' }),
    ];
    const out = bucketRules(rules, manager, {});
    // info 注册成功即从 always/rulebook 移除
    expect(out.rulebookRules).toHaveLength(0);
    expect(out.alwaysApplyRules).toHaveLength(0);
    expect(manager.added).toEqual(['cond', 'ast', 'questioned']);
  });

  it('TTSR 空管理器退化：addRule 恒 false 时 condition 规则按原序落入后续桶', () => {
    const manager = createNoopTtsrManager();
    const rules = [
      makeRule({ name: 'cond-always', alwaysApply: true, condition: ['error'] }),
      makeRule({ name: 'cond-book', description: 'D', condition: ['error'] }),
    ];
    const out = bucketRules(rules, manager, {});
    // info 本项目唯一显式退化：TTSR 桶恒空，condition 规则继续走 always/rulebook 判定
    expect(out.alwaysApplyRules.map((r) => r.name)).toEqual(['cond-always']);
    expect(out.rulebookRules.map((r) => r.name)).toEqual(['cond-book']);
  });

  it('replaceTtsrRules 快照整体替换：命中名单内的规则不再重复注册', () => {
    const manager = makeSpyManager(true);
    const rules = [makeRule({ name: 'cond', description: 'A', condition: ['x'] })];
    const out = bucketRules(rules, manager, { replaceTtsrRules: true });
    expect(out.rulebookRules).toHaveLength(0);
    // info replace 收到全量入围规则；命中名单内的规则不再逐条 addRule
    expect(manager.replaced).toEqual([['cond']]);
    expect(manager.added).toEqual([]);
  });

  it('alwaysApply=true 进恒注入桶（先于 rulebook 判定）', () => {
    const manager = makeSpyManager();
    const rules = [makeRule({ name: 'always-book', alwaysApply: true, description: 'D' })];
    const out = bucketRules(rules, manager, {});
    expect(out.alwaysApplyRules.map((r) => r.name)).toEqual(['always-book']);
    expect(out.rulebookRules).toHaveLength(0);
  });

  it('rulebook 桶：有 description 且非 always/TTSR 的规则进索引桶', () => {
    const manager = makeSpyManager();
    const rules = [
      makeRule({ name: 'book', description: 'D' }),
      makeRule({ name: 'no-desc', alwaysApply: false }),
      makeRule({ name: 'false-desc', description: '' }),
    ];
    const out = bucketRules(rules, manager, {});
    expect(out.rulebookRules.map((r) => r.name)).toEqual(['book']);
    // info 无 description 且非恒注入的规则不进任何输出桶
    expect(out.alwaysApplyRules).toHaveLength(0);
  });

  it('入围顺序保持输入顺序（桶内稳定）', () => {
    const manager = makeSpyManager();
    const rules = [makeRule({ name: 'b', description: 'B' }), makeRule({ name: 'a', description: 'A' })];
    const out = bucketRules(rules, manager, {});
    expect(out.rulebookRules.map((r) => r.name)).toEqual(['b', 'a']);
  });
});

describe('createNoopTtsrManager 退化管理器', () => {
  it('addRule 恒返回 false 且 replaceRules 返回空集', () => {
    const manager = createNoopTtsrManager();
    expect(manager.addRule(makeRule({ name: 'x' }))).toBe(false);
    expect(manager.replaceRules([makeRule({ name: 'x' })]).size).toBe(0);
  });
});
