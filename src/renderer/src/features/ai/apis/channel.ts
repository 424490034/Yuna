/**
 * 渠道管理 API Hooks
 * 基于 useRequest 封装的渠道相关请求 hooks
 */
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

/* 渠道账号信息 */
export type ChannelAccountInfo = {
  /* 渠道类型 */
  channelType: string;
  /* 账号 ID */
  accountId: string;
  /* 账号名称 */
  name: string;
  /* 绑定的 Agent ID */
  agentId?: string;
  /* 连接状态 */
  status: 'connected' | 'connecting' | 'degraded' | 'disconnected' | 'error';
  /* 最后错误信息 */
  lastError?: string;
  /* 是否启用 */
  enabled: boolean;
};

/* 渠道账号分组 */
export type ChannelAccountGroup = {
  /* 渠道类型 */
  channelType: string;
  /* 账号列表 */
  accounts: ChannelAccountInfo[];
  /* 整体状态 */
  status: 'connected' | 'connecting' | 'degraded' | 'disconnected' | 'error';
};

/* 渠道列表响应 */
export type ChannelListResponse = {
  success: boolean;
  channels: ChannelAccountGroup[];
  error?: string;
};

/* 渠道账号列表响应 */
export type ChannelAccountsResponse = {
  success: boolean;
  accounts: ChannelAccountInfo[];
  error?: string;
};

/* 渠道配置保存参数 */
export type ChannelConfigParams = {
  channelType: string;
  accountId: string;
  name?: string;
  bot_token?: string;
  app_id?: string;
  app_secret?: string;
  client_secret?: string;
  app_token?: string;
  token_path?: string;
  encrypt_key?: string;
  verification_token?: string;
  domain?: 'feishu' | 'lark';
  allowed_chat_ids?: string[];
  allowed_channel_ids?: string[];
  agentId?: string;
  enabled: boolean;
  custom?: Record<string, string>;
};

/* 渠道配置响应 */
export type ChannelConfigResponse = {
  success: boolean;
  error?: string;
};

/* 渠道删除参数 */
export type ChannelDeleteParams = {
  channelType: string;
  accountId?: string;
};

/* 渠道表单查询参数 */
export type ChannelFormParams = {
  channelType: string;
  accountId: string;
};

/* 渠道表单响应 */
export type ChannelFormResponse = {
  success: boolean;
  values?: Record<string, string>;
  error?: string;
};

/* 渠道绑定参数 */
export type ChannelBindingParams = {
  channelType: string;
  accountId: string;
  agentId: string;
};

/* 渠道清除绑定参数 */
export type ChannelClearBindingParams = {
  channelType: string;
  accountId: string;
};

/* 渠道类型信息 */
export type ChannelTypeInfo = {
  type: string;
  name: string;
  description: string;
};

/* 渠道类型列表响应 */
export type ChannelTypesResponse = {
  success: boolean;
  types: ChannelTypeInfo[];
};

/* 获取渠道列表（手动触发） */
export const useChannelList = () =>
  useRequest<ChannelListResponse>({
    url: NodeIPCServerUrl.ChannelsList,
    method: 'get',
  }, { manual: true });

/* 获取渠道账号列表（手动触发） */
export const useChannelAccounts = () =>
  useRequest<ChannelAccountsResponse, { channelType: string }>({
    url: NodeIPCServerUrl.ChannelsAccounts,
    method: 'get',
  }, { manual: true });

/* 保存渠道配置（手动触发） */
export const useChannelConfig = () =>
  useRequest<ChannelConfigResponse, ChannelConfigParams>({
    url: NodeIPCServerUrl.ChannelsConfig,
    method: 'post',
  }, { manual: true });

/* 删除渠道（手动触发） */
export const useChannelDelete = () =>
  useRequest<ChannelConfigResponse, ChannelDeleteParams>({
    url: NodeIPCServerUrl.ChannelsDelete,
    method: 'post',
  }, { manual: true });

/* 获取渠道表单配置（手动触发） */
export const useChannelForm = () =>
  useRequest<ChannelFormResponse, ChannelFormParams>({
    url: NodeIPCServerUrl.ChannelsForm,
    method: 'post',
  }, { manual: true });

/* 绑定 Agent 到渠道（手动触发） */
export const useChannelBinding = () =>
  useRequest<ChannelConfigResponse, ChannelBindingParams>({
    url: NodeIPCServerUrl.ChannelsBinding,
    method: 'post',
  }, { manual: true });

/* 清除渠道 Agent 绑定（手动触发） */
export const useChannelClearBinding = () =>
  useRequest<ChannelConfigResponse, ChannelClearBindingParams>({
    url: NodeIPCServerUrl.ChannelsClearBinding,
    method: 'post',
  }, { manual: true });

/* 获取渠道类型列表（手动触发） */
export const useChannelTypes = () =>
  useRequest<ChannelTypesResponse>({
    url: NodeIPCServerUrl.ChannelsTypes,
    method: 'get',
  }, { manual: true });

/* 渠道连接参数 */
export type ChannelConnectParams = {
  /* 渠道类型 */
  channelType: string;
  /* 账号 ID */
  accountId: string;
};

/* 渠道连接响应 */
export type ChannelConnectResponse = {
  success: boolean;
  error?: string;
};

/* Agent 摘要信息 */
export type AgentSummary = {
  /* Agent ID */
  id: string;
  /* Agent 名称 */
  name: string;
  /* 是否默认 Agent */
  isDefault: boolean;
};

/* Agent 列表响应 */
export type AgentListResponse = {
  success: boolean;
  agents: AgentSummary[];
  defaultAgentId: string;
  error?: string;
};

/* 连接渠道（启动适配器）（手动触发） */
export const useChannelConnect = () =>
  useRequest<ChannelConnectResponse, ChannelConnectParams>({
    url: NodeIPCServerUrl.ChannelsConnect,
    method: 'post',
  }, { manual: true });

/* 断开渠道（停止适配器）（手动触发） */
export const useChannelDisconnect = () =>
  useRequest<ChannelConnectResponse, ChannelConnectParams>({
    url: NodeIPCServerUrl.ChannelsDisconnect,
    method: 'post',
  }, { manual: true });

/* 获取 Agent 列表（手动触发） */
export const useAgentList = () =>
  useRequest<AgentListResponse>({
    url: NodeIPCServerUrl.OpenClawAgentsList,
    method: 'get',
  }, { manual: true });