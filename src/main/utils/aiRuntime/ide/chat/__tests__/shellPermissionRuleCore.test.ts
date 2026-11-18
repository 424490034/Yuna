/**
 * @jest-environment node
 */
// info shellPermissionRuleCore 单元测试：按段聚合 deny/ask/allow 与绕过反例

import {
  hasShellAskRule,
  resolveShellPermissionFromRules,
} from '../shellPermissionRuleCore';
import type {
  AgentToolPermissionRule,
  ApprovalToolCall,
} from '../toolPermissionRuleEngine';

/** 构造 shell 调用入参 */
function shellCall(command: string): ApprovalToolCall {
  return { name: 'run_command', arguments: { command } };
}

/** 构造规则 */
function rule(
  behavior: AgentToolPermissionRule['behavior'],
  ruleContent: string,
): AgentToolPermissionRule {
  return { behavior, toolName: 'run_command', ruleContent };
}

/** 单段命令保持既有整条匹配语义 */
describe('resolveShellPermissionFromRules 单段命令', () => {
  it('keeps a single-command allow rule working', () => {
    expect(resolveShellPermissionFromRules(shellCall('git status'), [rule('allow', 'git *')])).toBe(
      'allow',
    );
  });

  it('returns delegate without matching rules', () => {
    expect(resolveShellPermissionFromRules(shellCall('git status'), [])).toBe('delegate');
  });
});

/** 复合命令按段聚合 */
describe('resolveShellPermissionFromRules 复合命令', () => {
  it('does not let a whole-line allow rule cover a dangerous segment', () => {
    expect(
      resolveShellPermissionFromRules(shellCall('git status && rm x'), [rule('allow', 'git*')]),
    ).toBe('delegate');
  });

  it('allows a literal && chain only when every segment is explicitly allowed', () => {
    expect(
      resolveShellPermissionFromRules(shellCall('git status && git diff'), [
        rule('allow', 'git *'),
      ]),
    ).toBe('allow');
  });

  it('deny on any segment wins over a whole-line allow', () => {
    expect(
      resolveShellPermissionFromRules(shellCall('git status && rm -rf build'), [
        rule('allow', 'git *'),
        rule('deny', 'rm *'),
      ]),
    ).toBe('deny');
  });

  it('deny on the whole line wins even when segments do not match', () => {
    expect(
      resolveShellPermissionFromRules(shellCall('git status && rm x'), [
        rule('deny', 'git status && rm x'),
      ]),
    ).toBe('deny');
  });

  it('degrades a segment ask to deny when prompts are unavailable', () => {
    expect(
      resolveShellPermissionFromRules(
        shellCall('git status && rm x'),
        [rule('ask', 'rm *')],
        { avoidPermissionPrompts: true },
      ),
    ).toBe('deny');
  });

  it('does not auto-allow a compound line with redirection', () => {
    expect(
      resolveShellPermissionFromRules(shellCall('git status && git diff > out.txt'), [
        rule('allow', 'git *'),
      ]),
    ).toBe('delegate');
  });

  it('does not let a whole-line allow rule cover a piped dangerous segment', () => {
    expect(
      resolveShellPermissionFromRules(shellCall('git status | rm x'), [rule('allow', 'git*')]),
    ).toBe('delegate');
  });

  it('does not auto-allow a cd chain even when cd itself matches an allow rule', () => {
    expect(
      resolveShellPermissionFromRules(shellCall('cd x && rm y'), [rule('allow', 'cd *')]),
    ).toBe('delegate');
  });

  it('never auto-allows an unparseable compound line', () => {
    expect(
      resolveShellPermissionFromRules(shellCall('echo $(git status)'), [
        rule('allow', 'echo *'),
      ]),
    ).toBe('delegate');
  });
});

/** 规则记录覆盖常用命令：单条 glob 规则命中同族命令与参数变体 */
describe('规则记录覆盖常用命令', () => {
  it('一条 git * 规则覆盖同族常用命令', () => {
    const rules = [rule('allow', 'git *')];
    for (const command of ['git status', 'git diff --stat', 'git log --oneline -5']) {
      expect(resolveShellPermissionFromRules(shellCall(command), rules)).toBe('allow');
    }
  });

  it('同族命令的复合链在每段命中时放行', () => {
    expect(
      resolveShellPermissionFromRules(shellCall('git status && git diff --stat'), [
        rule('allow', 'git *'),
      ]),
    ).toBe('allow');
  });

  it('一条 rm * 规则覆盖参数变体且拒绝优先', () => {
    expect(
      resolveShellPermissionFromRules(shellCall('git status && rm -rf build'), [
        rule('allow', 'git *'),
        rule('deny', 'rm *'),
      ]),
    ).toBe('deny');
  });
});

/** 段级 ask 规则识别 */
describe('hasShellAskRule', () => {
  it('finds an ask rule on a compound segment', () => {
    expect(hasShellAskRule(shellCall('git status && rm x'), [rule('ask', 'rm *')])).toBe(true);
  });

  it('returns false without an ask rule', () => {
    expect(hasShellAskRule(shellCall('git status && rm x'), [rule('allow', 'git *')])).toBe(
      false,
    );
  });
});
