/**
 * agentBehaviorCore 扩展单测：新档位归一 / 自定义字段校验 / 覆盖语义 / 向后兼容
 *
 * readAgentBehavior 依赖磁盘 settings，本套件经 normalizeAgentBehavior（纯解析入口）验证归一逻辑，
 * 两者共享同一 parseAgentBehavior 路径。
 */
import {
  normalizeAgentBehavior,
  resolveDelegationPromptKey,
  CUSTOM_PERSONA_MIN_CHARS,
  CUSTOM_PERSONA_MAX_CHARS,
  AGENT_NAME_MAX_CHARS,
  USER_NICKNAME_MAX_CHARS,
  PERSONALITY_NOTE_MAX_CHARS,
} from '../agentBehaviorCore';

describe('agentBehaviorCore 扩展归一', () => {
  it('新档位 sweet/professional/funny/cool 合法保留', () => {
    for (const personality of ['sweet', 'professional', 'funny', 'cool'] as const) {
      const result = normalizeAgentBehavior({ personality });
      expect(result.personality).toBe(personality);
    }
  });

  it('非法 personality 回落 default（向后兼容）', () => {
    expect(normalizeAgentBehavior({ personality: 'silly' }).personality).toBe('default');
    expect(normalizeAgentBehavior({ personality: 123 }).personality).toBe('default');
    expect(normalizeAgentBehavior(null).personality).toBe('default');
  });

  it('customPersona 达到下限（10 字符）合法', () => {
    const text = '一'.repeat(CUSTOM_PERSONA_MIN_CHARS);
    expect(normalizeAgentBehavior({ customPersona: text }).customPersona).toBe(text);
  });

  it('customPersona 不足 10 字符置空（不注入）', () => {
    const text = '一'.repeat(CUSTOM_PERSONA_MIN_CHARS - 1);
    expect(normalizeAgentBehavior({ customPersona: text }).customPersona).toBe('');
  });

  it('customPersona 超上限置空（防 system 膨胀）', () => {
    const text = '一'.repeat(CUSTOM_PERSONA_MAX_CHARS + 1);
    expect(normalizeAgentBehavior({ customPersona: text }).customPersona).toBe('');
  });

  it('customPersona 前后空白被 trim', () => {
    const text = `  ${'自定义人设内容测试用'}  `;
    expect(normalizeAgentBehavior({ customPersona: text }).customPersona).toBe('自定义人设内容测试用');
  });

  it('customIdentity 非空保留、超 200 字符置空', () => {
    expect(normalizeAgentBehavior({ customIdentity: '你是测试身份。' }).customIdentity).toBe('你是测试身份。');
    expect(normalizeAgentBehavior({ customIdentity: '一'.repeat(201) }).customIdentity).toBe('');
  });

  it('旧形状输入（仅 personality/delegationBias）向后兼容', () => {
    const result = normalizeAgentBehavior({ personality: 'friendly', delegationBias: 'eager' });
    expect(result.personality).toBe('friendly');
    expect(result.delegationBias).toBe('eager');
    expect(result.customIdentity).toBe('');
    expect(result.customPersona).toBe('');
  });

  it('agentName/userNickname 非空保留、超上限置空', () => {
    expect(normalizeAgentBehavior({ agentName: '小云' }).agentName).toBe('小云');
    expect(normalizeAgentBehavior({ userNickname: 'Sir' }).userNickname).toBe('Sir');
    expect(normalizeAgentBehavior({ agentName: '一'.repeat(AGENT_NAME_MAX_CHARS + 1) }).agentName).toBe('');
    expect(normalizeAgentBehavior({ userNickname: '一'.repeat(USER_NICKNAME_MAX_CHARS + 1) }).userNickname).toBe('');
  });

  it('agentName/userNickname 前后空白被 trim', () => {
    expect(normalizeAgentBehavior({ agentName: '  小云  ' }).agentName).toBe('小云');
    expect(normalizeAgentBehavior({ userNickname: '  Sir  ' }).userNickname).toBe('Sir');
  });

  it('personalityNote 非空保留、超上限置空（防 system 膨胀）', () => {
    expect(normalizeAgentBehavior({ personalityNote: '说话简洁，多用比喻。' }).personalityNote).toBe('说话简洁，多用比喻。');
    expect(normalizeAgentBehavior({ personalityNote: '一'.repeat(PERSONALITY_NOTE_MAX_CHARS + 1) }).personalityNote).toBe('');
  });

  it('personalityNote 前后空白被 trim、空串归一为不注入', () => {
    expect(normalizeAgentBehavior({ personalityNote: '  简洁风格  ' }).personalityNote).toBe('简洁风格');
    expect(normalizeAgentBehavior({ personalityNote: '   ' }).personalityNote).toBe('');
  });
});

describe('delegationBias 档位归一与提示词选择', () => {
  it('balanced 为合法档位并原样保留', () => {
    expect(normalizeAgentBehavior({ delegationBias: 'balanced' }).delegationBias).toBe('balanced');
  });

  it('旧配置值 eager/restrained 解析行为不变', () => {
    expect(normalizeAgentBehavior({ delegationBias: 'eager' }).delegationBias).toBe('eager');
    expect(normalizeAgentBehavior({ delegationBias: 'restrained' }).delegationBias).toBe('restrained');
  });

  it('未知档位仍回落默认 gated', () => {
    expect(normalizeAgentBehavior({ delegationBias: 'aggressive' }).delegationBias).toBe('gated');
    expect(normalizeAgentBehavior({ delegationBias: 1 }).delegationBias).toBe('gated');
    expect(normalizeAgentBehavior({}).delegationBias).toBe('gated');
    expect(normalizeAgentBehavior(null).delegationBias).toBe('gated');
  });

  it('提示词选择：gated 零注入，其余档位映射到对应 key', () => {
    expect(resolveDelegationPromptKey('gated')).toBeNull();
    expect(resolveDelegationPromptKey('balanced')).toBe('delegation.balanced');
    expect(resolveDelegationPromptKey('eager')).toBe('delegation.eager');
    expect(resolveDelegationPromptKey('restrained')).toBe('delegation.restrained');
  });
});
