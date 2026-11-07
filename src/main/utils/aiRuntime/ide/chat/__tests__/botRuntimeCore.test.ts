/**
 * botRuntimeCore.test — Bot 运行时档案解析测试
 * 覆盖：bot_meta 解析 / 人设优先级 / 用户白名单 / 技能与工作目录片段 / 权限档位映射 / 损坏元数据降级
 */
import {
  buildBotSkillsPromptFragment,
  buildBotWorkspacePromptFragment,
  createEmptyBotRuntimeProfile,
  isOrchestrationUserAllowed,
  isUserAllowedByBotProfile,
  mapAgentPermissionToChannelPolicy,
  resolveBotRuntimeProfile,
} from '../botRuntimeCore';

/** 构造带 bot_meta 的渠道配置 */
function withMeta(meta: unknown): Record<string, unknown> {
  return { channelType: 'telegram', custom: { bot_meta: JSON.stringify(meta) } };
}

describe('resolveBotRuntimeProfile', () => {
  it('解析人设/技能/白名单/工作目录/模型/Agent', () => {
    const profile = resolveBotRuntimeProfile(
      withMeta({
        systemPrompt: '你是值班机器人',
        allowed_user_ids: ['u-1', 'u-2'],
        defaultWorkspaceRoot: 'D:/work',
        workspaceRoots: ['D:/work', 'D:/api'],
        model: 'model-a',
        agentId: 'custom:reviewer',
        skills: [
          { slug: 'deploy', name: '部署', description: '发布服务', content: '执行 deploy 流程', enabled: true },
        ],
      }),
    );
    expect(profile.systemPrompt).toBe('你是值班机器人');
    expect(profile.allowedUserIds).toEqual(['u-1', 'u-2']);
    expect(profile.defaultWorkspaceRoot).toBe('D:/work');
    expect(profile.workspaceRoots).toEqual(['D:/work', 'D:/api']);
    expect(profile.model).toBe('model-a');
    expect(profile.agentId).toBe('custom:reviewer');
    expect(profile.skills).toHaveLength(1);
    expect(profile.skillSlugs).toEqual(['deploy']);
  });

  it('过滤停用技能与空内容技能', () => {
    const profile = resolveBotRuntimeProfile(
      withMeta({
        skills: [
          { slug: 'a', content: 'A', enabled: true },
          { slug: 'b', content: 'B', enabled: false },
          { slug: 'c', content: '   ' },
          { slug: 'd' },
        ],
      }),
    );
    expect(profile.skills.map((s) => s.slug)).toEqual(['a']);
  });

  it('无 bot_meta 时返回安全缺省档案且不产出策略', () => {
    const profile = resolveBotRuntimeProfile({ channelType: 'telegram' });
    expect(profile).toEqual(createEmptyBotRuntimeProfile());
    expect(profile.policy).toBeNull();
  });

  it('bot_meta 损坏时不抛错，按无自定义配置降级', () => {
    const profile = resolveBotRuntimeProfile({
      channelType: 'telegram',
      custom: { bot_meta: '{not-json' },
    });
    expect(profile.systemPrompt).toBe('');
    expect(profile.skills).toEqual([]);
  });

  it('绑定 Agent 档位映射为渠道策略', () => {
    const profile = resolveBotRuntimeProfile(withMeta({ agentId: 'a' }), 'bypassPermissions');
    expect(profile.policy).toBe('permissive');
  });

  it('未传 Agent 档位时策略为 null（调用方回落缺省 readonly_auto）', () => {
    const profile = resolveBotRuntimeProfile(withMeta({ agentId: 'a' }));
    expect(profile.policy).toBeNull();
  });
});

describe('isUserAllowedByBotProfile', () => {
  it('空白名单放行任意用户', () => {
    const profile = createEmptyBotRuntimeProfile();
    expect(isUserAllowedByBotProfile(profile, undefined)).toBe(true);
    expect(isUserAllowedByBotProfile(profile, 'whoever')).toBe(true);
  });

  it('非空白名单按外部用户 id 精确匹配', () => {
    const profile = resolveBotRuntimeProfile(withMeta({ allowed_user_ids: ['u-1'] }));
    expect(isUserAllowedByBotProfile(profile, 'u-1')).toBe(true);
    expect(isUserAllowedByBotProfile(profile, 'u-2')).toBe(false);
    expect(isUserAllowedByBotProfile(profile, undefined)).toBe(false);
  });
});

describe('buildBotSkillsPromptFragment', () => {
  it('无启用技能返回空串', () => {
    expect(buildBotSkillsPromptFragment([])).toBe('');
  });

  it('含名称/说明/正文', () => {
    const fragment = buildBotSkillsPromptFragment([
      { slug: 'deploy', name: '部署', description: '发布服务', content: '第一步：构建' },
    ]);
    expect(fragment).toContain('## 部署 — 发布服务');
    expect(fragment).toContain('第一步：构建');
  });

  it('缺名称时回退 slug', () => {
    const fragment = buildBotSkillsPromptFragment([{ slug: 'deploy', content: 'X' }]);
    expect(fragment).toContain('## deploy');
  });
});

describe('buildBotWorkspacePromptFragment', () => {
  it('无目录配置返回空串', () => {
    expect(buildBotWorkspacePromptFragment(createEmptyBotRuntimeProfile())).toBe('');
  });

  it('仅默认工作目录时输出单条', () => {
    const profile = resolveBotRuntimeProfile(withMeta({ defaultWorkspaceRoot: 'D:/work' }));
    const fragment = buildBotWorkspacePromptFragment(profile);
    expect(fragment).toContain('D:/work');
    expect(fragment.split('\n').filter((l) => l.startsWith('- '))).toHaveLength(1);
  });

  it('目录清单优先于默认工作目录', () => {
    const profile = resolveBotRuntimeProfile(
      withMeta({ defaultWorkspaceRoot: 'D:/work', workspaceRoots: ['D:/a', 'D:/b'] }),
    );
    const fragment = buildBotWorkspacePromptFragment(profile);
    expect(fragment).toContain('D:/a');
    expect(fragment).toContain('D:/b');
    expect(fragment).not.toContain('D:/work');
  });
});

describe('渠道工作区编排配置', () => {
  it('解析编排开关、控制室、等待与 owner', () => {
    const profile = resolveBotRuntimeProfile(
      withMeta({
        orchestrationEnabled: true,
        supervisorWorkspaceRoot: 'D:/control',
        orchestrationWaitSeconds: 45,
        orchestrationTaskTimeoutMs: 120000,
        ownerIds: ['owner-1'],
      }),
    );
    expect(profile.orchestrationEnabled).toBe(true);
    expect(profile.supervisorWorkspaceRoot).toBe('D:/control');
    expect(profile.orchestrationWaitSeconds).toBe(45);
    expect(profile.orchestrationTaskTimeoutMs).toBe(120000);
    expect(profile.ownerIds).toEqual(['owner-1']);
  });

  it('缺省开启，等待与超时使用安全默认', () => {
    const profile = createEmptyBotRuntimeProfile();
    expect(profile.orchestrationEnabled).toBe(true);
    expect(profile.orchestrationWaitSeconds).toBe(30);
    expect(profile.orchestrationTaskTimeoutMs).toBe(30 * 60 * 1000);
  });

  it('owner 或用户白名单命中才允许编排', () => {
    const owner = resolveBotRuntimeProfile(withMeta({ ownerIds: ['u-1'] }));
    expect(isOrchestrationUserAllowed(owner, 'u-1')).toBe(true);
    expect(isOrchestrationUserAllowed(owner, 'u-2')).toBe(false);

    const allowed = resolveBotRuntimeProfile(
      withMeta({ allowed_user_ids: ['u-2'] }),
    );
    expect(isOrchestrationUserAllowed(allowed, 'u-2')).toBe(true);
    expect(isOrchestrationUserAllowed(allowed, 'u-3')).toBe(false);

    expect(isOrchestrationUserAllowed(createEmptyBotRuntimeProfile(), 'u-1')).toBe(
      false,
    );
  });

  it('关闭编排后 owner 也不放行', () => {
    const profile = resolveBotRuntimeProfile(
      withMeta({ orchestrationEnabled: false, ownerIds: ['u-1'] }),
    );
    expect(isOrchestrationUserAllowed(profile, 'u-1')).toBe(false);
  });
});

describe('mapAgentPermissionToChannelPolicy', () => {
  it('各档位映射', () => {
    expect(mapAgentPermissionToChannelPolicy('bypassPermissions')).toBe('permissive');
    expect(mapAgentPermissionToChannelPolicy('acceptEdits')).toBe('readonly_auto');
    expect(mapAgentPermissionToChannelPolicy('auto')).toBe('readonly_auto');
    expect(mapAgentPermissionToChannelPolicy('plan')).toBe('strict');
    expect(mapAgentPermissionToChannelPolicy('default')).toBe('strict');
  });

  it('非法/缺省值按最保守 strict 处理', () => {
    expect(mapAgentPermissionToChannelPolicy('unknown')).toBe('strict');
    expect(mapAgentPermissionToChannelPolicy(undefined)).toBe('strict');
  });
});
