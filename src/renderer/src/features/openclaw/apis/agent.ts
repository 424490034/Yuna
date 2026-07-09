/**
 * Agent API Hooks
 * 基于 useRequest 封装的 Agent 相关请求 hooks
 * 自动触发的 hooks（如列表获取）不需要 manual
 * 手动触发的 hooks（如创建、更新、删除）使用 { manual: true }
 */
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';
import type {
  AgentsSnapshot,
  AgentDetail,
  IdentityConfig,
  AgentConfigUpdateParams,
} from '../types/agent';
import type { ChannelType } from '../types/channel';

/* Agent 创建参数 */
interface AgentCreateParams {
  /* Agent 名称 */
  name: string;
  /* 是否继承工作区 */
  inheritWorkspace?: boolean;
  /* 身份配置 */
  identity?: IdentityConfig;
}

/* Agent 编辑参数 */
interface AgentEditParams {
  /* Agent ID */
  agentId: string;
  /* Agent 名称 */
  name?: string;
  /* 模型引用 */
  modelRef?: string | null;
  /* 身份配置 */
  identity?: IdentityConfig;
  /* 子智能体配置 */
  subagents?: AgentConfigUpdateParams['subagents'];
  /* 群聊配置 */
  groupChat?: AgentConfigUpdateParams['groupChat'];
  /* 技能列表 */
  skills?: string[];
  /* 工具配置 */
  tools?: { allow?: string[]; deny?: string[] };
  /* 心跳配置 */
  heartbeat?: { enabled?: boolean; intervalSeconds?: number; timeoutSeconds?: number };
  /* 记忆搜索配置 */
  memorySearch?: { enabled?: boolean; topK?: number; threshold?: number };
  /* 人类延迟配置 */
  humanDelay?: { enabled?: boolean; minMs?: number; maxMs?: number };
  /* 运行时配置 */
  runtime?: { type: 'embedded' | 'acp' };
  /* 沙箱配置 */
  sandbox?: { enabled?: boolean; fsPolicy?: 'none' | 'ro' | 'rw' };
  /* 详细模式 */
  verboseDefault?: 'off' | 'on' | 'full';
}

/* Agent 删除参数 */
interface AgentDeleteParams {
  /* Agent ID */
  agentId: string;
}

/* Agent 详情查询参数 */
interface AgentDetailParams {
  /* Agent ID */
  agentId: string;
}

/* Agent 绑定 Channel 参数 */
interface AgentBindChannelParams {
  /* Agent ID */
  agentId: string;
  /* Channel 类型 */
  channelType: ChannelType;
}

/* Agent 解绑 Channel 参数 */
interface AgentUnbindChannelParams {
  /* Agent ID */
  agentId: string;
  /* Channel 类型 */
  channelType: ChannelType;
}

/* Agent 列表响应类型 */
interface AgentsListResponse extends AgentsSnapshot {
  /* 操作是否成功 */
  success?: boolean;
  /* 错误信息 */
  error?: string;
}

/* Agent 详情响应类型 */
interface AgentDetailResponse {
  /* 操作是否成功 */
  success?: boolean;
  /* 错误信息 */
  error?: string;
  /* Agent 详情数据 */
  agent?: AgentDetail;
}

/* Agent 操作响应类型（创建/更新/删除/绑定/解绑） */
interface AgentActionResponse extends AgentsSnapshot {
  /* 操作是否成功 */
  success?: boolean;
  /* 错误信息 */
  error?: string;
}

export type {
  AgentCreateParams,
  AgentEditParams,
  AgentDeleteParams,
  AgentDetailParams,
  AgentBindChannelParams,
  AgentUnbindChannelParams,
  AgentsListResponse,
  AgentDetailResponse,
  AgentActionResponse,
};

/**
 * 获取 Agent 列表（自动触发）
 * 组件挂载时自动请求，无需手动调用
 */
export const useAgentList = () =>
  useRequest<AgentsListResponse>({
    url: NodeIPCServerUrl.OpenClawAgentsList,
    method: 'get',
  });

/**
 * 获取 Agent 详情（手动触发）
 * 通过 refetch({ data: { agentId } }) 传入参数
 */
export const useAgentDetail = () =>
  useRequest<AgentDetailResponse, AgentDetailParams>({
    url: NodeIPCServerUrl.OpenClawAgentsDetail,
    method: 'post',
  }, { manual: true });

/**
 * 创建 Agent（手动触发）
 * 通过 refetch({ data: { name, inheritWorkspace, identity } }) 传入参数
 */
export const useAgentCreate = () =>
  useRequest<AgentActionResponse, AgentCreateParams>({
    url: NodeIPCServerUrl.OpenClawAgentsCreate,
    method: 'post',
  }, { manual: true });

/**
 * 编辑 Agent（手动触发）
 * 通过 refetch({ data: { agentId, name, modelRef, ... } }) 传入参数
 */
export const useAgentEdit = () =>
  useRequest<AgentDetailResponse, AgentEditParams>({
    url: NodeIPCServerUrl.OpenClawAgentsEdit,
    method: 'post',
  }, { manual: true });

/**
 * 删除 Agent（手动触发）
 * 通过 refetch({ data: { agentId } }) 传入参数
 */
export const useAgentDelete = () =>
  useRequest<AgentActionResponse, AgentDeleteParams>({
    url: NodeIPCServerUrl.OpenClawAgentsDel,
    method: 'post',
  }, { manual: true });

/**
 * 绑定 Channel 到 Agent（手动触发）
 * 通过 refetch({ data: { agentId, channelType } }) 传入参数
 */
export const useAgentBindChannel = () =>
  useRequest<AgentActionResponse, AgentBindChannelParams>({
    url: NodeIPCServerUrl.OpenClawAgentsBindChannel,
    method: 'post',
  }, { manual: true });

/**
 * 解绑 Agent 的 Channel（手动触发）
 * 通过 refetch({ data: { agentId, channelType } }) 传入参数
 */
export const useAgentUnbindChannel = () =>
  useRequest<AgentActionResponse, AgentUnbindChannelParams>({
    url: NodeIPCServerUrl.OpenClawAgentsUnbindChannel,
    method: 'post',
  }, { manual: true });
