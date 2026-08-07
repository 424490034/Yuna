// info 技能建议项测试 — 验证分组标签、过滤与排序逻辑
import {
  buildSkillPanelItems,
  sortSkillItems,
  fetchLocalSkills,
  invalidateLocalSkillsCache,
} from '../skillItems';
import type { QuickPanelItem } from '../suggestionItem';
import type { LocalSkillRecord } from '../../adapter/useLocalSkills';

// info mock axios,避免真实网络请求
jest.mock('../../../../../../../../../setupAxios', () => ({
  axiosInstance: {
    post: jest.fn(),
  },
}));

import { axiosInstance } from '../../../../../../../../../setupAxios';

// info 构造测试用技能
function makeSkill(over: Partial<LocalSkillRecord>): LocalSkillRecord {
  return {
    id: over.id ?? 'skill-1',
    name: over.name ?? 'test-skill',
    description: over.description ?? '',
    enabled: over.enabled ?? true,
    source: over.source,
    ...over,
  };
}

// info 构造测试用 QuickPanelItem
function makeItem(over: Partial<QuickPanelItem>): QuickPanelItem {
  return {
    id: over.id ?? 'skill:skill-1',
    kind: 'skill',
    label: over.label ?? 'test-skill',
    promptText: 'Use the test-skill skill.',
    ...over,
  };
}

afterEach(() => {
  invalidateLocalSkillsCache();
  jest.clearAllMocks();
});

describe('buildSkillPanelItems 分组转换', () => {
  it('返回全部分组项当查询为空', () => {
    const skills = [
      makeSkill({ id: 'a', name: 'Alpha', source: 'openclaw-managed' }),
      makeSkill({ id: 'b', name: 'Beta', source: 'openclaw-bundled' }),
      makeSkill({ id: 'c', name: 'Gamma', source: 'openclaw-workspace' }),
    ];
    const items = buildSkillPanelItems(skills, '');
    expect(items.length).toBe(3);
    expect(items.every((item) => item.kind === 'skill')).toBe(true);
  });

  it('过滤被禁用的技能', () => {
    const skills = [
      makeSkill({ id: 'a', name: 'Alpha', enabled: true }),
      makeSkill({ id: 'b', name: 'Beta', enabled: false }),
    ];
    const items = buildSkillPanelItems(skills, '');
    expect(items.length).toBe(1);
    expect(items[0].label).toBe('Alpha');
  });

  it('按来源分组排序:项目 > 项目级 > 个人 > 已安装 > 内置', () => {
    const skills = [
      makeSkill({ id: 'b', name: 'Beta', source: 'openclaw-bundled' }),
      makeSkill({ id: 'm', name: 'Managed', source: 'openclaw-managed' }),
      makeSkill({ id: 'w', name: 'Workspace', source: 'openclaw-workspace' }),
      makeSkill({ id: 'p', name: 'Personal', source: 'agents-skills-personal' }),
    ];
    const items = buildSkillPanelItems(skills, '');
    expect(items.map((item) => item.label)).toEqual([
      'Workspace',
      'Personal',
      'Managed',
      'Beta',
    ]);
  });

  it('同组内按名称排序', () => {
    const skills = [
      makeSkill({ id: 'z', name: 'Zulu', source: 'openclaw-managed' }),
      makeSkill({ id: 'a', name: 'Alpha', source: 'openclaw-managed' }),
    ];
    const items = buildSkillPanelItems(skills, '');
    expect(items.map((item) => item.label)).toEqual(['Alpha', 'Zulu']);
  });

  it('根据名称过滤', () => {
    const skills = [
      makeSkill({ id: 'a', name: 'Alpha', source: 'openclaw-managed' }),
      makeSkill({ id: 'b', name: 'Beta', source: 'openclaw-managed' }),
    ];
    const items = buildSkillPanelItems(skills, 'alph');
    expect(items.length).toBe(1);
    expect(items[0].label).toBe('Alpha');
  });

  it('根据分组标签过滤(内置/已安装等)', () => {
    const skills = [
      makeSkill({ id: 'a', name: 'Alpha', source: 'openclaw-managed' }),
      makeSkill({ id: 'b', name: 'Beta', source: 'openclaw-bundled' }),
    ];
    // info 通过 searchAliases 中的分组标签过滤
    const items = buildSkillPanelItems(skills, '内置');
    expect(items.length).toBe(1);
    expect(items[0].label).toBe('Beta');
  });

  it('无匹配时返回空数组', () => {
    const skills = [makeSkill({ id: 'a', name: 'Alpha', source: 'openclaw-managed' })];
    const items = buildSkillPanelItems(skills, 'xyz-not-found-123');
    expect(items.length).toBe(0);
  });

  it('未知来源归入默认分组', () => {
    const skills = [makeSkill({ id: 'a', name: 'Alpha', source: 'custom-source' })];
    const items = buildSkillPanelItems(skills, '');
    expect(items.length).toBe(1);
    const payload = items[0].payload as { sourceLabel: string };
    expect(payload.sourceLabel).toBe('技能');
  });

  it('payload 携带完整技能数据供选中后构建 token', () => {
    const skills = [
      makeSkill({
        id: 'a',
        name: 'Alpha',
        description: 'desc-a',
        source: 'openclaw-managed',
      }),
    ];
    const items = buildSkillPanelItems(skills, '');
    const payload = items[0].payload as { skillName: string; skill: LocalSkillRecord };
    expect(payload.skillName).toBe('Alpha');
    expect(payload.skill.id).toBe('a');
  });
});

describe('sortSkillItems 排序', () => {
  it('按分组 order 升序排列', () => {
    const items = [
      makeItem({ id: 'x', label: 'X', payload: { order: 4 } }),
      makeItem({ id: 'y', label: 'Y', payload: { order: 0 } }),
    ];
    const sorted = sortSkillItems(items);
    expect(sorted.map((item) => item.label)).toEqual(['Y', 'X']);
  });

  it('order 缺失的项排在最后', () => {
    const items = [
      makeItem({ id: 'x', label: 'X', payload: {} }),
      makeItem({ id: 'y', label: 'Y', payload: { order: 0 } }),
    ];
    const sorted = sortSkillItems(items);
    expect(sorted.map((item) => item.label)).toEqual(['Y', 'X']);
  });
});

describe('fetchLocalSkills 数据获取', () => {
  it('调用后端 API 并返回技能列表', async () => {
    const mockSkills = [makeSkill({ id: 'a', name: 'Alpha', source: 'openclaw-managed' })];
    (axiosInstance.post as jest.Mock).mockResolvedValue({
      data: { success: true, skills: mockSkills },
    });

    const skills = await fetchLocalSkills();
    expect(axiosInstance.post).toHaveBeenCalledWith(
      expect.stringContaining('/openclaw/skills/list-local'),
    );
    expect(skills.length).toBe(1);
    expect(skills[0].name).toBe('Alpha');
  });

  it('缓存:第二次调用不重复请求', async () => {
    (axiosInstance.post as jest.Mock).mockResolvedValue({
      data: { success: true, skills: [makeSkill({ id: 'a', name: 'Alpha' })] },
    });

    await fetchLocalSkills();
    await fetchLocalSkills();
    expect(axiosInstance.post).toHaveBeenCalledTimes(1);
  });

  it('API 失败时返回空列表', async () => {
    (axiosInstance.post as jest.Mock).mockRejectedValue(new Error('network'));
    const skills = await fetchLocalSkills();
    expect(skills).toEqual([]);
  });

  it('传入 workspacePath 时按项目实时获取且不缓存', async () => {
    const projectSkills = [
      makeSkill({ id: 'p1', name: 'ProjectSkill', source: 'openclaw-workspace' }),
    ];
    (axiosInstance.post as jest.Mock).mockResolvedValue({
      data: { success: true, skills: projectSkills },
    });

    // info 项目级查询:带 workspacePath 请求体
    const skills = await fetchLocalSkills('/project/alpha');
    expect(axiosInstance.post).toHaveBeenCalledWith(
      expect.stringContaining('/openclaw/skills/list-local'),
      { workspacePath: '/project/alpha' },
    );
    expect(skills.length).toBe(1);
    expect(skills[0].name).toBe('ProjectSkill');

    // info 再次携带相同 workspacePath 应重新请求(不命中全量缓存)
    (axiosInstance.post as jest.Mock).mockClear();
    (axiosInstance.post as jest.Mock).mockResolvedValue({
      data: { success: true, skills: projectSkills },
    });
    await fetchLocalSkills('/project/alpha');
    expect(axiosInstance.post).toHaveBeenCalledTimes(1);
  });

  it('workspacePath 查询不影响全量缓存', async () => {
    // info 先缓存全量(无参调用)
    (axiosInstance.post as jest.Mock).mockResolvedValue({
      data: { success: true, skills: [makeSkill({ id: 'a', name: 'Alpha' })] },
    });
    const all = await fetchLocalSkills();
    expect(all.length).toBe(1);

    // info 项目级查询独立请求,不覆盖全量缓存
    (axiosInstance.post as jest.Mock).mockClear();
    (axiosInstance.post as jest.Mock).mockResolvedValue({
      data: { success: true, skills: [makeSkill({ id: 'p', name: 'Proj' })] },
    });
    const projectSkills = await fetchLocalSkills('/project/beta');
    expect(projectSkills.length).toBe(1);
    expect(projectSkills[0].name).toBe('Proj');

    // info 全量缓存仍可用
    const allAgain = await fetchLocalSkills();
    expect(allAgain.length).toBe(1);
    expect(allAgain[0].name).toBe('Alpha');
  });
});
