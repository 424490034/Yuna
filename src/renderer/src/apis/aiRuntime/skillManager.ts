// info Skills 管理器前端 API hooks
// info 使用 useRequest 与 nodeServe 通信

import { useRequest } from '../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../consts/request';
import type {
  SkillManagerListResponse,
  SetInheritRequest,
  SetSkillEnabledRequest,
} from '../../../../main/utils/aiRuntime/skills/types';

// info Skill 管理器列表项类型（与后端 SkillManagerSkill 对齐）
export type SkillItem = {
  slug: string;
  name: string;
  description: string;
  enabled: boolean;
  source: 'bundled' | 'installed' | 'managed';
  isBundled: boolean;
  icon?: string;
  version?: string;
  author?: string;
  installedAt?: number;
  hasUpdate?: boolean;
  installMethod?: 'zip' | 'git';
  checksum: string;
};

// info 获取 Skills 管理器列表（含分区 + 继承开关状态）
// info manual: false 自动加载
export const useSkillManagerList = () =>
  useRequest<{
    data: SkillManagerListResponse;
  }>(
    {
      url: NodeIPCServerUrl.SkillManagerList,
      method: 'post',
    },
    { manual: false },
  );

// info 设置继承开关（手动触发）
export const useSkillManagerSetInherit = () =>
  useRequest<
    { data: { ok: boolean } },
    SetInheritRequest
  >(
    {
      url: NodeIPCServerUrl.SkillManagerSetInherit,
      method: 'post',
    },
    { manual: true },
  );

// info 设置单个 Skill 本地启用/禁用（手动触发）
export const useSkillManagerSetSkillEnabled = () =>
  useRequest<
    { data: { ok: boolean } },
    SetSkillEnabledRequest
  >(
    {
      url: NodeIPCServerUrl.SkillManagerSetSkillEnabled,
      method: 'post',
    },
    { manual: true },
  );

// info 市场搜索结果项(与后端 MarketSkill 对齐,兼容 MarketplaceSkill 字段)
export type MarketSkill = {
  slug: string;
  name: string;
  description: string;
  version: string;
  author?: string;
  // info 来源(clawhub/claude-plugins/skills.sh),用于安装时路由
  source: 'clawhub' | 'claude-plugins' | 'skills.sh';
  // info 安装标识(clawhub:slug; claude-plugins/skills.sh:owner/repo[/path])
  installIdentifier: string;
  // info 兼容 MarketplaceSkill 的展示字段(三源不一定都有)
  downloads?: number;
  stars?: number;
};

// info 市场三源并发搜索(手动触发)
export const useSkillManagerSearch = () =>
  useRequest<{ data: { success: boolean; results: MarketSkill[]; error?: string } }, { query: string }>(
    {
      url: NodeIPCServerUrl.SkillManagerSearch,
      method: 'post',
    },
    { manual: true },
  );

// info 安装来源类型(与后端 SkillService InstallSource 对齐)
export type SkillInstallSource = 'clawhub' | 'claude-plugins' | 'skills.sh' | 'zip' | 'directory';

// info 安装技能(手动触发,走 SkillService.install)
export const useSkillManagerInstall = () =>
  useRequest<
    { data: { success: boolean; error?: string; skill?: SkillItem } },
    { source: SkillInstallSource; identifier: string; folderName?: string }
  >(
    {
      url: NodeIPCServerUrl.SkillManagerInstall,
      method: 'post',
    },
    { manual: true },
  );

// info 卸载技能(手动触发)
export const useSkillManagerUninstall = () =>
  useRequest<
    { data: { success: boolean; error?: string } },
    { skillId: string }
  >(
    {
      url: NodeIPCServerUrl.SkillManagerUninstall,
      method: 'post',
    },
    { manual: true },
  );

// info 技能文件树节点类型
export type SkillFileNode = {
  name: string;
  path: string;
  isDirectory: boolean;
  children?: SkillFileNode[];
};

// info 列出技能文件树(手动触发)
export const useSkillManagerListFiles = () =>
  useRequest<
    { data: { files: SkillFileNode[] } },
    { skillId: string }
  >(
    {
      url: NodeIPCServerUrl.SkillManagerListFiles,
      method: 'post',
    },
    { manual: true },
  );

// info 读取技能文件内容(手动触发)
export const useSkillManagerReadFile = () =>
  useRequest<
    { data: { content: string } },
    { skillId: string; filename: string }
  >(
    {
      url: NodeIPCServerUrl.SkillManagerReadFile,
      method: 'post',
    },
    { manual: true },
  );

// info 检查技能更新(手动触发)
export const useSkillManagerCheckUpdate = () =>
  useRequest<
    { data: { hasUpdate: boolean; currentHash?: string; newHash?: string } },
    { skillId: string }
  >(
    {
      url: NodeIPCServerUrl.SkillManagerCheckUpdate,
      method: 'post',
    },
    { manual: true },
  );

// info 切换技能 per-agent 启用状态(手动触发)
export const useSkillManagerToggle = () =>
  useRequest<
    { data: { skill: unknown } },
    { skillId: string; agentId: string; enabled: boolean }
  >(
    {
      url: NodeIPCServerUrl.SkillManagerToggle,
      method: 'post',
    },
    { manual: true },
  );

// info 刷新技能内容哈希(手动触发)
export const useSkillManagerRefreshHash = () =>
  useRequest<
    { data: { contentHash: string } },
    { skillId: string }
  >(
    {
      url: NodeIPCServerUrl.SkillManagerRefreshHash,
      method: 'post',
    },
    { manual: true },
  );

// info 系统技能来源位置类型
export type SystemSkillPlacement = {
  sourceId: string;
  sourceName: string;
  directoryPath: string;
};

// info 系统技能候选类型（与后端 SkillService.SystemSkillCandidate 对齐）
export type SystemSkillCandidate = {
  id: string;
  name: string;
  description: string;
  filename: string;
  directoryPath: string;
  placements: SystemSkillPlacement[];
  status: 'available' | 'registered' | 'conflict';
  registeredSkillId?: string;
  author?: string;
  tags?: string[];
};

// info 发现系统技能（扫描外部 CLI 工具技能目录，手动触发）
export const useSkillManagerDiscoverSystem = () =>
  useRequest<{
    data: { candidates: SystemSkillCandidate[] };
  }>(
    {
      url: NodeIPCServerUrl.SkillManagerDiscoverSystem,
      method: 'post',
    },
    { manual: true },
  );

// info 导入系统技能到托管库（手动触发）
export const useSkillManagerImportSystem = () =>
  useRequest<
    { data: { success: boolean; error?: string; skill?: SkillItem } },
    { directoryPath: string }
  >(
    {
      url: NodeIPCServerUrl.SkillManagerImportSystem,
      method: 'post',
    },
    { manual: true },
  );
