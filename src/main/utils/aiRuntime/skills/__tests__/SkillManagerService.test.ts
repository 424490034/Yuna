/**
 * @jest-environment node
 */
// info SkillManagerService 核心路径测试
// info 覆盖: getSkillManagerList(正常合并/ClawHub降级) / 继承开关 / 偏好

jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

jest.mock('../../../openclaw/utils/paths', () => ({
  getOpenClawResolvedDir: jest.fn().mockReturnValue('/tmp/openclaw'),
}));

jest.mock('../../../nodeServer/store/ai/skillManager', () => ({
  SkillManagerStore: {
    getAllPreferences: jest.fn(),
    getInherit: jest.fn(),
    setInherit: jest.fn(),
    setPreference: jest.fn(),
    getPreference: jest.fn(),
  },
}));

jest.mock('../../prompt/installedSkills', () => ({
  loadInstalledSkills: jest.fn(),
  loadEnabledInstalledSkills: jest.fn(async () => []),
}));

// info ClawHubService mock：listInstalled 跨实例共享，服务内部构造的实例与测试用例可共同操控
jest.mock('../../../openclaw/gateway/clawhub', () => {
  const listInstalled = jest.fn();
  return {
    ClawHubService: jest.fn().mockImplementation(() => ({
      listInstalled,
    })),
  };
});

// 模拟 SkillService：setSkillInheritOpenclaw 会调用 syncBundledSkills，
// 真实实现会写入 AI_RUNTIME 技能目录（C:\ProgramData\...），jest 环境不应触发
jest.mock('../SkillService', () => ({
  SkillService: {
    syncBundledSkills: jest.fn(),
  },
}));

import {
  getSkillManagerList,
  invalidateSkillManagerListCache,
  getSkillInheritOpenclaw,
  setSkillInheritOpenclaw,
  setSkillLocalEnabled,
  getSkillLocalEnabled,
} from '../SkillManagerService';
import { SkillManagerStore } from '../../../nodeServer/store/ai/skillManager';
import { loadInstalledSkills } from '../../prompt/installedSkills';
import { ClawHubService } from '../../../openclaw/gateway/clawhub';
import type { ClawHubInstalledSkillResult } from '../../../openclaw/gateway/clawhub';
import type { OpenClawSkill } from '../../core/types';

// info 辅助：创建 mock skill
function mockSkill(overrides: Partial<OpenClawSkill> & { slug: string }): OpenClawSkill {
  return {
    name: overrides.slug,
    description: 'Test skill',
    systemPromptFragment: 'You are a test skill.',
    enabled: true,
    source: 'installed' as const,
    checksum: 'abc123',
    ...overrides,
  };
}

describe('SkillManagerService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // info 列表缓存跨用例会遮蔽 mock 变更：每个用例前失效，保证底层收集重新执行
    invalidateSkillManagerListCache();
  });

  describe('getSkillManagerList', () => {
    it('正常合并: ClawHub + 文件系统 + 偏好叠加', async () => {
      const rawSkills: OpenClawSkill[] = [
        mockSkill({ slug: 'skill-a', source: 'installed' }),
        mockSkill({ slug: 'skill-b', source: 'managed' }),
        mockSkill({ slug: 'skill-c', source: 'bundled' }),
      ];
      (loadInstalledSkills as jest.Mock).mockResolvedValue(rawSkills);

      const mockClawHub = new ClawHubService() as jest.Mocked<ClawHubService>;
      mockClawHub.listInstalled.mockResolvedValue([
        { slug: 'skill-a', version: '1.0.0' },
        { slug: 'skill-b', version: '1.0.0' },
        { slug: 'skill-c', version: '1.0.0' },
      ] as ClawHubInstalledSkillResult[]);

      (SkillManagerStore.getAllPreferences as jest.Mock).mockResolvedValue([
        { slug: 'skill-a', enabled: false },
      ]);
      (SkillManagerStore.getInherit as jest.Mock).mockResolvedValue(true);

      const result = await getSkillManagerList();

      expect(result.inheritOpenclaw).toBe(true);
      // info skill-a 被偏好禁用; skill-b managed 分到 bundled; skill-c bundled 分到 bundled
      expect(result.customSkills).toHaveLength(1);
      expect(result.customSkills[0].slug).toBe('skill-a');
      expect(result.customSkills[0].enabled).toBe(false);
      expect(result.bundledSkills).toHaveLength(2);
      expect(result.bundledSkills.map((s) => s.slug).sort()).toEqual(['skill-b', 'skill-c']);
    });

    it('ClawHub 失败时降级到文件系统 slug', async () => {
      const rawSkills: OpenClawSkill[] = [
        mockSkill({ slug: 'skill-a', source: 'installed' }),
        mockSkill({ slug: 'skill-b', source: 'installed' }),
      ];
      (loadInstalledSkills as jest.Mock).mockResolvedValue(rawSkills);

      const mockClawHub = new ClawHubService() as jest.Mocked<ClawHubService>;
      mockClawHub.listInstalled.mockRejectedValue(new Error('ClawHub unavailable'));

      (SkillManagerStore.getAllPreferences as jest.Mock).mockResolvedValue([]);
      (SkillManagerStore.getInherit as jest.Mock).mockResolvedValue(true);

      const result = await getSkillManagerList();

      expect(result.customSkills).toHaveLength(2);
      expect(result.customSkills.map((s) => s.slug).sort()).toEqual(['skill-a', 'skill-b']);
    });

    it('ClawHub 列表不含本地技能时，本地技能不丢（并集合并）', async () => {
      const rawSkills: OpenClawSkill[] = [
        mockSkill({ slug: 'skill-a', source: 'installed' }),
        mockSkill({ slug: 'skill-b', source: 'managed' }),
      ];
      (loadInstalledSkills as jest.Mock).mockResolvedValue(rawSkills);

      const mockClawHub = new ClawHubService() as jest.Mocked<ClawHubService>;
      // info ClawHub lock 仅含 skill-x；预装/自装技能不在 lock 中，不能因此被裁掉
      mockClawHub.listInstalled.mockResolvedValue([
        { slug: 'skill-x', version: '1.0.0' },
      ] as ClawHubInstalledSkillResult[]);

      (SkillManagerStore.getAllPreferences as jest.Mock).mockResolvedValue([]);
      (SkillManagerStore.getInherit as jest.Mock).mockResolvedValue(true);

      const result = await getSkillManagerList();

      const allSlugs = [
        ...result.bundledSkills.map((s) => s.slug),
        ...result.customSkills.map((s) => s.slug),
      ].sort();
      expect(allSlugs).toEqual(['skill-a', 'skill-b', 'skill-x']);
      // info 文件系统详情保留（skill-b managed 分到 bundled 分区）
      expect(result.bundledSkills.map((s) => s.slug)).toContain('skill-b');
      // info ClawHub-only slug 走降级形状（installed 来源）
      expect(result.customSkills.map((s) => s.slug)).toContain('skill-x');
    });

    it('inheritOpenclaw=false 时过滤 bundled 源', async () => {
      const rawSkills: OpenClawSkill[] = [
        mockSkill({ slug: 'skill-a', source: 'installed' }),
        mockSkill({ slug: 'skill-b', source: 'managed' }),
        mockSkill({ slug: 'skill-c', source: 'bundled' }),
      ];
      (loadInstalledSkills as jest.Mock).mockResolvedValue(rawSkills);

      const mockClawHub = new ClawHubService() as jest.Mocked<ClawHubService>;
      mockClawHub.listInstalled.mockResolvedValue([
        { slug: 'skill-a', version: '1.0.0' }, { slug: 'skill-b', version: '1.0.0' }, { slug: 'skill-c', version: '1.0.0' },
      ] as ClawHubInstalledSkillResult[]);

      (SkillManagerStore.getAllPreferences as jest.Mock).mockResolvedValue([]);
      (SkillManagerStore.getInherit as jest.Mock).mockResolvedValue(false);

      const result = await getSkillManagerList();

      // info bundled 源被过滤（skill-c），managed 保留（skill-b）
      const bundledSlugs = result.bundledSkills.map((s) => s.slug);
      expect(bundledSlugs).not.toContain('skill-c');
      expect(bundledSlugs).toContain('skill-b');
    });
  });

  describe('getSkillInheritOpenclaw', () => {
    it('返回 true', async () => {
      (SkillManagerStore.getInherit as jest.Mock).mockResolvedValue(true);
      expect(await getSkillInheritOpenclaw()).toBe(true);
    });

    it('返回 false', async () => {
      (SkillManagerStore.getInherit as jest.Mock).mockResolvedValue(false);
      expect(await getSkillInheritOpenclaw()).toBe(false);
    });
  });

  describe('setSkillInheritOpenclaw', () => {
    it('调用 store.setInherit(true)', async () => {
      await setSkillInheritOpenclaw(true);
      expect(SkillManagerStore.setInherit).toHaveBeenCalledWith(true);
    });
  });

  describe('setSkillLocalEnabled', () => {
    it('调用 store.setPreference', async () => {
      await setSkillLocalEnabled('my-skill', true);
      expect(SkillManagerStore.setPreference).toHaveBeenCalledWith('my-skill', true);
    });
  });

  describe('getSkillLocalEnabled', () => {
    it('偏好存在时返回 enabled 值', async () => {
      (SkillManagerStore.getPreference as jest.Mock).mockResolvedValue({ enabled: true });
      expect(await getSkillLocalEnabled('my-skill')).toBe(true);
    });

    it('偏好不存在时返回 undefined', async () => {
      (SkillManagerStore.getPreference as jest.Mock).mockResolvedValue(null);
      expect(await getSkillLocalEnabled('my-skill')).toBeUndefined();
    });
  });
});
