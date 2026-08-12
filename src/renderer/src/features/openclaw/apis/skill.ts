/**
 * Skill API Hooks
 * 基于 useRequest 封装的 Skill 相关请求 hooks
 * 所有写操作 hooks 使用 { manual: true }，需手动调用 fetch 触发
 */
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';
import type { MarketplaceSkill } from '../types/skill';

/* 技能信息类型 */
type SkillInfo = {
  id: string;
  name: string;
  description?: string;
  version?: string;
  author?: string;
  enabled: boolean;
  source?: string;
  config?: Record<string, unknown>;
};

/* 技能列表结果 */
type SkillListResult = {
  skills: SkillInfo[];
};

/* ClawHub 列表结果项 */
type ClawHubListResult = {
  slug: string;
  version?: string;
  source?: string;
  baseDir?: string;
};

/* ClawHub 列表响应 */
type ClawHubListResponse = {
  success: boolean;
  results?: ClawHubListResult[];
  error?: string;
};

/* 技能配置映射 */
type SkillConfigMap = Record<
  string,
  { apiKey?: string; env?: Record<string, string>; enabled?: boolean }
>;

/* 快捷技能项 */
export interface QuickAccessSkill {
  id: string;
  name: string;
  description?: string;
  source?: string;
  sourceLabel?: string;
  baseDir?: string;
  manifestPath?: string;
  priority: 'P0' | 'P1';
  tokenPreview?: string;
  enabled: boolean;
}

/* 快捷技能响应 */
interface QuickAccessSkillResponse {
  success: boolean;
  skills: QuickAccessSkill[];
  error?: string;
}

/* 搜索参数 */
type SkillSearchParams = {
  query: string;
  source?: string;
};

/* 搜索结果响应 */
type SkillSearchResponse = {
  success: boolean;
  results?: MarketplaceSkill[];
  error?: string;
};

/* 安装参数 */
type SkillInstallParams = {
  slug: string;
  version?: string;
};

/* 通用操作响应 */
type SkillActionResponse = {
  success: boolean;
  error?: string;
};

/* 技能配置参数 */
type SkillConfigParams = {
  skillId: string;
  config: Record<string, unknown>;
};

export type {
  SkillInfo,
  SkillListResult,
  ClawHubListResult,
  ClawHubListResponse,
  SkillConfigMap,
  SkillSearchParams,
  SkillSearchResponse,
  SkillInstallParams,
  SkillActionResponse,
  SkillConfigParams,
  QuickAccessSkillResponse,
};

/* ClawHub 能力探测结果 */
export interface ClawHubCapabilityResult {
  success: boolean;
  capability?: {
    mode: 'remote' | 'local-only' | 'unavailable';
    canSearch: boolean;
    canInstall: boolean;
    reason?: string;
    networkReachable?: boolean;
    cliConfigured?: boolean;
  };
  error?: string;
}

/* 获取 ClawHub 技能列表（手动触发） */
export const useSkillClawHubList = () =>
  useRequest<ClawHubListResponse>(
    {
      url: NodeIPCServerUrl.OpenClawSkillsList,
      method: 'get',
    },
    { manual: true },
  );

/* 获取 ClawHub 能力（手动触发） */
export const useSkillClawHubCapability = () =>
  useRequest<ClawHubCapabilityResult>(
    {
      url: NodeIPCServerUrl.OpenClawSkillsClawHubCapability,
      method: 'post',
    },
    { manual: true },
  );

/* 获取技能配置（手动触发） */
export const useSkillConfigGet = () =>
  useRequest<SkillConfigMap>(
    {
      url: NodeIPCServerUrl.OpenClawSkillsConfig,
      method: 'get',
    },
    { manual: true },
  );

/* 获取聊天快捷技能（手动触发） */
export const useSkillQuickAccess = () =>
  useRequest<QuickAccessSkillResponse>(
    {
      url: NodeIPCServerUrl.OpenClawSkillsQuickAccess,
      method: 'post',
    },
    { manual: true },
  );

/* 搜索技能（手动触发） */
export const useSkillSearch = () =>
  useRequest<SkillSearchResponse, SkillSearchParams>(
    {
      url: NodeIPCServerUrl.OpenClawSkillsSearch,
      method: 'post',
    },
    { manual: true },
  );

/* 安装技能（手动触发） */
export const useSkillInstall = () =>
  useRequest<SkillActionResponse, SkillInstallParams>(
    {
      url: NodeIPCServerUrl.OpenClawSkillsInstall,
      method: 'post',
    },
    { manual: true },
  );

/* 卸载技能（手动触发） */
export const useSkillUninstall = () =>
  useRequest<SkillActionResponse, { slug: string }>(
    {
      url: NodeIPCServerUrl.OpenClawSkillsUninstall,
      method: 'post',
    },
    { manual: true },
  );

/* 更新技能配置（手动触发） */
export const useSkillConfigSet = () =>
  useRequest<SkillActionResponse, SkillConfigParams>(
    {
      url: NodeIPCServerUrl.OpenClawSkillsConfig,
      method: 'post',
    },
    { manual: true },
  );

/* 打开技能文档请求参数 */
interface SkillOpenReadmeParams {
  skillId: string;
  slug?: string;
  baseDir?: string;
  fileName?: string;
}

/* 打开技能文档响应 */
export interface SkillOpenReadmeResponse {
  success: boolean;
  error?: string;
}

/* 打开技能文档（手动触发） */
export const useSkillOpenReadme = () =>
  useRequest<SkillOpenReadmeResponse, SkillOpenReadmeParams>(
    {
      url: NodeIPCServerUrl.OpenClawSkillsOpenReadme,
      method: 'post',
    },
    { manual: true },
  );

/* 打开技能目录请求参数 */
interface SkillOpenPathParams {
  skillId: string;
  slug?: string;
  baseDir?: string;
}

/* 打开技能目录（手动触发） */
export const useSkillOpenPath = () =>
  useRequest<void, SkillOpenPathParams>(
    {
      url: NodeIPCServerUrl.OpenClawSkillsOpenPath,
      method: 'post',
    },
    { manual: true },
  );
