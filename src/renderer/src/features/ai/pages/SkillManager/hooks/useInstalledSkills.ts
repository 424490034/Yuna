// info 已安装 Skills 数据 Hook
// info 列表仍宿主旧源：对接 nodeServe 的 /skill-manager/list
// info 从后端的 getSkillManagerList() 获取分区数据（bundled/custom 分区、卸载/开关/文件查看依赖该源）
import { useState, useCallback, useMemo } from 'react';
import {
  useSkillManagerList,
  useSkillManagerSetInherit,
  useSkillManagerSetSkillEnabled,
} from '../../../../../apis/aiRuntime/skillManager';
import type { SkillItem } from '../../../../../apis/aiRuntime/skillManager';
import type { InstalledFilter } from '../types';

// info 已安装 Skills Hook 返回值
interface UseInstalledSkillsReturn {
  // info 继承开关状态
  inheritOpenclaw: boolean;
  // info 切换继承开关
  toggleInherit: (enabled: boolean) => Promise<void>;
  // info OpenClaw 内置 Skills
  bundledSkills: SkillItem[];
  // info 自定义安装 Skills
  customSkills: SkillItem[];
  // info 全部已安装（用于统计）
  allSkills: SkillItem[];
  // info 筛选后的列表（仅自定义区支持筛选）
  filteredCustomSkills: SkillItem[];
  // info 当前筛选
  selectedFilter: InstalledFilter;
  // info 设置筛选
  setSelectedFilter: (filter: InstalledFilter) => void;
  // info 加载状态
  loading: boolean;
  // info 错误信息
  error: string | null;
  // info 刷新列表
  refresh: () => void;
  // info 启用 Skill（本地偏好）
  enableSkill: (slug: string) => Promise<void>;
  // info 禁用 Skill（本地偏好）
  disableSkill: (slug: string) => Promise<void>;
}

// info 已安装 Skills 数据 Hook
export function useInstalledSkills(): UseInstalledSkillsReturn {
  // info 从 nodeServe API 获取数据
  const [listResult, listFetch] = useSkillManagerList();
  // info 设置继承开关
  const [, setInheritFetch] = useSkillManagerSetInherit();
  // info 设置单个 Skill 启用状态
  const [, setSkillEnabledFetch] = useSkillManagerSetSkillEnabled();

  // info 筛选状态（仅对自定义区生效）
  const [selectedFilter, setSelectedFilter] = useState<InstalledFilter>('all');

  // info 提取数据（nodeServer 响应: { data: {...} }, axios 包一层 → listResult.data.data）
  const data = listResult?.data?.data;
  const inheritOpenclaw = data?.inheritOpenclaw ?? true;
  const bundledSkills = useMemo(() => data?.bundledSkills ?? [], [data]);
  const customSkills = useMemo(() => data?.customSkills ?? [], [data]);

  // info 全部已安装
  const allSkills = useMemo(
    () => [...bundledSkills, ...customSkills],
    [bundledSkills, customSkills],
  );

  // info 自定义区筛选
  const filteredCustomSkills = useMemo(() => {
    return customSkills
      .filter((skill) => {
        switch (selectedFilter) {
          case 'enabled':
            return skill.enabled;
          case 'hasUpdate':
            return !!skill.hasUpdate;
          case 'managed':
            // info "系统预装"筛选对自定义区无意义，返回全部
            return true;
          default:
            return true;
        }
      })
      .sort((a, b) => {
        if (a.enabled && !b.enabled) return -1;
        if (!a.enabled && b.enabled) return 1;
        return a.name.localeCompare(b.name);
      });
  }, [customSkills, selectedFilter]);

  // info 加载状态
  const loading = !listResult || (listResult.loading ?? false);
  const error = listResult?.error
    ? (listResult.error as { message?: string })?.message || String(listResult.error)
    : null;

  // info 刷新
  const refresh = useCallback(() => {
    listFetch();
  }, [listFetch]);

  // info 切换继承开关
  const toggleInherit = useCallback(
    async (enabled: boolean) => {
      await setInheritFetch({ data: { inherit: enabled } });
      // info 刷新列表
      listFetch();
    },
    [setInheritFetch, listFetch],
  );

  // info 启用 Skill
  const enableSkill = useCallback(
    async (slug: string) => {
      await setSkillEnabledFetch({ data: { slug, enabled: true } });
      listFetch();
    },
    [setSkillEnabledFetch, listFetch],
  );

  // info 禁用 Skill
  const disableSkill = useCallback(
    async (slug: string) => {
      await setSkillEnabledFetch({ data: { slug, enabled: false } });
      listFetch();
    },
    [setSkillEnabledFetch, listFetch],
  );

  return {
    inheritOpenclaw,
    toggleInherit,
    bundledSkills,
    customSkills,
    allSkills,
    filteredCustomSkills,
    selectedFilter,
    setSelectedFilter,
    loading,
    error,
    refresh,
    enableSkill,
    disableSkill,
  };
}
