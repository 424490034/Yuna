// info Skills 市场数据归一工具
import type { MarketSkill } from '../../../../../apis/aiRuntime/skillManager';

// info clawhub 原始结果项
export interface ClawhubResult {
  slug?: string;
  name?: string;
  displayName?: string;
  description?: string;
  summary?: string;
  version?: string;
  author?: string;
}

// info 生成安装条目唯一键
export const getMarketSkillKey = (skill: MarketSkill): string =>
  `${skill.source}:${skill.installIdentifier}`;

// info 读取通道结果中的 results 数组
export const readResults = <T>(value: unknown): T[] => {
  if (!value || typeof value !== 'object') {
    return [];
  }
  const results = (value as { results?: unknown }).results;
  return Array.isArray(results) ? (results as T[]) : [];
};

// info 归一 clawhub 结果
export const normalizeClawhub = (items: ClawhubResult[]): MarketSkill[] => {
  return items.map((item) => ({
    slug: item.slug || item.name || '',
    name: item.displayName || item.name || item.slug || '',
    description: item.summary || item.description || '',
    version: item.version || '',
    author: item.author,
    source: 'clawhub' as const,
    installIdentifier: item.slug || item.name || '',
  }));
};

// info 合并结果并按 name 去重
export const mergeSkills = (
  multiSkills: MarketSkill[],
  clawhubSkills: MarketSkill[],
): MarketSkill[] => {
  const seen = new Set<string>();
  const merged: MarketSkill[] = [];
  for (const skill of [...multiSkills, ...clawhubSkills]) {
    const key = skill.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(skill);
  }
  return merged;
};
