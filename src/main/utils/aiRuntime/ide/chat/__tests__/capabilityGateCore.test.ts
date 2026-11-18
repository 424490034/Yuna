/**
 * capabilityGateCore.test — 能力工具门纯核心契约测试
 *
 * 覆盖：工具名单源判定 / ruleContent 内容级命中（真实入参）/ 默认闸门档位回落
 */
import {
  isCapabilityGateToolName,
  resolveCapabilityToolGateAction,
  resolveCapabilityToolGateDecision,
} from '../capabilityGateCore';
import type { AgentToolPermissionRule } from '../toolPermissionRuleEngine';

/** 构造安全设置快照（档位与规则可注入，其余字段取默认） */
function makeSafety(
  rules: AgentToolPermissionRule[],
  mode: 'always' | 'rules' | 'ask_every_time' = 'rules',
) {
  return {
    confirmWrites: false,
    mistakeLimitEnabled: false,
    mistakeThreshold: 0,
    shellPermissionMode: mode,
    skipSafeShellCommandsConfirm: false,
    shouldAvoidPermissionPrompts: false,
    toolPermissionRules: rules,
  };
}

describe('isCapabilityGateToolName', () => {
  it('computer / browser 为能力工具，其余工具名不走能力门', () => {
    expect(isCapabilityGateToolName('computer')).toBe(true);
    expect(isCapabilityGateToolName('browser')).toBe(true);
    expect(isCapabilityGateToolName('run_command')).toBe(false);
    expect(isCapabilityGateToolName('')).toBe(false);
  });
});

describe('resolveCapabilityToolGateDecision — ruleContent 内容级命中（真实入参）', () => {
  /** 按 URL 封禁的浏览器规则：只有调用入参携带该 URL 才应命中 */
  const denyUrlRule: AgentToolPermissionRule = {
    behavior: 'deny',
    toolName: 'browser',
    ruleContent: 'https://blocked.example',
  };

  it('入参 JSON 含 ruleContent 的 deny 规则 → reject', () => {
    const decision = resolveCapabilityToolGateDecision({
      safety: makeSafety([denyUrlRule]),
      toolName: 'browser',
      call: {
        name: 'browser',
        arguments: { action: 'open', url: 'https://blocked.example/page' },
      },
    });
    expect(decision.action).toBe('reject');
  });

  it('入参不含 ruleContent → 规则不命中，回落默认闸门（规则档 ask）', () => {
    const decision = resolveCapabilityToolGateDecision({
      safety: makeSafety([denyUrlRule]),
      toolName: 'browser',
      call: { name: 'browser', arguments: { action: 'open', url: 'https://ok.example' } },
    });
    expect(decision.action).toBe('ask');
  });

  it('入参 JSON 含 ruleContent 的 allow 规则 → pass（空入参形态下该规则永不命中）', () => {
    const decision = resolveCapabilityToolGateDecision({
      safety: makeSafety([
        { behavior: 'allow', toolName: 'computer', ruleContent: 'screenshot' },
      ]),
      toolName: 'computer',
      call: { name: 'computer', arguments: { action: 'screenshot' } },
    });
    expect(decision.action).toBe('pass');
  });
});

describe('resolveCapabilityToolGateAction', () => {
  it('always 档放行、其余档逐次询问、非能力工具恒放行', () => {
    expect(resolveCapabilityToolGateAction(makeSafety([], 'always'), 'browser')).toBe('pass');
    expect(resolveCapabilityToolGateAction(makeSafety([], 'ask_every_time'), 'computer')).toBe(
      'ask',
    );
    // info 电脑控制默认 always-ask，不随 shell 的 always 放行策略静默执行
    expect(resolveCapabilityToolGateAction(makeSafety([], 'always'), 'computer')).toBe('ask');
    expect(resolveCapabilityToolGateAction(makeSafety([], 'always'), 'run_command')).toBe('pass');
  });
});
