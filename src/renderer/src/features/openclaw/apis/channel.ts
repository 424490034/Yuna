/**
 * Channel API Hooks
 * 基于 useRequest 封装的 Channel 相关请求 hooks
 * 自动触发的 hooks 不需要 manual
 * 手动触发的 hooks 使用 { manual: true }
 */
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

/* Channel 信息类型 */
type ChannelInfo = {
  id: string;
  name: string;
  type: string;
  enabled: boolean;
  connected: boolean;
  config?: Record<string, unknown>;
  accounts?: ChannelAccountItem[];
};

/* Channel 账号类型 */
type ChannelAccountItem = {
  id: string;
  displayName?: string;
  isDefault?: boolean;
  connectionStatus?: string;
  boundAgentId?: string;
};

/* Channel 列表结果 */
type ChannelListResult = {
  channels: ChannelInfo[];
};

/* Channel 连接参数 */
type ChannelConnectParams = {
  channelId: string;
  config: Record<string, unknown>;
};

/* Channel 二维码结果 */
type ChannelQRCodeResult = {
  qrCode?: string;
  expiresAt?: number;
};

/* Channel 表单结果 */
type ChannelFormResult = {
  fields: Array<{
    key: string;
    label: string;
    type: string;
    required?: boolean;
    placeholder?: string;
    description?: string;
  }>;
};

/* 渠道账号项 */
type ChannelAccountEntry = {
  accountId: string;
  name: string;
  configured: boolean;
  status: 'connected' | 'connecting' | 'degraded' | 'disconnected' | 'error';
  statusReason?: string;
  lastError?: string;
  isDefault: boolean;
  agentId?: string;
};

/* 渠道组项 */
type ChannelAccountGroup = {
  channelType: string;
  defaultAccountId: string;
  status: 'connected' | 'connecting' | 'degraded' | 'disconnected' | 'error';
  statusReason?: string;
  accounts: ChannelAccountEntry[];
};

/* 渠道账号列表响应 */
type ChannelAccountsResponse = {
  success: boolean;
  channels?: ChannelAccountGroup[];
  error?: string;
};

/* 渠道账号列表查询参数 */
type ChannelAccountsParams = {
  /* 模式：config 仅读文件配置视图，runtime 读取运行时状态（默认） */
  mode?: 'config' | 'runtime';
  /* 是否强制探活运行时状态 */
  probe?: boolean;
};

/* 渠道目标选项 */
type ChannelTargetOption = {
  value: string;
  label: string;
  kind: 'user' | 'group' | 'channel';
};

/* 渠道目标查询参数 */
type ChannelTargetsParams = {
  channelType: string;
  accountId: string;
};

/* 渠道目标响应 */
type ChannelTargetsResponse = {
  success: boolean;
  targets?: ChannelTargetOption[];
  error?: string;
};

/* 渠道绑定参数 */
type ChannelBindingParams = {
  agentId: string;
  channelType: string;
  accountId: string;
};

/* 渠道清除绑定参数 */
type ChannelClearBindingParams = {
  channelType: string;
  accountId: string;
};

/* 渠道配置保存参数 */
type ChannelConfigParams = {
  channelType: string;
  accountId?: string;
  config?: Record<string, string>;
  name?: string;
};

/* 渠道配置响应 */
type ChannelConfigResponse = {
  success: boolean;
  error?: string;
};

/* 渠道取消参数 */
type ChannelCancelParams = {
  channelType: string;
  accountId?: string;
};

/* 渠道凭证验证参数 */
type ChannelCredentialsValidateParams = {
  channelType: string;
  credentials: Record<string, string>;
};

/* 渠道凭证验证响应 */
type ChannelCredentialsValidateResponse = {
  success: boolean;
  valid?: boolean;
  errors?: string[];
  warnings?: string[];
  details?: Record<string, string>;
  error?: string;
};

/* 渠道配置保存响应（含警告） */
type ChannelConfigSaveResponse = {
  success?: boolean;
  error?: string;
  warning?: string;
};

/* 渠道启动参数 */
type ChannelStartParams = {
  channelType: string;
  accountId?: string;
};

/* 渠道表单值响应 */
type ChannelFormValuesResponse = {
  success: boolean;
  values?: Record<string, string>;
};

export type {
  ChannelInfo,
  ChannelAccountItem,
  ChannelListResult,
  ChannelConnectParams,
  ChannelQRCodeResult,
  ChannelFormResult,
  ChannelAccountEntry,
  ChannelAccountGroup,
  ChannelAccountsResponse,
  ChannelTargetOption,
  ChannelTargetsParams,
  ChannelTargetsResponse,
  ChannelBindingParams,
  ChannelClearBindingParams,
  ChannelConfigParams,
  ChannelConfigResponse,
  ChannelCancelParams,
  ChannelCredentialsValidateParams,
  ChannelCredentialsValidateResponse,
  ChannelStartParams,
  ChannelFormValuesResponse,
};

/* 获取 Channel 列表（自动触发） */
export const useChannelList = () =>
  useRequest<ChannelListResult>({
    url: NodeIPCServerUrl.OpenClawChannelsList,
    method: 'get',
  });

/* 获取 Channel 详情 */
export const useChannelDetail = (channelId: string) =>
  useRequest<ChannelInfo, { channelId: string }>({
    url: NodeIPCServerUrl.OpenClawChannelsDetail,
    method: 'post',
    data: { channelId },
  });

/* 创建 Channel */
export const useChannelCreate = (params: ChannelConnectParams) =>
  useRequest<ChannelInfo, ChannelConnectParams>({
    url: NodeIPCServerUrl.OpenClawChannelsCreate,
    method: 'post',
    data: params,
  });

/* 更新 Channel */
export const useChannelUpdate = (params: ChannelConnectParams) =>
  useRequest<ChannelInfo, ChannelConnectParams>({
    url: NodeIPCServerUrl.OpenClawChannelsEdit,
    method: 'post',
    data: params,
  });

/* 删除 Channel（手动触发） */
export const useChannelDelete = () =>
  useRequest<ChannelConfigResponse, { channelType: string; accountId?: string }>({
    url: NodeIPCServerUrl.OpenClawChannelsDel,
    method: 'post',
  }, { manual: true });

/* 连接 Channel */
export const useChannelConnect = (channelId: string) =>
  useRequest<void, { channelId: string }>({
    url: NodeIPCServerUrl.OpenClawChannelsConnect,
    method: 'post',
    data: { channelId },
  });

/* 断开 Channel 连接 */
export const useChannelDisconnect = (channelId: string) =>
  useRequest<void, { channelId: string }>({
    url: NodeIPCServerUrl.OpenClawChannelsDisconnect,
    method: 'post',
    data: { channelId },
  });

/* 获取 Channel 状态 */
export const useChannelStatus = (channelId: string) =>
  useRequest<{ connected: boolean; status?: string }, { channelId: string }>({
    url: NodeIPCServerUrl.OpenClawChannelsStatus,
    method: 'post',
    data: { channelId },
  });

/* 获取 Channel 表单配置（手动触发） */
export const useChannelForm = () =>
  useRequest<ChannelFormValuesResponse, { channelType: string; accountId?: string }>({
    url: NodeIPCServerUrl.OpenClawChannelsForm,
    method: 'post',
  }, { manual: true });

/* 获取 Channel 二维码（手动触发） */
export const useChannelQRCode = () =>
  useRequest<ChannelQRCodeResult, { channelType: string }>({
    url: NodeIPCServerUrl.OpenClawChannelsQrCode,
    method: 'post',
  }, { manual: true });

/* 获取渠道账号列表（手动触发） */
export const useChannelAccounts = () =>
  useRequest<ChannelAccountsResponse, ChannelAccountsParams>({
    url: NodeIPCServerUrl.OpenClawChannelsAccounts,
    method: 'get',
  }, { manual: true });

/* 获取渠道目标列表（手动触发） */
export const useChannelTargets = () =>
  useRequest<ChannelTargetsResponse, ChannelTargetsParams>({
    url: NodeIPCServerUrl.OpenClawChannelsTargets,
    method: 'get',
  }, { manual: true });

/* 绑定 Agent 到渠道（手动触发） */
export const useChannelBinding = () =>
  useRequest<ChannelConfigResponse, ChannelBindingParams>({
    url: NodeIPCServerUrl.OpenClawChannelsBinding,
    method: 'post',
  }, { manual: true });

/* 清除渠道 Agent 绑定（手动触发） */
export const useChannelClearBinding = () =>
  useRequest<ChannelConfigResponse, ChannelClearBindingParams>({
    url: NodeIPCServerUrl.OpenClawChannelsClearBinding,
    method: 'post',
  }, { manual: true });

/* 保存渠道配置（手动触发） */
export const useChannelConfig = () =>
  useRequest<ChannelConfigResponse, ChannelConfigParams>({
    url: NodeIPCServerUrl.OpenClawChannelsConfig,
    method: 'post',
  }, { manual: true });

/* 取消渠道操作（手动触发） */
export const useChannelCancel = () =>
  useRequest<ChannelConfigResponse, ChannelCancelParams>({
    url: NodeIPCServerUrl.OpenClawChannelsCancel,
    method: 'post',
  }, { manual: true });

/* 验证渠道凭证（手动触发） */
export const useChannelCredentialsValidate = () =>
  useRequest<ChannelCredentialsValidateResponse, { channelType: string; config: Record<string, string> }>({
    url: NodeIPCServerUrl.OpenClawChannelsCredentialsValidate,
    method: 'post',
  }, { manual: true });

/* 保存渠道配置（含表单值，手动触发） */
export const useChannelFormSave = () =>
  useRequest<ChannelConfigSaveResponse, { channelType: string; accountId?: string; config: Record<string, unknown> }>({
    url: NodeIPCServerUrl.OpenClawChannelsConfig,
    method: 'post',
  }, { manual: true });

/* 保存渠道表单配置（手动触发，含 enabled 字段） */
export const useChannelFormUpdate = () =>
  useRequest<ChannelConfigSaveResponse, { channelType: string; config: Record<string, unknown>; accountId?: string }>({
    url: NodeIPCServerUrl.OpenClawChannelsForm,
    method: 'post',
  }, { manual: true });

/* 启动渠道（手动触发） */
export const useChannelStart = () =>
  useRequest<ChannelConfigResponse, ChannelStartParams>({
    url: NodeIPCServerUrl.OpenClawChannelsStart,
    method: 'post',
  }, { manual: true });

/* 添加渠道（手动触发） */
type ChannelAddParams = {
  type: string;
  name: string;
  token?: string;
};

type ChannelAddResponse = {
  id?: string;
  type?: string;
  name?: string;
  status?: string;
  success?: boolean;
  error?: string;
};

export const useChannelAdd = () =>
  useRequest<ChannelAddResponse, ChannelAddParams>({
    url: NodeIPCServerUrl.OpenClawChannelsCreate,
    method: 'post',
  }, { manual: true });

/* 请求渠道二维码（手动触发） */
type ChannelQRCodeParams = {
  channelType: string;
};

type ChannelQRCodeResponse = {
  qrCode: string;
  sessionId: string;
};

export const useChannelQrCodeRequest = () =>
  useRequest<ChannelQRCodeResponse, ChannelQRCodeParams>({
    url: NodeIPCServerUrl.OpenClawChannelsQrCode,
    method: 'post',
  }, { manual: true });
