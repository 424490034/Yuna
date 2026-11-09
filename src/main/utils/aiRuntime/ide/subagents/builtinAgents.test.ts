/**
 * builtinAgents 单测 — 内置审查代理定义与合并优先级
 */

import { IDE_BUILTIN_SUBAGENTS } from './builtinAgents';
import { matchSubagentByType, mergeDefinitionSources, type RuntimeSubagentDefinition } from './subagentProfileCore';

describe('IDE_BUILTIN_SUBAGENTS', () => {
  it('提供只读 reviewer 且不含写/命令工具', () => {
    const reviewer = IDE_BUILTIN_SUBAGENTS.find((item) => item.name === 'reviewer');
    expect(reviewer).toBeDefined();
    expect(reviewer?.origin).toBe('builtin');
    expect(reviewer?.tools).toContain('read_file');
    expect(reviewer?.tools).not.toContain('run_command');
    expect(reviewer?.tools).not.toContain('write');
    expect(reviewer?.tools).not.toContain('edit');
    expect(reviewer?.instructions).toContain('### Verdict');
  });

  it('同名用户定义覆盖内置定义', () => {
    const custom: RuntimeSubagentDefinition = {
      id: 'user:reviewer',
      name: 'reviewer',
      description: '自定义审查',
      instructions: 'custom',
      memoryScope: 'none',
      enabled: true,
      origin: 'user',
      model: '',
      tools: [],
      thinkingLevel: '',
    };
    const merged = mergeDefinitionSources([custom], IDE_BUILTIN_SUBAGENTS);
    expect(merged).toHaveLength(1);
    expect(merged[0].origin).toBe('user');
  });

  it('按名称匹配且大小写不敏感', () => {
    expect(matchSubagentByType(IDE_BUILTIN_SUBAGENTS, 'REVIEWER')?.name).toBe('reviewer');
  });
});
