// info 技能建议源 — 将本地 5 级来源 skills 转换为 QuickPanel 项
// info 按来源分组展示:项目工作区/项目级/个人/已安装/内置

import { NodeIPCServerUrl } from '../../../../../../../consts/request';
import { axiosInstance } from '../../../../../../../../setupAxios';
import type { QuickPanelItem } from './suggestionItem';
import type { LocalSkillRecord } from '../adapter/useLocalSkills';

// info 来源 → 分组标签映射
// info 优先级顺序:项目工作区 > 项目级 > 个人 > 已安装 > 内置
const SKILL_SOURCE_LABELS: Array<{
  source: string;
  label: string;
  order: number;
}> = [
  { source: 'openclaw-workspace', label: '项目', order: 0 },
  { source: 'agents-skills-project', label: '项目级', order: 1 },
  { source: 'agents-skills-personal', label: '个人', order: 2 },
  { source: 'openclaw-managed', label: '已安装', order: 3 },
  { source: 'openclaw-bundled', label: '内置', order: 4 },
];

// info 未知来源的默认分组
const UNKNOWN_SOURCE_LABEL = '技能';

// info 技能列表缓存(避免每次输入重复请求)
let cachedSkills: LocalSkillRecord[] | null = null;
let loadingPromise: Promise<LocalSkillRecord[]> | null = null;

// info API 响应类型
interface LocalSkillsResponse {
  success?: boolean;
  skills?: LocalSkillRecord[];
  error?: string;
}

// info 调用后端获取 5 级来源技能列表(带缓存)
// info workspacePath 可选:指定项目时优先返回该项目级 skills;省略时返回全量
export async function fetchLocalSkills(workspacePath?: string): Promise<LocalSkillRecord[]> {
  if (!workspacePath && cachedSkills) return cachedSkills;
  if (!workspacePath && loadingPromise) return loadingPromise;
  if (workspacePath) {
    // info 项目级查询不缓存(每次按选中项目实时获取)
    try {
      const response = await axiosInstance.post<LocalSkillsResponse>(
        NodeIPCServerUrl.OpenClawSkillsListLocal,
        { workspacePath },
      );
      return response.data?.skills ?? [];
    } catch {
      return [];
    }
  }
  loadingPromise = axiosInstance
    .post<LocalSkillsResponse>(NodeIPCServerUrl.OpenClawSkillsListLocal)
    .then((response) => {
      const list = response.data?.skills ?? [];
      cachedSkills = list;
      loadingPromise = null;
      return list;
    })
    .catch(() => {
      loadingPromise = null;
      cachedSkills = [];
      return [];
    });
  return loadingPromise;
}

// info 清除技能缓存(技能列表变更时调用)
export function invalidateLocalSkillsCache(): void {
  cachedSkills = null;
  loadingPromise = null;
}

// info 解析来源分组标签与顺序
function resolveSourceMeta(source?: string): { label: string; order: number } {
  const meta = SKILL_SOURCE_LABELS.find((entry) => entry.source === source);
  if (meta) return { label: meta.label, order: meta.order };
  return { label: UNKNOWN_SOURCE_LABEL, order: SKILL_SOURCE_LABELS.length };
}

// info 技能 → QuickPanelItem 转换
function skillToPanelItem(skill: LocalSkillRecord): QuickPanelItem {
  const { label, order } = resolveSourceMeta(skill.source);
  return {
    id: `skill:${skill.id || skill.name}`,
    kind: 'skill',
    label: skill.name,
    description: skill.description || undefined,
    promptText: `Use the ${skill.name} skill.`,
    // info 分组标签与顺序存于 payload,供过滤与排序使用
    payload: {
      skillName: skill.name,
      description: skill.description,
      source: skill.source,
      sourceLabel: label,
      order,
      // info 完整技能数据(供选中后构建 token)
      skill,
    },
  };
}

// info 按分组排序(组内按名称)
export function sortSkillItems(
  items: QuickPanelItem[],
): QuickPanelItem[] {
  return [...items].sort((left, right) => {
    const leftOrder = (left.payload?.order as number | undefined) ?? Number.MAX_SAFE_INTEGER;
    const rightOrder = (right.payload?.order as number | undefined) ?? Number.MAX_SAFE_INTEGER;
    if (leftOrder !== rightOrder) return leftOrder - rightOrder;
    return left.label.localeCompare(right.label);
  });
}

// info 构建技能建议项列表(带缓存)
// info 无查询时返回全部分组;有查询时按名称/描述/分组标签过滤
export function buildSkillPanelItems(
  skills: readonly LocalSkillRecord[],
  query: string,
): QuickPanelItem[] {
  const items = skills
    .filter((skill) => skill.enabled !== false)
    .map(skillToPanelItem);

  const lowerQuery = query.toLowerCase().trim();
  if (!lowerQuery) return sortSkillItems(items);

  return sortSkillItems(
    items.filter((item) => {
      const sourceLabel = (item.payload?.sourceLabel as string | undefined) ?? '';
      return (
        item.label.toLowerCase().includes(lowerQuery) ||
        (item.description?.toLowerCase().includes(lowerQuery) ?? false) ||
        sourceLabel.toLowerCase().includes(lowerQuery)
      );
    }),
  );
}

// info 拉取本地技能并转换为分组面板项(供 suggestion "/" 源调用)
// info workspacePath 可选:传入时优先返回该项目级 skills,否则返回全量
export async function fetchLocalSkillPanelItems(
  query: string,
  workspacePath?: string,
): Promise<QuickPanelItem[]> {
  const skills = await fetchLocalSkills(workspacePath);
  return buildSkillPanelItems(skills, query);
}
