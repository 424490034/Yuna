/**
 * @jest-environment node
 */
import {
  filterSubagentContextRules,
  isAgentsMdRulePath,
} from '../subagentContextRuleCore';

describe('isAgentsMdRulePath', () => {
  it('识别根级与嵌套 AGENTS.md（大小写不敏感）', () => {
    expect(isAgentsMdRulePath('AGENTS.md')).toBe(true);
    expect(isAgentsMdRulePath('agents.md')).toBe(true);
    expect(isAgentsMdRulePath('.codex/AGENTS.md')).toBe(true);
    expect(isAgentsMdRulePath('packages\\app\\Agents.MD')).toBe(true);
  });

  it('不把其他规则文件误判为 AGENTS.md', () => {
    expect(isAgentsMdRulePath('CLAUDE.md')).toBe(false);
    expect(isAgentsMdRulePath('.yuna/rules/style.mdc')).toBe(false);
    expect(isAgentsMdRulePath('.yuna/APPEND_SYSTEM.md')).toBe(false);
    expect(isAgentsMdRulePath('AGENTS.md.bak')).toBe(false);
    expect(isAgentsMdRulePath('')).toBe(false);
  });
});

describe('filterSubagentContextRules', () => {
  const rules = [
    { relPath: 'AGENTS.md', content: '项目规范', alwaysApply: true },
    { relPath: '.codex/AGENTS.md', content: '兼容层规范' },
    { relPath: '.yuna/rules/style.md', content: '代码风格', alwaysApply: true },
    { relPath: 'CLAUDE.md', content: '兼容层规则' },
  ];

  it('默认排除所有 AGENTS.md 并保留 RULES/alwaysApply 条目', () => {
    const result = filterSubagentContextRules(rules);
    expect(result.map((rule) => rule.relPath)).toEqual([
      '.yuna/rules/style.md',
      'CLAUDE.md',
    ]);
    // info 保留条目内容与 frontmatter 语义不变
    expect(result[0]).toMatchObject({ content: '代码风格', alwaysApply: true });
  });

  it('显式关闭排除时原样返回', () => {
    const result = filterSubagentContextRules(rules, false);
    expect(result.map((rule) => rule.relPath)).toEqual([
      'AGENTS.md',
      '.codex/AGENTS.md',
      '.yuna/rules/style.md',
      'CLAUDE.md',
    ]);
  });

  it('返回新数组，不修改入参', () => {
    const result = filterSubagentContextRules(rules, false);
    expect(result).not.toBe(rules);
    expect(rules).toHaveLength(4);
  });
});
