/**
 * Skills 页面操作 hooks
 * 封装技能的加载、搜索、安装、卸载等操作逻辑
 */
import { useEffect, useCallback, useRef, useMemo, useState } from 'react';
import { useSkillsStore } from '../../../stores/skills';
import { useGatewayStore } from '../../../stores/gateway';
import { useMessage } from '../../../../../hooks/useMessage';
import { invokeIpc } from '../../../lib/api-client';
import {
  useSkillClawHubList,
  useSkillClawHubCapability,
  useSkillConfigGet,
  useSkillSearch,
  useSkillInstall,
  useSkillUninstall,
  useSkillOpenPath,
  useSkillOpenReadme,
  type ClawHubCapabilityResult,
} from '../../../apis/skill';
import { combineSkillsData } from '../../../utils/skill-transform';
import type { Skill, MarketplaceSkill } from '../../../types/skill';

/* 技能操作 hook 返回值类型 */
interface UseSkillActionsReturn {
  /* 技能列表 */
  skills: Skill[];
  /* 加载状态 */
  loading: boolean;
  /* 错误信息 */
  error: string | null;
  /* 搜索结果 */
  searchResults: MarketplaceSkill[];
  /* 搜索中状态 */
  searching: boolean;
  /* 搜索错误 */
  searchError: string | null;
  /* 安装中状态映射 */
  installing: Record<string, boolean>;
  /* 刷新技能列表 */
  refreshSkills: () => Promise<void>;
  /* 搜索技能 */
  doSearch: (query: string) => Promise<void>;
  /* 安装技能 */
  doInstall: (slug: string) => Promise<void>;
  /* 卸载技能 */
  doUninstall: (slug: string) => Promise<void>;
  /* 启用技能 */
  enableSkill: (skillId: string) => Promise<void>;
  /* 禁用技能 */
  disableSkill: (skillId: string) => Promise<void>;
  /* 打开技能目录 */
  openSkillFolder: (skill: Skill) => Promise<void>;
  /* 打开技能手册 */
  openSkillReadme: (skill: Skill) => Promise<void>;
  /* 技能目录路径 */
  skillsDirPath: string;
  /* ClawHub 市场能力（网络可达 / CLI 配置） */
  clawHubCapability: ClawHubCapabilityResult['capability'] | null;
  /* 刷新能力探测 */
  refreshClawHubCapability: () => Promise<void>;
}

/* 技能操作 hook */
export function useSkillActions(): UseSkillActionsReturn {
  const { success, error: errorMsg } = useMessage();

  /* 从 store 获取状态和方法 */
  const skills = useSkillsStore((s) => s.skills);
  const loading = useSkillsStore((s) => s.loading);
  const skillsError = useSkillsStore((s) => s.error);
  const searchResults = useSkillsStore((s) => s.searchResults);
  const searching = useSkillsStore((s) => s.searching);
  const searchError = useSkillsStore((s) => s.searchError);
  const installing = useSkillsStore((s) => s.installing);
  const setSkills = useSkillsStore((s) => s.setSkills);
  const setLoading = useSkillsStore((s) => s.setLoading);
  const setError = useSkillsStore((s) => s.setError);
  const setSearchResults = useSkillsStore((s) => s.setSearchResults);
  const setSearching = useSkillsStore((s) => s.setSearching);
  const setSearchError = useSkillsStore((s) => s.setSearchError);
  const setInstalling = useSkillsStore((s) => s.setInstalling);
  const enableSkillStore = useSkillsStore((s) => s.enableSkill);
  const disableSkillStore = useSkillsStore((s) => s.disableSkill);
  const fetchSkillsFromGateway = useSkillsStore(
    (s) => s.fetchSkillsFromGateway,
  );

  /* API hooks */
  const [, skillClawHubListFetch] = useSkillClawHubList();
  const [, skillClawHubCapabilityFetch] = useSkillClawHubCapability();
  const [, skillConfigGetFetch] = useSkillConfigGet();
  const [, skillSearchFetch] = useSkillSearch();
  const [, skillInstallFetch] = useSkillInstall();
  const [, skillUninstallFetch] = useSkillUninstall();
  const [, skillOpenPathFetch] = useSkillOpenPath();
  const [, skillOpenReadmeFetch] = useSkillOpenReadme();

  /* 使用 useRef 存储 fetch 函数引用，避免 useEffect 依赖问题 */
  const skillClawHubListFetchRef = useRef(skillClawHubListFetch);
  skillClawHubListFetchRef.current = skillClawHubListFetch;
  const skillClawHubCapabilityFetchRef = useRef(skillClawHubCapabilityFetch);
  skillClawHubCapabilityFetchRef.current = skillClawHubCapabilityFetch;
  const skillConfigGetFetchRef = useRef(skillConfigGetFetch);
  skillConfigGetFetchRef.current = skillConfigGetFetch;
  const fetchSkillsFromGatewayRef = useRef(fetchSkillsFromGateway);
  fetchSkillsFromGatewayRef.current = fetchSkillsFromGateway;
  const setSkillsRef = useRef(setSkills);
  setSkillsRef.current = setSkills;
  const setLoadingRef = useRef(setLoading);
  setLoadingRef.current = setLoading;
  const setErrorRef = useRef(setError);
  setErrorRef.current = setError;
  const skillsRef = useRef(skills);
  skillsRef.current = skills;

  /* 技能目录路径 */
  const [skillsDirPath, setSkillsDirPath] = useState('~/.openclaw/skills');

  /* 获取技能目录路径 */
  useEffect(() => {
    invokeIpc<string>('openclaw:getSkillsDir')
      .then((dir: string) => setSkillsDirPath(dir))
      .catch(console.error);
  }, []);

  /* 刷新技能列表 */
  const refreshSkills = useCallback(async () => {
    setLoadingRef.current(true);
    setErrorRef.current(null);
    try {
      /* 从 Gateway RPC 获取运行时技能状态 */
      const gatewayResult = await fetchSkillsFromGatewayRef.current();
      /* 从 ClawHub 获取技能列表 */
      const clawhubResponse = await skillClawHubListFetchRef.current();
      /* 获取技能配置 */
      const configResponse = await skillConfigGetFetchRef.current();
      /* 合并三源数据 */
      const combined = combineSkillsData({
        gatewaySkills: gatewayResult?.skills,
        clawhubResults: clawhubResponse?.data?.results,
        configResult: configResponse?.data ?? {},
        currentSkills: skillsRef.current,
      });
      setSkillsRef.current(combined);
    } catch (err) {
      setErrorRef.current(String(err));
    } finally {
      setLoadingRef.current(false);
    }
  }, []);

  /* ClawHub 市场能力状态 */
  const [clawHubCapability, setClawHubCapability] = useState<
    ClawHubCapabilityResult['capability'] | null
  >(null);

  /* 刷新 ClawHub 能力探测 */
  const refreshClawHubCapability = useCallback(async () => {
    try {
      const response = await skillClawHubCapabilityFetchRef.current();
      setClawHubCapability(response?.data?.capability ?? null);
    } catch {
      setClawHubCapability(null);
    }
  }, []);

  /* 搜索技能 */
  const doSearch = useCallback(
    async (query: string) => {
      setSearching(true);
      setSearchError(null);
      try {
        const response = await skillSearchFetch({ data: { query } });
        if (response.data?.success && response.data.results) {
          setSearchResults(response.data.results);
        } else {
          setSearchResults([]);
          if (response.data?.error) {
            setSearchError(response.data.error);
          }
        }
      } catch (err) {
        setSearchError(String(err));
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    },
    [skillSearchFetch, setSearchResults, setSearchError, setSearching],
  );

  /* 安装技能 */
  const doInstall = useCallback(
    async (slug: string) => {
      /* 能力门控：市场不可达时阻止安装 */
      if (clawHubCapability && clawHubCapability.canInstall === false) {
        errorMsg(
          clawHubCapability.reason === 'clawhub-cli-not-configured'
            ? 'ClawHub CLI 未配置，无法安装技能'
            : 'ClawHub 市场不可达，无法安装技能',
        );
        return;
      }
      setInstalling(slug, true);
      try {
        const response = await skillInstallFetch({ data: { slug } });
        if (!response.data?.success) {
          throw new Error(response.data?.error || '安装失败');
        }
        /* 安装后自动启用 */
        await enableSkillStore(slug);
        success('安装成功');
        /* 刷新技能列表 */
        await refreshSkills();
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : String(err);
        errorMsg('安装失败: ' + errorMessage);
      } finally {
        setInstalling(slug, false);
      }
    },
    [
      skillInstallFetch,
      enableSkillStore,
      success,
      errorMsg,
      refreshSkills,
      setInstalling,
      clawHubCapability,
    ],
  );

  /* 卸载技能 */
  const doUninstall = useCallback(
    async (slug: string) => {
      setInstalling(slug, true);
      try {
        const response = await skillUninstallFetch({ data: { slug } });
        if (!response.data?.success) {
          throw new Error(response.data?.error || '卸载失败');
        }
        success('卸载成功');
        /* 刷新技能列表 */
        await refreshSkills();
      } catch (err) {
        errorMsg('卸载失败: ' + String(err));
      } finally {
        setInstalling(slug, false);
      }
    },
    [skillUninstallFetch, success, errorMsg, refreshSkills, setInstalling],
  );

  /* 打开技能目录 */
  const openSkillFolder = useCallback(
    async (skill: Skill) => {
      try {
        await skillOpenPathFetch({
          data: {
            skillId: skill.id,
            slug: skill.slug,
            baseDir: skill.baseDir,
          },
        });
      } catch (err) {
        errorMsg('打开技能目录失败: ' + String(err));
      }
    },
    [skillOpenPathFetch, errorMsg],
  );

  /* 打开技能手册 */
  const openSkillReadme = useCallback(
    async (skill: Skill) => {
      try {
        await skillOpenReadmeFetch({
          data: {
            skillId: skill.id,
            slug: skill.slug,
            baseDir: skill.baseDir,
          },
        });
        success('已打开编辑器');
      } catch (err) {
        errorMsg('打开编辑器失败: ' + String(err));
      }
    },
    [skillOpenReadmeFetch, success, errorMsg],
  );

  /* 网关运行状态 */
  const gatewayStatus = useGatewayStore((state) => state.status);
  const isGatewayRunning = gatewayStatus.state === 'running';
  /* 网关是否已报告就绪（running 但未就绪时需重试拉取） */
  const gatewayReportedReady = gatewayStatus.gatewayReady !== false;
  /* 网关运行时标识（重启后重新加载） */
  const gatewayRuntimeKey = `${gatewayStatus.pid ?? 'none'}:${gatewayStatus.connectedAt ?? 'none'}:${gatewayStatus.port}`;

  /* 网关运行时自动加载技能；running 但未就绪时每 5s 重试直到就绪 */
  useEffect(() => {
    let cancelled = false;
    let retryTimer: ReturnType<typeof setInterval> | null = null;

    const attemptFetch = async () => {
      try {
        await refreshSkills();
      } catch {
        /* 重试中忽略单次失败 */
      }
      if (cancelled) return;
      if (retryTimer) {
        clearInterval(retryTimer);
        retryTimer = null;
      }
    };

    if (isGatewayRunning) {
      void attemptFetch();
      /* 网关就绪后探测 ClawHub 能力（用于安装/搜索门控） */
      void refreshClawHubCapability();
      if (!gatewayReportedReady) {
        retryTimer = setInterval(() => {
          void attemptFetch();
        }, 5_000);
      }
    }

    return () => {
      cancelled = true;
      if (retryTimer) {
        clearInterval(retryTimer);
        retryTimer = null;
      }
    };
  }, [isGatewayRunning, gatewayReportedReady, gatewayRuntimeKey, refreshSkills, refreshClawHubCapability]);

  return useMemo(
    () => ({
      skills,
      loading,
      error: skillsError,
      searchResults,
      searching,
      searchError,
      installing,
      refreshSkills,
      doSearch,
      doInstall,
      doUninstall,
      enableSkill: enableSkillStore,
      disableSkill: disableSkillStore,
      openSkillFolder,
      openSkillReadme,
      skillsDirPath,
      clawHubCapability,
      refreshClawHubCapability,
    }),
    [
      skills,
      loading,
      skillsError,
      searchResults,
      searching,
      searchError,
      installing,
      refreshSkills,
      doSearch,
      doInstall,
      doUninstall,
      enableSkillStore,
      disableSkillStore,
      openSkillFolder,
      openSkillReadme,
      skillsDirPath,
      clawHubCapability,
      refreshClawHubCapability,
    ],
  );
}
