/**
 * Model account 账户/目录 RPC hooks
 * 通过 nodeServer POST 读写账户列表、凭据状态与模型目录
 */
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

/* 凭据状态视图 */
export interface ModelAccountCredentialView {
  /* 是否具备可用凭据 */
  status: 'ready' | 'skipped';
  /* 跳过原因 */
  reason?: string;
  /* 凭据来源 */
  source?: string;
  /* 命中的鉴权方式 */
  authMode?: string;
  /* 脱敏凭据 */
  maskedCredential?: string;
  /* 面向用户的说明 */
  message: string;
}

/* 模型目录项视图 */
export interface ModelAccountModelView {
  /* 模型 id */
  id: string;
  /* 展示名 */
  name: string;
}

/* Provider 账户/目录视图 */
export interface ModelAccountView {
  /* Provider 标识 */
  id: string;
  /* 展示名 */
  name: string;
  /* 协议族 */
  apiProtocol: string;
  /* 支持的鉴权方式 */
  authModes: string[];
  /* 默认鉴权方式 */
  defaultAuthMode: string;
  /* 有效端点 */
  baseUrl?: string;
  /* 默认模型 id */
  defaultModelId?: string;
  /* 登录提示 */
  loginHint: string;
  /* 是否支持动态模型发现 */
  supportsDynamicModels: boolean;
  /* 是否支持连接预热 */
  supportsConnectionPrewarm: boolean;
  /* 是否支持思考探测 */
  supportsThinkingProbe: boolean;
  /* 凭据状态 */
  credential: ModelAccountCredentialView;
  /* 模型目录 */
  models: ModelAccountModelView[];
  /* 模型发现可用性 */
  discoveryStatus: 'ready' | 'skipped' | 'unsupported';
  /* 模型发现跳过原因 */
  discoveryReason?: string;
}

/* 列表响应 */
export interface ModelAccountListResponse {
  /* 是否成功 */
  success: boolean;
  /* 账户/目录视图 */
  providers?: ModelAccountView[];
  /* 错误信息 */
  error?: string;
}

/* 模型发现响应 */
export interface ModelAccountDiscoverResponse {
  /* 是否成功 */
  success: boolean;
  /* 结论 */
  status: 'ok' | 'skipped' | 'failed';
  /* 发现的模型 */
  models?: ModelAccountModelView[];
  /* 实际端点 */
  baseUrl?: string;
  /* 跳过原因 */
  reason?: string;
  /* 面向用户的说明 */
  message?: string;
  /* 错误信息 */
  error?: string;
}

/* 登录入口响应 */
export interface ModelAccountLoginResponse {
  /* 是否成功 */
  success: boolean;
  /* 凭据已存在 */
  alreadyConfigured?: boolean;
  /* 直接跳过 */
  skipped?: boolean;
  /* 原因码 */
  reason?: string;
  /* 面向用户的说明 */
  message?: string;
  /* 错误信息 */
  error?: string;
}

/* 登出响应 */
export interface ModelAccountLogoutResponse {
  /* 是否成功 */
  success: boolean;
  /* 本地凭据是否已移除 */
  removed?: boolean;
  /* 上游撤销失败信息（失败不阻止本地移除） */
  signOutError?: string;
  /* 原因码 */
  reason?: string;
  /* 面向用户的说明 */
  message?: string;
  /* 错误信息 */
  error?: string;
}

/* 请求参数 */
export interface ModelAccountParams {
  /* 动作 */
  action: 'list' | 'discover' | 'login' | 'logout';
  /* Provider 标识 */
  providerId?: string;
  /* 显式 API Key（不持久化） */
  apiKey?: string;
  /* 端点覆盖 */
  baseUrl?: string;
}

/* 账户/目录列表（挂载自动拉取） */
export const useModelAccountList = () =>
  useRequest<ModelAccountListResponse, ModelAccountParams>({
    url: NodeIPCServerUrl.AiModelAccount,
    method: 'post',
    data: { action: 'list' },
  });

/* 模型发现（手动触发） */
export const useModelAccountDiscover = () =>
  useRequest<ModelAccountDiscoverResponse, ModelAccountParams>(
    { url: NodeIPCServerUrl.AiModelAccount, method: 'post' },
    { manual: true },
  );

/* 登录入口（手动触发；浏览器回调最长 5 分钟，超时不低于 330s 防止请求被提前掐断） */
export const useModelAccountLogin = () =>
  useRequest<ModelAccountLoginResponse, ModelAccountParams>(
    {
      url: NodeIPCServerUrl.AiModelAccount,
      method: 'post',
      timeout: 330_000,
    },
    { manual: true },
  );

/* 登出入口（手动触发） */
export const useModelAccountLogout = () =>
  useRequest<ModelAccountLogoutResponse, ModelAccountParams>(
    { url: NodeIPCServerUrl.AiModelAccount, method: 'post' },
    { manual: true },
  );
