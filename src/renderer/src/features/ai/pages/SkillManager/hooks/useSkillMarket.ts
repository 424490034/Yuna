// info Skills 市场搜索/安装 Hook
// info 市场搜索与安装走 yuna 平台壳通道（skills:marketSearch / skills:clawhubSearch / skills:marketInstall）
// info 已安装列表仍走宿主旧源 /skill-manager/list（由 useInstalledSkills 维护）
import { useState, useCallback, useMemo, useRef } from 'react';
import { message } from 'antd';
import {
  useSkillManagerSearch,
  useSkillManagerInstall,
} from '../../../../../apis/aiRuntime/skillManager';
import { useSkillSearch, useSkillInstall } from '../../../../openclaw/apis/skill';
import { getMarketSkillKey, mergeSkills, normalizeClawhub } from '../utils/marketSkill';
import { resolveMarketShell, searchByYunaShell } from '../utils/marketChannel';
import type { ClawhubResult } from '../utils/marketSkill';
import type { MarketInstallResponse, SearchOutcome } from '../utils/marketChannel';
import type { MarketSkill } from '../../../../../apis/aiRuntime/skillManager';

// info Hook 入参
interface UseSkillMarketParams {
  // info 安装成功后刷新旧源已安装列表
  onInstalled?: () => void;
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
  // info 当前安装中的条目标识
  installingKey: string | null;
  // info 安装市场技能
  installSkill: (skill: MarketSkill) => Promise<void>;
}

// info Skills 市场数据 Hook
export function useSkillMarket(params: UseSkillMarketParams = {}): UseSkillMarketReturn {
  const { onInstalled } = params;
  // info 搜索关键词
  const [searchKeyword, setSearchKeyword] = useState('');
  // info 合并后的最终结果
  const [mergedSkills, setMergedSkills] = useState<MarketSkill[]>([]);
  // info 搜索加载状态
  const [loading, setLoading] = useState(false);
  // info 错误信息
  const [error, setError] = useState<string | null>(null);
  // info 当前安装中的条目标识
  const [installingKey, setInstallingKey] = useState<string | null>(null);
  // info 搜索延时 timer
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // info 请求竞态守卫
  const requestIdRef = useRef(0);
  // info 安装互斥守卫
  const installingRef = useRef<string | null>(null);

  // info 旧路由：后端三源聚合搜索
  const [, searchMultiSource] = useSkillManagerSearch();
  // info 旧路由：clawhub 单源搜索
  const [, searchClawhub] = useSkillSearch();
  // info 旧路由：后端市场安装
  const [, installMulti] = useSkillManagerInstall();
  // info 旧路由：clawhub 安装
  const [, installClawhub] = useSkillInstall();

  // info 旧路由双源搜索（yuna 通道缺失时兜底）
  const searchLegacy = useCallback(async (keyword: string): Promise<SearchOutcome> => {
    const [multiRes, clawhubRes] = await Promise.allSettled([
      searchMultiSource({ data: { query: keyword } }),
      searchClawhub({ data: { query: keyword } }),
    ]);
    const multiValue = multiRes.status === 'fulfilled'
      ? (multiRes.value as { data?: { results?: MarketSkill[] } } | undefined)
      : undefined;
    const clawhubValue = clawhubRes.status === 'fulfilled'
      ? (clawhubRes.value as { data?: { results?: ClawhubResult[] } } | undefined)
      : undefined;
    return {
      multiSkills: multiValue?.data?.results ?? [],
      clawhubSkills: normalizeClawhub(clawhubValue?.data?.results ?? []),
      allFailed: multiRes.status === 'rejected' && clawhubRes.status === 'rejected',
      unavailable: false,
    };
  }, [searchMultiSource, searchClawhub]);

  // info 旧路由安装（yuna 通道缺失时兜底）
  const installLegacy = useCallback(async (skill: MarketSkill): Promise<void> => {
    if (skill.source === 'clawhub') {
      const result = await installClawhub({ data: { slug: skill.installIdentifier } });
      const resp = (result?.data ?? {}) as { success?: boolean; error?: string };
      if (resp.success === false) {
        throw new Error(resp.error || '安装失败');
      }
      return;
    }
    const result = await installMulti({
      data: { source: skill.source, identifier: skill.installIdentifier },
    });
    const resp = (result?.data as { data?: { success?: boolean; error?: string } } | undefined)?.data ?? {};
    if (!resp.success) {
      throw new Error(resp.error || '安装失败');
    }
  }, [installMulti, installClawhub]);

  // info 执行安装（yuna 通道优先，缺失时回退旧路由）
  const installSkill = useCallback(async (skill: MarketSkill): Promise<void> => {
    if (installingRef.current) {
      return;
    }
    const key = getMarketSkillKey(skill);
    installingRef.current = key;
    setInstallingKey(key);
    setError(null);

    try {
      const shell = resolveMarketShell();
      let handled = false;
      if (shell) {
        const result = (await shell.invoke('skills:marketInstall', {
          source: skill.source,
          identifier: skill.installIdentifier,
        })) as MarketInstallResponse | null;
        // info 通道返回 null 表示未接线，落到旧路由
        if (result) {
          if (!result.ok) {
            throw new Error(result.error || '安装失败');
          }
          handled = true;
        }
      }
      if (!handled) {
        await installLegacy(skill);
      }
      message.success(`${skill.name} 安装成功`);
      // info 安装成功刷新旧源已安装列表
      onInstalled?.();
    } catch (err) {
      const errMessage = err instanceof Error ? err.message : String(err);
      setError(errMessage);
      message.error(`安装失败: ${errMessage}`);
    } finally {
      installingRef.current = null;
      setInstallingKey(null);
    }
  }, [installLegacy, onInstalled]);

  // info 执行搜索(防抖 300ms,双源并发)
  const doSearch = useCallback(() => {
    if (searchTimer.current) {
      clearTimeout(searchTimer.current);
    }
    // info 立即失效在途请求，避免旧关键词结果回写
    const requestId = ++requestIdRef.current;
    const keyword = searchKeyword.trim();
    if (!keyword) {
      setMergedSkills([]);
      setLoading(false);
      setError(null);
      return;
    }

    searchTimer.current = setTimeout(async () => {
      setLoading(true);
      setError(null);

      try {
        const shell = resolveMarketShell();
        let outcome = shell
          ? await searchByYunaShell(shell, keyword)
          : await searchLegacy(keyword);
        // info yuna 通道未接线时回退旧路由
        if (outcome.unavailable) {
          outcome = await searchLegacy(keyword);
        }

        // info 竞态守卫:过期请求丢弃
        if (requestId !== requestIdRef.current) return;

        if (outcome.allFailed) {
          setError('技能市场搜索失败');
          setMergedSkills([]);
          return;
        }
        setMergedSkills(mergeSkills(outcome.multiSkills, outcome.clawhubSkills));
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
  }, [searchKeyword, searchLegacy]);

  // info 搜索结果
  const skills = useMemo(() => mergedSkills, [mergedSkills]);

  return {
    skills,
    searchKeyword,
    setSearchKeyword,
    loading,
    error,
    doSearch,
    installingKey,
    installSkill,
  };
}
