/**
 * 技能 provider 契约测试：归一化、能力源映射、优先级与启停判定。
 */
import {
  buildSkillProviderOverrideSignature,
  isSkillProviderEnabled,
  isSkillProviderId,
  normalizeSkillProviderOverrides,
  resolveSkillProviderPriority,
  SKILL_PROVIDER_CAPABILITY_SOURCE,
  UNKNOWN_SKILL_PROVIDER_PRIORITY,
} from '../skillProviders';

describe('skillProviders', () => {
  it('归一化只保留已登记 provider 的布尔值', () => {
    expect(
      normalizeSkillProviderOverrides({
        claude: false,
        user: true,
        workspace: 'no',
        mystery: false,
      }),
    ).toEqual({ claude: false, user: true });
    expect(normalizeSkillProviderOverrides(null)).toEqual({});
    expect(normalizeSkillProviderOverrides([])).toEqual({});
  });

  it('provider 归属能力源遵循既有粗粒度分组', () => {
    expect(SKILL_PROVIDER_CAPABILITY_SOURCE.claude).toBe('legacy');
    expect(SKILL_PROVIDER_CAPABILITY_SOURCE.workspace).toBe('workspace');
    expect(SKILL_PROVIDER_CAPABILITY_SOURCE.plugin).toBe('plugin');
  });

  it('同名冲突优先级单调且未登记项走兜底档', () => {
    expect(resolveSkillProviderPriority('workspace')).toBeLessThan(
      resolveSkillProviderPriority('user'),
    );
    expect(resolveSkillProviderPriority('claude')).toBeLessThan(
      resolveSkillProviderPriority('cursor'),
    );
    expect(resolveSkillProviderPriority('opencode')).toBeLessThan(
      resolveSkillProviderPriority('plugin'),
    );
    expect(resolveSkillProviderPriority('plugin')).toBeLessThan(
      resolveSkillProviderPriority('builtin'),
    );
    expect(resolveSkillProviderPriority('mystery')).toBe(UNKNOWN_SKILL_PROVIDER_PRIORITY);
  });

  it('provider 关闭与能力源整源关闭都能禁用', () => {
    expect(isSkillProviderEnabled({ provider: 'claude' })).toBe(true);
    expect(
      isSkillProviderEnabled({ provider: 'claude', overrides: { claude: false } }),
    ).toBe(false);
    expect(
      isSkillProviderEnabled({
        provider: 'claude',
        capabilityOverrides: { legacy: false },
      }),
    ).toBe(false);
    expect(
      isSkillProviderEnabled({
        provider: 'claude',
        overrides: { claude: true },
        capabilityOverrides: { legacy: false },
      }),
    ).toBe(false);
  });

  it('未登记 provider 保持 fail-open 且可识别', () => {
    expect(isSkillProviderId('mystery')).toBe(false);
    expect(isSkillProviderId('claude')).toBe(true);
    expect(isSkillProviderEnabled({ provider: 'mystery', overrides: {} })).toBe(true);
  });

  it('启停签名随覆盖变化', () => {
    const enabled = buildSkillProviderOverrideSignature(undefined);
    const disabled = buildSkillProviderOverrideSignature({ claude: false });
    expect(enabled).not.toBe(disabled);
    expect(enabled).toBe(buildSkillProviderOverrideSignature({}));
  });

  it('覆盖多源发现实际使用的 provider 标识', () => {
    const discovered = ['codex', 'agents', 'github', 'claude-plugins', 'skillshare'];
    for (const provider of discovered) {
      expect(isSkillProviderId(provider)).toBe(true);
      expect(resolveSkillProviderPriority(provider)).toBeLessThan(UNKNOWN_SKILL_PROVIDER_PRIORITY);
    }
    expect(
      normalizeSkillProviderOverrides({ codex: false, agents: false, github: false }),
    ).toEqual({ codex: false, agents: false, github: false });
  });
});
