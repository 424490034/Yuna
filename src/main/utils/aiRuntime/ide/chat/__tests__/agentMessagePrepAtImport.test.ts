/**
 * agentMessagePrepCore 规则 @ 引用内联展开接线测试：
 * - 提供 workspaceRoot 时规则注入前执行展开（含引用规则注入后含内联内容）
 * - 无引用规则输出字节不变；未提供 workspaceRoot 时与既有行为完全一致
 * - 环路截断告警并入规则降级文案
 */

import {
  prepareAgentUserTurn,
  type AgentPrepRule,
} from '../agentMessagePrepCore';

/** 内存文件读取注入（键为正斜杠绝对路径） */
function mapReader(files: Record<string, string>): (absPath: string) => string | null {
  return (absPath: string): string | null => files[absPath.replace(/\\/g, '/')] ?? null;
}

/** 恒注入规则含 @ 引用：注入后含内联内容 */
describe('prepareAgentUserTurn 规则 @ 引用内联展开', () => {
  it('恒注入规则含 @ 引用时注入后含内联内容', () => {
    const rules: AgentPrepRule[] = [
      { relPath: 'AGENTS.md', content: '规则头\n@docs/conventions.md' },
    ];
    const prep = prepareAgentUserTurn({
      userText: '普通消息',
      commands: [],
      skills: [],
      rules,
      workspaceRoot: 'D:/w',
      ruleImportReader: mapReader({ 'D:/w/docs/conventions.md': '约定内容' }),
    });
    expect(prep.rulesSystemBlock).toContain('约定内容');
  });

  it('引用相对规则文件自身目录解析', () => {
    const rules: AgentPrepRule[] = [
      { relPath: '.yuna/rules/x.md', content: '@shared.md', alwaysApply: true },
    ];
    const prep = prepareAgentUserTurn({
      userText: '普通消息',
      commands: [],
      skills: [],
      rules,
      workspaceRoot: 'D:/w',
      ruleImportReader: mapReader({ 'D:/w/.yuna/rules/shared.md': '共享内容' }),
    });
    expect(prep.rulesSystemBlock).toContain('共享内容');
  });

  it('缺失引用文件保留原 @path token 不替换', () => {
    const rules: AgentPrepRule[] = [{ relPath: 'AGENTS.md', content: '前 @missing.md 后' }];
    const prep = prepareAgentUserTurn({
      userText: '普通消息',
      commands: [],
      skills: [],
      rules,
      workspaceRoot: 'D:/w',
      ruleImportReader: mapReader({}),
    });
    expect(prep.rulesSystemBlock).toContain('前 @missing.md 后');
    expect(prep.rulesSystemBlock).not.toContain('未展开');
  });

  it('环路截断告警并入规则降级文案', () => {
    const rules: AgentPrepRule[] = [{ relPath: 'AGENTS.md', content: '@self.md' }];
    const prep = prepareAgentUserTurn({
      userText: '普通消息',
      commands: [],
      skills: [],
      rules,
      workspaceRoot: 'D:/w',
      ruleImportReader: mapReader({ 'D:/w/self.md': 'S\n@AGENTS.md' }),
    });
    expect(prep.ruleBudgetDegradations.some((w) => w.includes('环路'))).toBe(true);
  });

  it('磁盘 glob 规则命中块同样含内联内容', () => {
    const rules: AgentPrepRule[] = [
      {
        relPath: '.claude/rules/g.md',
        content: 'G\n@extra.md',
        alwaysApply: false,
        globPatterns: ['**/*.ts'],
      },
    ];
    const prep = prepareAgentUserTurn({
      userText: '看下 @src/a.ts',
      commands: [],
      skills: [],
      rules,
      workspaceFiles: ['src/a.ts'],
      workspaceRoot: 'D:/w',
      ruleImportReader: mapReader({ 'D:/w/.claude/rules/extra.md': 'EXTRA' }),
    });
    expect(prep.diskGlobRuleBlocks.join('\n')).toContain('EXTRA');
  });

  it('无引用规则输出与未提供 workspaceRoot 时逐字节一致', () => {
    const rules: AgentPrepRule[] = [
      { relPath: 'AGENTS.md', content: '纯文本规则 contact user@host.com' },
      { relPath: '.yuna/rules/Style.md', content: '使用中文注释' },
    ];
    const withRoot = prepareAgentUserTurn({
      userText: '普通消息',
      commands: [],
      skills: [],
      rules,
      workspaceRoot: 'D:/w',
      ruleImportReader: mapReader({}),
      // info 关闭祖先上下文收集：本用例只验证「无 @ 引用时提供 workspaceRoot 不改变输出字节」
      ancestorContext: { enabled: false },
    });
    const withoutRoot = prepareAgentUserTurn({
      userText: '普通消息',
      commands: [],
      skills: [],
      rules,
    });
    expect(withRoot.rulesSystemBlock).toBe(withoutRoot.rulesSystemBlock);
    expect(withRoot.rulesIndexBlock).toBe(withoutRoot.rulesIndexBlock);
    expect(withRoot.diskGlobRuleBlocks).toEqual(withoutRoot.diskGlobRuleBlocks);
    expect(withRoot.ruleBudgetDegradations).toEqual(withoutRoot.ruleBudgetDegradations);
  });

  it('@ 引用内容结尾未闭合围栏在主文件末尾补闭合且不改动原规则', () => {
    const rules: AgentPrepRule[] = [{ relPath: 'AGENTS.md', content: '规则头\n@snippet.md' }];
    const prep = prepareAgentUserTurn({
      userText: '普通消息',
      commands: [],
      skills: [],
      rules,
      workspaceRoot: 'D:/w',
      ruleImportReader: mapReader({ 'D:/w/snippet.md': '```ts\nconst a = 1;' }),
    });
    expect(prep.rulesSystemBlock).toContain('const a = 1;\n```');
    // info 仅注入块补闭合，原始规则内容不被就地修改
    expect(rules[0].content).toBe('规则头\n@snippet.md');
  });

  it('未提供 workspaceRoot 时磁盘规则结尾未闭合围栏同样在注入块补闭合', () => {
    const rules: AgentPrepRule[] = [{ relPath: 'AGENTS.md', content: '~~~\ncode' }];
    const prep = prepareAgentUserTurn({
      userText: '普通消息',
      commands: [],
      skills: [],
      rules,
    });
    expect(prep.rulesSystemBlock).toContain('~~~\ncode\n~~~');
  });
});
