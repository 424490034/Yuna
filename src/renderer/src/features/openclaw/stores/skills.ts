/**
 * 技能状态管理 Store
 * 纯状态管理：仅管理状态和同步 setter
 * API 调用通过 apis/skill.ts 中的 hooks 完成
 * 数据转换通过 utils/skill-transform.ts 中的 combineSkillsData 完成
 *
 * 解耦策略（M4）：
 * - enable/disable 双写：优先本地配置（不依赖 Gateway），再异步通知 Gateway
 * - fetchSkillsFromGateway 优先 Gateway，失败时回退到本地扫描
 * - 新增 fetchLocalSkills 方法提供纯本地数据源
 */
import { create } from 'zustand';
import { invokeIpc } from '../lib/api-client';
import { useGatewayStore } from './gateway';
import type { Skill, MarketplaceSkill } from '../types/skill';

/* Gateway 技能状态 */
type GatewaySkillStatus = {
  skillKey: string;
  slug?: string;
  name?: string;
  description?: string;
  disabled?: boolean;
  emoji?: string;
  version?: string;
  author?: string;
  config?: Record<string, unknown>;
  bundled?: boolean;
  always?: boolean;
  source?: string;
  baseDir?: string;
  filePath?: string;
};

/* Gateway 技能状态查询结果 */
type GatewaySkillsStatusResult = {
  skills?: GatewaySkillStatus[];
};

/* 本地技能列表 IPC 响应 */
type LocalSkillsResponse = {
  success: boolean;
  skills: Skill[];
  error?: string;
};

/* 本地技能启用/禁用 IPC 响应 */
type LocalSkillSetEnabledResponse = {
  success: boolean;
  error?: string;
};

/* 技能状态接口 */
interface SkillsState {
  skills: Skill[];
  searchResults: MarketplaceSkill[];
  loading: boolean;
  searching: boolean;
  searchError: string | null;
  installing: Record<string, boolean>;
  error: string | null;
  setSkills: (skills: Skill[]) => void;
  setSearchResults: (results: MarketplaceSkill[]) => void;
  setLoading: (loading: boolean) => void;
  setSearching: (searching: boolean) => void;
  setSearchError: (error: string | null) => void;
  setInstalling: (slug: string, installing: boolean) => void;
  setError: (error: string | null) => void;
  updateSkill: (skillId: string, updates: Partial<Skill>) => void;
  enableSkill: (skillId: string) => Promise<void>;
  disableSkill: (skillId: string) => Promise<void>;
  fetchSkillsFromGateway: () => Promise<GatewaySkillsStatusResult | null>;
  /* 不依赖 Gateway，直接扫描本地文件系统获取技能列表 */
  fetchLocalSkills: () => Promise<LocalSkillsResponse>;
}

export type { GatewaySkillStatus, GatewaySkillsStatusResult };

export const useSkillsStore = create<SkillsState>((set, get) => ({
  skills: [],
  searchResults: [],
  loading: false,
  searching: false,
  searchError: null,
  installing: {},
  error: null,

  setSkills: (skills) => set({ skills }),

  setSearchResults: (results) => set({ searchResults: results }),

  setLoading: (loading) => set({ loading }),

  setSearching: (searching) => set({ searching }),

  setSearchError: (error) => set({ searchError: error }),

  setInstalling: (slug, installing) => {
    set((state) => {
      const newInstalling = { ...state.installing };
      if (installing) {
        newInstalling[slug] = true;
      } else {
        delete newInstalling[slug];
      }
      return { installing: newInstalling };
    });
  },

  setError: (error) => set({ error }),

  updateSkill: (skillId, updates) => {
    set((state) => ({
      skills: state.skills.map((skill) =>
        skill.id === skillId ? { ...skill, ...updates } : skill
      ),
    }));
  },

  /* 启用技能（双写：本地配置优先 + Gateway 异步通知） */
  enableSkill: async (skillId) => {
    const { updateSkill } = get();

    /* 1. 写入本地配置（先持久化再更新 UI，避免配置失败但 UI 已变更） */
    try {
      await invokeIpc<LocalSkillSetEnabledResponse>('skill:setEnabled', skillId, true);
    } catch (err) {
      console.error('Failed to write local skill config (enable):', err);
      throw err;
    }

    /* 2. 持久化成功后更新本地状态 */
    updateSkill(skillId, { enabled: true });

    /* 3. 异步通知 Gateway（非阻塞，失败不影响功能） */
    try {
      await useGatewayStore.getState().rpc('skills.update', { skillKey: skillId, enabled: true });
    } catch {
      /* Gateway 不可用属于正常情况，静默忽略 */
    }
  },

  /* 禁用技能（双写：本地配置优先 + Gateway 异步通知） */
  disableSkill: async (skillId) => {
    const { updateSkill, skills } = get();

    const skill = skills.find((s) => s.id === skillId);
    if (skill?.isCore) {
      throw new Error('Cannot disable core skill');
    }

    /* 1. 写入本地配置（先持久化再更新 UI，避免配置失败但 UI 已变更） */
    try {
      await invokeIpc<LocalSkillSetEnabledResponse>('skill:setEnabled', skillId, false);
    } catch (err) {
      console.error('Failed to write local skill config (disable):', err);
      throw err;
    }

    /* 2. 持久化成功后更新本地状态 */
    updateSkill(skillId, { enabled: false });

    /* 3. 异步通知 Gateway（非阻塞，失败不影响功能） */
    try {
      await useGatewayStore.getState().rpc('skills.update', { skillKey: skillId, enabled: false });
    } catch {
      /* Gateway 不可用属于正常情况，静默忽略 */
    }
  },

  /* 从 Gateway 获取运行时技能状态（优先 Gateway，失败回退本地） */
  fetchSkillsFromGateway: async () => {
    try {
      return await useGatewayStore.getState().rpc<GatewaySkillsStatusResult>('skills.status');
    } catch (error) {
      console.error('Failed to fetch skills from gateway:', error);
      return null;
    }
  },

  /* 不依赖 Gateway，直接扫描本地文件系统获取技能列表 */
  fetchLocalSkills: async () => {
    try {
      return await invokeIpc<LocalSkillsResponse>('skill:listLocal');
    } catch (error) {
      console.error('Failed to fetch local skills:', error);
      return { success: false, skills: [], error: String(error) };
    }
  },
}));
