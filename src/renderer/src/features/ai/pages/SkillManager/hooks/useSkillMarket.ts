// info Skills 市场搜索 Hook
// info 三源并发:claude-plugins.dev + skills.sh(后端聚合)+ clawhub(ClawHub CLI),结果合并去重
import { useState, useCallback, useMemo, useRef } from 'react';
import { useSkillManagerSearch } from '../../../../../apis/aiRuntime/skillManager';
import { useSkillSearch } from '../../../../openclaw/apis/skill';
import type { MarketSkill } from '../../../../../apis/aiRuntime/skillManager';

// info clawhub 原始结果项
interface ClawhubResult {
  slug?: string;
  name?: string;
  displayName?: string;
  description?: string;
  summary?: string;
  version?: string;
  author?: string;
}

// info 市场数据 Hook 返回值
interface UseSkillMarketReturn {
  // info 搜索结果(已归一为 MarketSkill)
  skills: MarketSkill[];
  // info 搜索关键词
  searchKeyword: string;
  // info 设置搜索关键词
  setSearchKeyword: (keyword: string) => void;
  // info 加载/搜索中状态
  loading: boolean;
  // info 错误信息
  error: string | null;
  // info 执行搜索
  doSearch: () => void;
}

// info Skills 市场数据 Hook
export function useSkillMarket(): UseSkillMarketReturn {
  // info 搜索关键词
  const [searchKeyword, setSearchKeyword] = useState('');
  // info 合并后的最终结果
  const [mergedSkills, setMergedSkills] = useState<MarketSkill[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // info 搜索延时 timer
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // info 请求竞态守卫
  const requestIdRef = useRef(0);

  // info 后端三源聚合搜索(claude-plugins + skills.sh)
  const [, searchMultiSource] = useSkillManagerSearch();
  // info clawhub 单源搜索(ClawHub CLI)
  const [, searchClawhub] = useSkillSearch();

  // info 归一 clawhub 结果
  const normalizeClawhub = useCallback((items: ClawhubResult[]): MarketSkill[] => {
    return items.map((item) => ({
      slug: item.slug || item.name || '',
      name: item.displayName || item.name || item.slug || '',
      description: item.summary || item.description || '',
      version: item.version || '',
      author: item.author,
      source: 'clawhub' as const,
      installIdentifier: item.slug || item.name || '',
    }));
  }, []);

  // info 执行搜索(防抖 300ms,三源并发)
  const doSearch = useCallback(() => {
    if (searchTimer.current) {
      clearTimeout(searchTimer.current);
    }
    const keyword = searchKeyword.trim();
    if (!keyword) {
      setMergedSkills([]);
      return;
    }

    searchTimer.current = setTimeout(async () => {
      const requestId = ++requestIdRef.current;
      setLoading(true);
      setError(null);

      try {
        // info 三源并发:后端聚合(claude-plugins+skills.sh) + clawhub CLI
        const [multiRes, clawhubRes] = await Promise.allSettled([
          searchMultiSource({ data: { query: keyword } }),
          searchClawhub({ data: { query: keyword } }),
        ]);

        // info 竞态守卫:过期请求丢弃
        if (requestId !== requestIdRef.current) return;

        const multiSkills: MarketSkill[] = multiRes.status === 'fulfilled'
          ? ((multiRes.value.data as { results?: MarketSkill[] })?.results ?? [])
          : [];
        const clawhubRaw = clawhubRes.status === 'fulfilled'
          ? ((clawhubRes.value.data as { results?: ClawhubResult[] })?.results ?? [])
          : [];
        const clawhubSkills = normalizeClawhub(clawhubRaw);

        // info 合并 + 按 name 去重
        const seen = new Set<string>();
        const merged: MarketSkill[] = [];
        for (const skill of [...multiSkills, ...clawhubSkills]) {
          const key = skill.name.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          merged.push(skill);
        }

        setMergedSkills(merged);
      } catch (err) {
        if (requestId !== requestIdRef.current) return;
        setError(err instanceof Error ? err.message : '搜索失败');
        setMergedSkills([]);
      } finally {
        if (requestId === requestIdRef.current) {
          setLoading(false);
        }
      }
    }, 300);
  }, [searchKeyword, searchMultiSource, searchClawhub, normalizeClawhub]);

  // info 搜索结果
  const skills = useMemo(() => mergedSkills, [mergedSkills]);

  return {
    skills,
    searchKeyword,
    setSearchKeyword,
    loading,
    error,
    doSearch,
  };
}
