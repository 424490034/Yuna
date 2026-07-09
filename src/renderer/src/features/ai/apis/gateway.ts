/**
 * API 网关管理 API Hooks
 * 基于 useRequest 封装的网关相关请求 hooks
 */
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

/* API Key 信息 */
export type ApiKeyInfo = {
  keyId: string;
  name: string;
  rateLimitPerMinute: number;
  createdAt: number;
  expiresAt?: number;
  revoked: boolean;
  lastUsedAt?: number;
};

/* API Key 列表响应 */
export type ApiKeyListResponse = {
  success: boolean;
  keys: ApiKeyInfo[];
  error?: string;
};

/* API Key 创建参数 */
export type ApiKeyCreateParams = {
  name: string;
  rateLimitPerMinute: number;
  expiresAt?: number;
};

/* API Key 创建结果 */
export type ApiKeyCreateResult = {
  keyId: string;
  rawKey: string;
  name: string;
};

/* API Key 创建响应 */
export type ApiKeyCreateResponse = {
  success: boolean;
  result?: ApiKeyCreateResult;
  error?: string;
};

/* API Key 吊销参数 */
export type ApiKeyRevokeParams = {
  keyId: string;
};

/* 模型别名 */
export type ModelAlias = {
  externalModel: string;
  provider: string;
  modelId: string;
  displayName?: string;
  enabled: boolean;
};

/* 模型别名列表响应 */
export type ModelAliasListResponse = {
  success: boolean;
  aliases: ModelAlias[];
  error?: string;
};

/* 模型别名保存参数 */
export type ModelAliasUpsertParams = {
  externalModel: string;
  provider: string;
  modelId: string;
  displayName?: string;
  enabled: boolean;
};

/* 模型别名删除参数 */
export type ModelAliasDeleteParams = {
  externalModel: string;
};

/* 用量查询参数 */
export type UsageQueryParams = {
  keyId?: string;
  model?: string;
  start: number;
  end: number;
};

/* 用量汇总 */
export type UsageSummary = {
  totalRequests: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalTokens: number;
};

/* 用量查询响应 */
export type UsageQueryResponse = {
  success: boolean;
  summary?: UsageSummary;
  error?: string;
};

/* 通用操作响应 */
export type GatewayOpResponse = {
  success: boolean;
  error?: string;
};

/* 获取 API Key 列表（手动触发） */
export const useApiKeyList = () =>
  useRequest<ApiKeyListResponse>({
    url: NodeIPCServerUrl.GatewayApiKeyList,
    method: 'get',
  }, { manual: true });

/* 创建 API Key（手动触发） */
export const useApiKeyCreate = () =>
  useRequest<ApiKeyCreateResponse, ApiKeyCreateParams>({
    url: NodeIPCServerUrl.GatewayApiKeyCreate,
    method: 'post',
  }, { manual: true });

/* 吊销 API Key（手动触发） */
export const useApiKeyRevoke = () =>
  useRequest<GatewayOpResponse, ApiKeyRevokeParams>({
    url: NodeIPCServerUrl.GatewayApiKeyRevoke,
    method: 'post',
  }, { manual: true });

/* 获取模型别名列表（手动触发） */
export const useModelAliasList = () =>
  useRequest<ModelAliasListResponse>({
    url: NodeIPCServerUrl.GatewayModelAliasList,
    method: 'get',
  }, { manual: true });

/* 保存模型别名（手动触发） */
export const useModelAliasUpsert = () =>
  useRequest<GatewayOpResponse, ModelAliasUpsertParams>({
    url: NodeIPCServerUrl.GatewayModelAliasUpsert,
    method: 'post',
  }, { manual: true });

/* 删除模型别名（手动触发） */
export const useModelAliasDelete = () =>
  useRequest<GatewayOpResponse, ModelAliasDeleteParams>({
    url: NodeIPCServerUrl.GatewayModelAliasDelete,
    method: 'post',
  }, { manual: true });

/* 查询用量统计（手动触发） */
export const useUsageQuery = () =>
  useRequest<UsageQueryResponse, UsageQueryParams>({
    url: NodeIPCServerUrl.GatewayUsageQuery,
    method: 'post',
  }, { manual: true });