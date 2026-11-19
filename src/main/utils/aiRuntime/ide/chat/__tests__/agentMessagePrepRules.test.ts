/**
 * agentMessagePrepRules — 磁盘规则恒注入 / 索引分桶语义测试
 * 覆盖：根级上下文文件全文、显式 alwaysApply、规则目录未声明文件仅进索引
 */

import {
  bucketDiskRules,
  parseRuleFrontmatter,
  renderDiskAlwaysRules,
  renderRulesIndexBlock,
  type AgentPrepRule,
} from '../agentMessagePrepCore';

/** 构造规则条目 */
function rule(overrides: Partial<AgentPrepRule> & Pick<AgentPrepRule, 'relPath' | 'content'>): AgentPrepRule {
  return {
    ...overrides,
  };
}

const ROOT_AGENTS = rule({ relPath: 'AGENTS.md', content: 'ROOT-AGENTS' });
const ROOT_CLAUDE = rule({ relPath: '.claude/CLAUDE.md', content: 'ROOT-CLAUDE' });
const APPEND_SYSTEM = rule({ relPath: '.yuna/APPEND_SYSTEM.md', content: 'APPEND' });
const ALWAYS_RULE = rule({
  relPath: '.claude/rules/always.md',
  content: 'ALWAYS-CONTENT',
  alwaysApply: true,
});
const GLOB_RULE = rule({
  relPath: '.claude/rules/glob.md',
  content: 'GLOB-CONTENT',
  alwaysApply: false,
  globPatterns: ['src/**'],
});
const MANUAL_RULE = rule({
  relPath: '.claude/rules/manual.md',
  content: 'MANUAL-CONTENT',
  alwaysApply: false,
  description: '手动规则',
});
const UNMARKED_RULE = rule({
  relPath: '.opencode/rules/idea-phase-guard.md',
  content: 'UNMARKED-CONTENT',
});

describe('parseRuleFrontmatter 启用与条件字段', () => {
  it('解析 enabled/condition/agents', () => {
    const parsed = parseRuleFrontmatter(
      '---\nenabled: false\ncondition: "x > 1"\nagents: main, explore*\n---\n正文',
    );
    expect(parsed.enabled).toBe(false);
    expect(parsed.condition).toBe('x > 1');
    expect(parsed.agents).toEqual(['main', 'explore*']);
    expect(parsed.body).toBe('正文');
  });
});

describe('bucketDiskRules 严格恒注入语义', () => {
  it('根级上下文文件始终全文注入', () => {
    const buckets = bucketDiskRules([ROOT_AGENTS, ROOT_CLAUDE, APPEND_SYSTEM]);
    expect(buckets.alwaysRules.map((item) => item.relPath)).toEqual([
      'AGENTS.md',
      '.claude/CLAUDE.md',
      '.yuna/APPEND_SYSTEM.md',
    ]);
    expect(buckets.rulebookRules).toHaveLength(0);
  });

  it('仅 alwaysApply: true 的规则目录文件全文注入', () => {
    const buckets = bucketDiskRules([ALWAYS_RULE]);
    expect(buckets.alwaysRules).toHaveLength(1);
    expect(buckets.rulebookRules).toHaveLength(0);
  });

  it('未声明 alwaysApply 的规则目录文件进入按需索引', () => {
    const buckets = bucketDiskRules([UNMARKED_RULE]);
    expect(buckets.alwaysRules).toHaveLength(0);
    expect(buckets.rulebookRules.map((item) => item.relPath)).toEqual([
      '.opencode/rules/idea-phase-guard.md',
    ]);
  });

  it('显式 false 且有 globs 进入路径匹配桶', () => {
    const buckets = bucketDiskRules([GLOB_RULE]);
    expect(buckets.globRules).toHaveLength(1);
    expect(buckets.alwaysRules).toHaveLength(0);
  });

  it('enabled 为 false 的规则不进入任何静态桶', () => {
    const buckets = bucketDiskRules([
      { relPath: '.yuna/rules/off.md', content: 'OFF', alwaysApply: true, enabled: false },
    ]);
    expect(buckets.alwaysRules).toHaveLength(0);
    expect(buckets.rulebookRules).toHaveLength(0);
    expect(buckets.conditionRules).toHaveLength(0);
  });

  it('条件规则走条件通道，不与静态桶重复注入', () => {
    const buckets = bucketDiskRules([
      { relPath: '.yuna/rules/cond.md', content: 'COND', alwaysApply: true, condition: 'x > 1' },
    ]);
    expect(buckets.alwaysRules).toHaveLength(0);
    expect(buckets.conditionRules.map((item) => item.relPath)).toEqual(['.yuna/rules/cond.md']);
  });

  it('代理作用域不匹配的规则被过滤', () => {
    const buckets = bucketDiskRules(
      [
        { relPath: '.yuna/rules/main.md', content: 'MAIN', alwaysApply: true, agents: 'main' },
        { relPath: '.yuna/rules/explore.md', content: 'EX', alwaysApply: true, agents: ['explore*'] },
      ],
      { agentName: 'explore-1' },
    );
    expect(buckets.alwaysRules.map((item) => item.relPath)).toEqual(['.yuna/rules/explore.md']);
  });

  it('显式 false 且无 globs 进入按需索引', () => {
    const buckets = bucketDiskRules([MANUAL_RULE]);
    expect(buckets.rulebookRules).toHaveLength(1);
  });
});

describe('renderDiskAlwaysRules 只渲染恒注入内容', () => {
  it('根级上下文与显式恒注入规则进正文，其余不进正文', () => {
    const result = renderDiskAlwaysRules([
      ROOT_AGENTS,
      ALWAYS_RULE,
      UNMARKED_RULE,
      MANUAL_RULE,
      GLOB_RULE,
    ]);
    expect(result.block).toContain('ROOT-AGENTS');
    expect(result.block).toContain('ALWAYS-CONTENT');
    expect(result.block).not.toContain('UNMARKED-CONTENT');
    expect(result.block).not.toContain('MANUAL-CONTENT');
    expect(result.block).not.toContain('GLOB-CONTENT');
  });
});

describe('renderDiskAlwaysRules 注入前补闭合代码围栏', () => {
  it('恒注入规则结尾未闭合围栏在注入块中补闭合', () => {
    const source = rule({ relPath: 'AGENTS.md', content: '说明\n```ts\nconst a = 1;' });
    const result = renderDiskAlwaysRules([source]);
    expect(result.block).toContain('说明\n```ts\nconst a = 1;\n```');
  });

  it('已闭合围栏正文保持原样且不重复补闭合', () => {
    const source = rule({ relPath: 'AGENTS.md', content: '```ts\nconst a = 1;\n```' });
    const result = renderDiskAlwaysRules([source]);
    expect(result.block).toContain('```ts\nconst a = 1;\n```');
    expect(result.block).not.toContain('const a = 1;\n```\n```');
  });
});

describe('renderRulesIndexBlock 按需规则可见', () => {
  it('未声明规则与手动规则进入索引', () => {
    const block = renderRulesIndexBlock({
      diskRulebookRules: [UNMARKED_RULE, MANUAL_RULE],
      configuredRules: [],
      matchedConfiguredGlobNames: new Set<string>(),
    });
    expect(block).toContain('.opencode/rules/idea-phase-guard.md');
    expect(block).toContain('.claude/rules/manual.md');
    expect(block).toContain('手动规则');
  });
});
