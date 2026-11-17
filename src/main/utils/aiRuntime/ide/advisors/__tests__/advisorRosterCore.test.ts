/**
 * advisorRosterCore 单测 — 名册解析、归一、去重与匹配
 */

import { EMPTY_ROSTER_POLICY, matchAdvisorRosterEntry, normalizeAdvisorTools, parseAdvisorRoster } from '../advisorRosterCore';

describe('parseAdvisorRoster', () => {
  it('空文本返回空名册', () => {
    expect(parseAdvisorRoster('')).toEqual({
      instructions: '',
      advisors: [],
      warnings: [],
      policy: EMPTY_ROSTER_POLICY,
    });
    expect(parseAdvisorRoster('   ')).toEqual({
      instructions: '',
      advisors: [],
      warnings: [],
      policy: EMPTY_ROSTER_POLICY,
    });
  });

  it('解析全局指令与条目字段', () => {
    const roster = parseAdvisorRoster(`
instructions: |
  重点关注回归风险
advisors:
  - name: reviewer
    model: openai/gpt-5
    tools: [read, grep, read]
    reviewMode: agent-end
    reviewInterval: 2
    instructions: |
      只读审查
`);
    expect(roster.warnings).toEqual([]);
    expect(roster.instructions).toBe('重点关注回归风险');
    expect(roster.advisors).toEqual([
      {
        name: 'reviewer',
        model: 'openai/gpt-5',
        tools: ['read', 'grep'],
        reviewMode: 'agent-end',
        reviewInterval: 2,
        instructions: '只读审查',
      },
    ]);
  });

  it('解析审查策略与自动升级声明', () => {
    const roster = parseAdvisorRoster(`
enabled: true
reviewMode: agent-end
autoUpgrade:
  enabled: true
  minChangedLines: 500
  minChangedFiles: 6
  minRequestChars: 200
`);
    expect(roster.policy.enabled).toBe(true);
    expect(roster.policy.reviewMode).toBe('agent-end');
    expect(roster.policy.autoUpgrade).toEqual({
      enabled: true,
      minChangedLines: 500,
      minChangedFiles: 6,
      minRequestChars: 200,
    });
  });

  it('同名条目后者覆盖前者', () => {    const roster = parseAdvisorRoster(`
advisors:
  - name: Reviewer
    model: first
  - name: reviewer
    model: second
`);
    expect(roster.advisors).toHaveLength(1);
    expect(roster.advisors[0].model).toBe('second');
  });

  it('缺少 name 的条目被丢弃并告警', () => {
    const roster = parseAdvisorRoster(`
advisors:
  - model: x
  - name: ok
`);
    expect(roster.advisors.map((item) => item.name)).toEqual(['ok']);
    expect(roster.warnings).toHaveLength(1);
  });

  it('非法节奏与间隔回落继承', () => {
    const roster = parseAdvisorRoster(`
advisors:
  - name: r
    reviewMode: always
    reviewInterval: -2
`);
    expect(roster.advisors[0].reviewMode).toBe('');
    expect(roster.advisors[0].reviewInterval).toBeNull();
  });

  it('YAML 解析失败返回空名册并告警', () => {
    const roster = parseAdvisorRoster('advisors: [unclosed');
    expect(roster.advisors).toEqual([]);
    expect(roster.warnings[0]).toContain('名册解析失败');
  });

  it('advisors 非数组时告警', () => {
    const roster = parseAdvisorRoster('advisors: nope');
    expect(roster.advisors).toEqual([]);
    expect(roster.warnings[0]).toContain('必须为数组');
  });
});

describe('normalizeAdvisorTools', () => {
  it('支持数组与逗号串并去重', () => {
    expect(normalizeAdvisorTools(['Read', ' grep ', 'read'])).toEqual(['read', 'grep']);
    expect(normalizeAdvisorTools('read, Grep,grep')).toEqual(['read', 'grep']);
    expect(normalizeAdvisorTools(undefined)).toEqual([]);
  });
});

describe('matchAdvisorRosterEntry', () => {
  it('大小写与空白归一匹配', () => {
    const roster = parseAdvisorRoster('advisors:\n  - name: Code Reviewer\n');
    expect(matchAdvisorRosterEntry(roster, ' code reviewer ')?.name).toBe('Code Reviewer');
    expect(matchAdvisorRosterEntry(roster, 'missing')).toBeNull();
    expect(matchAdvisorRosterEntry(roster, '')).toBeNull();
  });
});

describe('includeReasoning 解析', () => {
  it('显式 false 表示只读证据模式', () => {
    const roster = parseAdvisorRoster(`
advisors:
  - name: evidence-only
    includeReasoning: false
  - name: with-reasoning
    includeReasoning: true
  - name: default
`);
    expect(roster.advisors[0].includeReasoning).toBe(false);
    expect(roster.advisors[1].includeReasoning).toBe(true);
    expect(roster.advisors[2].includeReasoning).toBeUndefined();
  });

  it('非布尔值按未声明处理', () => {
    const roster = parseAdvisorRoster('advisors:\n  - name: odd\n    includeReasoning: maybe\n');
    expect(roster.advisors[0].includeReasoning).toBeUndefined();
  });
});
