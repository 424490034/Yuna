// info P0-2: messageRules 测试
// info 验证消息序列规则校验与自动修复
import type { ModelMessage } from 'ai';
import {
  noConsecutiveSameRole,
  alternatingRoles,
  firstMessageMustBeUser,
  lastMessageMustBeUser,
  DEFAULT_MESSAGE_RULES,
  validateMessages,
  fixMessages,
} from '../messageRules';

describe('messageRules - noConsecutiveSameRole', () => {
  // info 检测连续同角色
  it('should detect consecutive same-role messages', () => {
    const messages: ModelMessage[] = [
      { role: 'user', content: '你好' },
      { role: 'user', content: '再问一下' },
      { role: 'assistant', content: '回复' },
    ];
    const violations = noConsecutiveSameRole.validate(messages);
    expect(violations).toHaveLength(1);
    expect(violations[0].ruleName).toBe('noConsecutiveSameRole');
    expect(violations[0].index).toBe(1);
  });

  // info 交替正常时无违规
  it('should return no violations when roles alternate', () => {
    const messages: ModelMessage[] = [
      { role: 'user', content: '你好' },
      { role: 'assistant', content: '回复' },
    ];
    const violations = noConsecutiveSameRole.validate(messages);
    expect(violations).toHaveLength(0);
  });

  // info 合并连续同角色 user 消息（字符串拼接为数组）
  it('should merge consecutive user messages', () => {
    const messages: ModelMessage[] = [
      { role: 'user', content: '你好' },
      { role: 'user', content: '再问一下' },
    ];
    const fixed = noConsecutiveSameRole.fix(messages);
    expect(fixed).toHaveLength(1);
    expect(fixed[0].role).toBe('user');
    const content = fixed[0].content as unknown[];
    expect(content).toHaveLength(2);
    expect(content[0]).toEqual({ type: 'text', text: '你好' });
    expect(content[1]).toEqual({ type: 'text', text: '再问一下' });
  });

  // info 合并连续 assistant 消息
  it('should merge consecutive assistant messages', () => {
    const messages: ModelMessage[] = [
      { role: 'assistant', content: '第一句' },
      { role: 'assistant', content: '第二句' },
    ];
    const fixed = noConsecutiveSameRole.fix(messages);
    expect(fixed).toHaveLength(1);
    expect(fixed[0].role).toBe('assistant');
  });

  // info tool 消息不参与合并
  it('should not merge tool messages', () => {
    const messages: ModelMessage[] = [
      {
        role: 'assistant',
        content: [{ type: 'tool-call', toolCallId: 'tc1', toolName: 't', input: {} }],
      },
      {
        role: 'tool',
        content: [{ type: 'tool-result', toolCallId: 'tc1', toolName: 't', output: { type: 'json', value: { ok: true } } }],
      },
      {
        role: 'tool',
        content: [{ type: 'tool-result', toolCallId: 'tc2', toolName: 't', output: { type: 'json', value: { ok: false } } }],
      },
    ];
    const fixed = noConsecutiveSameRole.fix(messages);
    expect(fixed).toHaveLength(3);
  });

  // info system 消息参与合并（字符串拼接）
  it('should merge consecutive system messages with string concat', () => {
    const messages: ModelMessage[] = [
      { role: 'system', content: '系统提示1' },
      { role: 'system', content: '系统提示2' },
    ];
    const fixed = noConsecutiveSameRole.fix(messages);
    expect(fixed).toHaveLength(1);
    expect(fixed[0].role).toBe('system');
    expect(fixed[0].content).toBe('系统提示1\n\n系统提示2');
  });
});

describe('messageRules - alternatingRoles', () => {
  // info 检测 user/assistant 未交替
  it('should detect non-alternating user/assistant sequence', () => {
    const messages: ModelMessage[] = [
      { role: 'system', content: '系统' },
      { role: 'user', content: '你好' },
      { role: 'user', content: '再问' },
      { role: 'assistant', content: '回复' },
    ];
    const violations = alternatingRoles.validate(messages);
    expect(violations).toHaveLength(1);
    expect(violations[0].ruleName).toBe('alternatingRoles');
  });

  // info 跳过 system/tool 检查 user/assistant 交替
  it('should skip system and tool messages', () => {
    const messages: ModelMessage[] = [
      { role: 'system', content: '系统' },
      { role: 'user', content: '你好' },
      { role: 'assistant', content: '回复' },
      { role: 'user', content: '再问' },
    ];
    const violations = alternatingRoles.validate(messages);
    expect(violations).toHaveLength(0);
  });

  // info 修复后 user/assistant 交替
  it('should fix by merging consecutive same-role', () => {
    const messages: ModelMessage[] = [
      { role: 'user', content: '你好' },
      { role: 'user', content: '再问' },
      { role: 'assistant', content: '回复' },
    ];
    const fixed = alternatingRoles.fix(messages);
    expect(fixed).toHaveLength(2);
    expect(fixed[0].role).toBe('user');
    expect(fixed[1].role).toBe('assistant');
  });
});

describe('messageRules - firstMessageMustBeUser', () => {
  // info 第一条非 system 是 user：无违规
  it('should pass when first non-system message is user', () => {
    const messages: ModelMessage[] = [
      { role: 'system', content: '系统' },
      { role: 'user', content: '你好' },
      { role: 'assistant', content: '回复' },
    ];
    const violations = firstMessageMustBeUser.validate(messages);
    expect(violations).toHaveLength(0);
  });

  // info 第一条非 system 是 assistant：违规
  it('should detect when first non-system message is assistant', () => {
    const messages: ModelMessage[] = [
      { role: 'system', content: '系统' },
      { role: 'assistant', content: '回复' },
    ];
    const violations = firstMessageMustBeUser.validate(messages);
    expect(violations).toHaveLength(1);
    expect(violations[0].ruleName).toBe('firstMessageMustBeUser');
  });

  // info 修复：在 assistant 前插入占位 user
  it('should insert placeholder user before first non-system message', () => {
    const messages: ModelMessage[] = [
      { role: 'system', content: '系统' },
      { role: 'assistant', content: '回复' },
    ];
    const fixed = firstMessageMustBeUser.fix(messages);
    expect(fixed).toHaveLength(3);
    expect(fixed[0].role).toBe('system');
    expect(fixed[1].role).toBe('user');
    expect(fixed[2].role).toBe('assistant');
  });

  // info 全是 system 消息：无需修复
  it('should not modify when all messages are system', () => {
    const messages: ModelMessage[] = [
      { role: 'system', content: '系统1' },
      { role: 'system', content: '系统2' },
    ];
    const fixed = firstMessageMustBeUser.fix(messages);
    expect(fixed).toBe(messages);
  });
});

describe('messageRules - lastMessageMustBeUser', () => {
  // info 最后一条是 user：无违规
  it('should pass when last message is user', () => {
    const messages: ModelMessage[] = [
      { role: 'user', content: '你好' },
      { role: 'assistant', content: '回复' },
      { role: 'user', content: '再问' },
    ];
    const violations = lastMessageMustBeUser.validate(messages);
    expect(violations).toHaveLength(0);
  });

  // info 最后一条是 assistant：违规
  it('should detect when last message is assistant', () => {
    const messages: ModelMessage[] = [
      { role: 'user', content: '你好' },
      { role: 'assistant', content: '回复' },
    ];
    const violations = lastMessageMustBeUser.validate(messages);
    expect(violations).toHaveLength(1);
    expect(violations[0].ruleName).toBe('lastMessageMustBeUser');
  });

  // info 修复：追加占位 user
  it('should append placeholder user when last is not user', () => {
    const messages: ModelMessage[] = [
      { role: 'user', content: '你好' },
      { role: 'assistant', content: '回复' },
    ];
    const fixed = lastMessageMustBeUser.fix(messages);
    expect(fixed).toHaveLength(3);
    expect(fixed[2].role).toBe('user');
  });

  // info 空列表：追加占位 user
  it('should append placeholder user for empty list', () => {
    const fixed = lastMessageMustBeUser.fix([]);
    expect(fixed).toHaveLength(1);
    expect(fixed[0].role).toBe('user');
  });
});

describe('messageRules - validateMessages', () => {
  // info 默认规则集校验
  it('should validate with default rules', () => {
    const messages: ModelMessage[] = [
      { role: 'user', content: '你好' },
      { role: 'user', content: '再问' },
      { role: 'assistant', content: '回复' },
    ];
    const violations = validateMessages(messages);
    // info 默认规则集：noConsecutiveSameRole + lastMessageMustBeUser
    expect(violations.length).toBeGreaterThanOrEqual(1);
    const ruleNames = violations.map((v) => v.ruleName);
    expect(ruleNames).toContain('noConsecutiveSameRole');
  });

  // info 合规消息无违规
  it('should return no violations for compliant messages', () => {
    const messages: ModelMessage[] = [
      { role: 'user', content: '你好' },
      { role: 'assistant', content: '回复' },
      { role: 'user', content: '再问' },
    ];
    const violations = validateMessages(messages);
    expect(violations).toHaveLength(0);
  });

  // info 自定义规则集
  it('should validate with custom rules', () => {
    const messages: ModelMessage[] = [
      { role: 'assistant', content: '回复' },
    ];
    const violations = validateMessages(messages, [firstMessageMustBeUser]);
    expect(violations).toHaveLength(1);
    expect(violations[0].ruleName).toBe('firstMessageMustBeUser');
  });
});

describe('messageRules - fixMessages', () => {
  // info 默认规则集修复
  it('should fix with default rules', () => {
    const messages: ModelMessage[] = [
      { role: 'user', content: '你好' },
      { role: 'user', content: '再问' },
      { role: 'assistant', content: '回复' },
    ];
    const fixed = fixMessages(messages);
    // info 合并连续 user 后剩 2 条，最后一条是 assistant -> 追加占位 user -> 3 条
    expect(fixed).toHaveLength(3);
    expect(fixed[0].role).toBe('user');
    expect(fixed[1].role).toBe('assistant');
    expect(fixed[2].role).toBe('user');
  });

  // info 修复后无违规（幂等性）
  it('should produce no violations after fix', () => {
    const messages: ModelMessage[] = [
      { role: 'user', content: '你好' },
      { role: 'user', content: '再问' },
      { role: 'assistant', content: '回复' },
    ];
    const fixed = fixMessages(messages);
    const violations = validateMessages(fixed);
    expect(violations).toHaveLength(0);
  });

  // info 已合规消息修复后不变
  it('should not modify compliant messages', () => {
    const messages: ModelMessage[] = [
      { role: 'user', content: '你好' },
      { role: 'assistant', content: '回复' },
      { role: 'user', content: '再问' },
    ];
    const fixed = fixMessages(messages);
    expect(fixed).toHaveLength(3);
    expect(fixed[0]).toBe(messages[0]);
    expect(fixed[1]).toBe(messages[1]);
    expect(fixed[2]).toBe(messages[2]);
  });

  // info 自定义规则集修复
  it('should fix with custom rules', () => {
    const messages: ModelMessage[] = [
      { role: 'assistant', content: '回复' },
    ];
    const fixed = fixMessages(messages, [firstMessageMustBeUser]);
    expect(fixed).toHaveLength(2);
    expect(fixed[0].role).toBe('user');
    expect(fixed[1].role).toBe('assistant');
  });

  // info 空列表修复
  it('should handle empty list', () => {
    const fixed = fixMessages([]);
    // info 默认规则集：lastMessageMustBeUser 会追加占位 user
    expect(fixed).toHaveLength(1);
    expect(fixed[0].role).toBe('user');
  });

  // info 完整规则集修复（含 first/last 交替）
  it('should fix with all four rules', () => {
    const messages: ModelMessage[] = [
      { role: 'assistant', content: '回复1' },
      { role: 'assistant', content: '回复2' },
    ];
    const allRules = [noConsecutiveSameRole, alternatingRoles, firstMessageMustBeUser, lastMessageMustBeUser];
    const fixed = fixMessages(messages, allRules);
    // info 合并连续 assistant -> 1 条；firstMessageMustBeUser 插入 user -> 2 条；lastMessageMustBeUser 追加 user -> 3 条
    expect(fixed).toHaveLength(3);
    expect(fixed[0].role).toBe('user');
    expect(fixed[1].role).toBe('assistant');
    expect(fixed[2].role).toBe('user');
  });
});

describe('messageRules - DEFAULT_MESSAGE_RULES', () => {
  // info 默认规则集包含同角色合并、首条 user、末条 user 三条最低要求
  it('should contain firstMessageMustBeUser and lastMessageMustBeUser', () => {
    const names = DEFAULT_MESSAGE_RULES.map((r) => r.name);
    expect(names).toContain('noConsecutiveSameRole');
    expect(names).toContain('firstMessageMustBeUser');
    expect(names).toContain('lastMessageMustBeUser');
    expect(DEFAULT_MESSAGE_RULES).toHaveLength(3);
  });

  // info 默认规则必须修掉 assistant 首条（裁剪/压缩后常见），避免 provider 400
  it('默认规则修复 assistant 首条为 user 边界', () => {
    const fixed = fixMessages([
      { role: 'assistant', content: 'a1' } as ModelMessage,
      { role: 'user', content: 'u1' } as ModelMessage,
    ]);
    expect(fixed.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
  });
});
