/**
 * 工具目录 API Hooks
 * 通过 Gateway RPC 动态获取可用工具列表
 */
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

/* 工具目录中的工具项 */
export interface CatalogTool {
  /* 工具 ID */
  id: string;
  /* 工具显示标签 */
  label: string;
  /* 工具描述 */
  description: string;
  /* 工具来源 */
  source: 'core' | 'plugin';
  /* 插件 ID（仅 plugin 来源） */
  pluginId?: string;
  /* 是否可选（仅 plugin 工具） */
  optional?: boolean;
  /* 默认所属 profile 列表 */
  defaultProfiles: string[];
}

/* 工具目录中的分组 */
export interface CatalogGroup {
  /* 分组 ID（核心工具为 section id，插件为 plugin:<pluginId>） */
  id: string;
  /* 分组显示标签 */
  label: string;
  /* 分组来源 */
  source: 'core' | 'plugin';
  /* 插件 ID（仅 plugin 来源） */
  pluginId?: string;
  /* 分组下的工具列表 */
  tools: CatalogTool[];
}

/* 工具 Profile 选项 */
export interface CatalogProfile {
  /* Profile ID */
  id: string;
  /* Profile 显示标签 */
  label: string;
}

/* 工具目录请求参数 */
interface ToolsCatalogParams {
  /* Agent ID（可选，不传则使用默认 agent） */
  agentId?: string;
  /* 是否包含插件工具 */
  includePlugins?: boolean;
}

/* 工具目录响应类型 */
interface ToolsCatalogResponse {
  /* 操作是否成功 */
  success?: boolean;
  /* 错误信息 */
  error?: string;
  /* Agent ID */
  agentId?: string;
  /* Profile 选项列表 */
  profiles?: CatalogProfile[];
  /* 工具分组列表 */
  groups?: CatalogGroup[];
}

/**
 * 获取工具目录（手动触发）
 * 通过 refetch({ data: { agentId, includePlugins } }) 传入参数
 */
export const useToolsCatalog = () =>
  useRequest<ToolsCatalogResponse, ToolsCatalogParams>({
    url: NodeIPCServerUrl.OpenClawAgentsToolsCatalog,
    method: 'post',
  }, { manual: true });
