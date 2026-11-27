/**
 * 技能 provider 装配测试：来源过滤、同名冲突、未知来源与启停切换。
 */
import {
  assembleSkillsByProvider,
  summarizeSkillProviderAssembly,
  type ProviderScopedSkill,
} from '../skillProviderAssemblyCore';

/** 测试技能形状 */
type TestSkill = ProviderScopedSkill & {
  /** 内容标记（区分同名来源） */
  content: string;
};

/** 构造技能 */
function skill(slug: string, provider: string | undefined, content = provider ?? ''): TestSkill {
  return provider ? { slug, provider, content } : { slug, content };
}

/** 同名多来源候选 */
const CANDIDATES: TestSkill[] = [
  skill('shared', 'claude'),
  skill('shared', 'workspace'),
  skill('shared', 'user'),
  skill('claude-only', 'claude'),
  skill('plugin-only', 'plugin'),
];

describe('assembleSkillsByProvider', () => {
  it('同名冲突按 provider 优先级首胜并记录被遮挡项', () => {
    const result = assembleSkillsByProvider({ skills: CANDIDATES });
    expect(result.skills.map((item) => item.slug)).toEqual([
      'shared',
      'claude-only',
      'plugin-only',
    ]);
    expect(result.skills.find((item) => item.slug === 'shared')?.provider).toBe('workspace');
    expect(result.shadowed).toHaveLength(2);
    expect(result.shadowed.map((item) => item.skill.provider)).toEqual(['user', 'claude']);
    expect(result.disabled).toEqual([]);
  });

  it('停用来源被过滤且不得占用同名键', () => {
    const result = assembleSkillsByProvider({
      skills: CANDIDATES,
      providerOverrides: { workspace: false, claude: false },
    });
    expect(result.skills.find((item) => item.slug === 'shared')?.provider).toBe('user');
    expect(result.skills.some((item) => item.slug === 'claude-only')).toBe(false);
    expect(result.disabled.map((item) => item.slug).sort()).toEqual([
      'claude-only',
      'shared',
      'shared',
    ]);
  });

  it('高层来源停用后低层来源仍可注入（不被提前遮挡）', () => {
    const result = assembleSkillsByProvider({
      skills: [skill('shared', 'claude'), skill('shared', 'opencode')],
      providerOverrides: { claude: false },
    });
    expect(result.skills).toEqual([{ slug: 'shared', provider: 'opencode', content: 'opencode' }]);
    expect(result.shadowed).toEqual([]);
  });

  it('能力源整源关闭优先于 provider 显式启用', () => {
    const result = assembleSkillsByProvider({
      skills: [skill('shared', 'claude'), skill('shared', 'user')],
      providerOverrides: { claude: true },
      capabilityOverrides: { legacy: false },
    });
    expect(result.skills.find((item) => item.slug === 'shared')?.provider).toBe('user');
    expect(result.disabled.map((item) => item.provider)).toEqual(['claude']);
  });

  it('未登记来源按启用处理并单独登记', () => {
    const result = assembleSkillsByProvider({
      skills: [skill('shared', 'mystery'), skill('shared', 'workspace')],
    });
    expect(result.skills.find((item) => item.slug === 'shared')?.provider).toBe('workspace');
    expect(result.unknownProviders).toEqual(['mystery']);
    expect(result.disabled).toEqual([]);
  });

  it('受管技能 provider 已登记且入场优先级低于内置来源', () => {
    const result = assembleSkillsByProvider({
      skills: [skill('shared', 'managed'), skill('shared', 'builtin'), skill('only-managed', 'managed')],
    });
    // info 受管技能同名恒让位于内置来源，且不再被记为未知来源
    expect(result.skills.find((item) => item.slug === 'shared')?.provider).toBe('builtin');
    expect(result.skills.some((item) => item.slug === 'only-managed')).toBe(true);
    expect(result.unknownProviders).toEqual([]);
  });

  it('同 provider 同 slug 保持输入顺序首胜', () => {
    const result = assembleSkillsByProvider({
      skills: [skill('dup', 'user', 'first'), skill('dup', 'user', 'second')],
    });
    expect(result.skills).toEqual([{ slug: 'dup', provider: 'user', content: 'first' }]);
    expect(result.shadowed.map((item) => item.skill.content)).toEqual(['second']);
  });

  it('摘要汇报生效/停用/遮挡/未知数量', () => {
    const result = assembleSkillsByProvider({
      skills: [skill('shared', 'claude'), skill('shared', 'user'), skill('extra', 'mystery')],
      providerOverrides: { user: false },
    });
    expect(summarizeSkillProviderAssembly(result)).toEqual({
      active: 2,
      disabled: 1,
      shadowed: 0,
      unknownProviders: ['mystery'],
    });
  });
});

describe('assembleSkillsByProvider 扩展来源', () => {
  it('codex/agents/github/claude-plugins 视为已登记来源且按扩展优先级排序', () => {
    const result = assembleSkillsByProvider({
      skills: [
        skill('shared', 'github'),
        skill('shared', 'codex'),
        skill('shared', 'claude-plugins'),
        skill('shared', 'agents'),
      ],
    });
    expect(result.skills.find((item) => item.slug === 'shared')?.provider).toBe('codex');
    expect(result.unknownProviders).toEqual([]);
  });

  it('扩展来源停用后不占用同名键', () => {
    const result = assembleSkillsByProvider({
      skills: [skill('shared', 'codex'), skill('shared', 'workspace')],
      providerOverrides: { codex: false },
    });
    expect(result.skills.find((item) => item.slug === 'shared')?.provider).toBe('workspace');
    expect(result.disabled.map((item) => item.provider)).toEqual(['codex']);
  });

  it('自定义目录来源恒胜 provider 来源', () => {
    const result = assembleSkillsByProvider({
      skills: [skill('shared', 'workspace'), skill('shared', 'custom')],
    });
    expect(result.skills.find((item) => item.slug === 'shared')?.provider).toBe('custom');
  });
});
