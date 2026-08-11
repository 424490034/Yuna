/**
 * Provider API Hooks
 * 所有 Provider 相关的 API 请求通过 useRequest hooks 定义
 * 组件层通过调用这些 hooks 发起请求，再通过 store setter 更新状态
 */
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';
import type {
  ProviderAccount,
  ProviderVendorInfo,
  ProviderWithKeyInfo,
} from '../lib/providers';

/* Upsert 响应 */
interface UpsertResponse {
  success: boolean;
  error?: string;
}

/* 默认账户响应 */
interface DefaultAccountResponse {
  accountId: string | null;
}

/* Provider 快照接口响应 */
interface ProviderSnapshotResponse {
  success: boolean;
  data?: {
    statuses?: ProviderWithKeyInfo[];
    accounts?: ProviderAccount[];
    vendors: ProviderVendorInfo[];
    defaultAccountId: string | null;
  };
  error?: string;
}

/* API Key 验证响应 */
interface ValidateResponse {
  valid: boolean;
  error?: string;
}

/* OAuth 操作请求参数 */
interface OAuthParams {
  action: 'start' | 'cancel' | 'submit';
  provider?: string;
  accountId?: string;
  label?: string;
  code?: string;
}

/* Upsert 请求参数 */
interface UpsertParams {
  config?: Record<string, unknown>;
  account?: ProviderAccount;
  providerId?: string;
  updates?: Record<string, unknown>;
  apiKey?: string;
  apiKeyOnly?: boolean;
}

/* 删除请求参数 */
interface DeleteParams {
  providerId: string;
  apiKeyOnly?: boolean;
}

/* 设置默认请求参数 */
interface SetDefaultParams {
  accountId: string;
}

/* 详情请求参数 */
interface DetailParams {
  providerId: string;
  action?: string;
}

/* 验证请求参数 */
interface ValidateParams {
  providerId: string;
  apiKey?: string;
  options?: {
    baseUrl?: string;
    apiProtocol?: ProviderAccount['apiProtocol'];
    modelId?: string;
  };
}

export type {
  UpsertResponse,
  DefaultAccountResponse,
  ValidateResponse,
  OAuthParams,
  UpsertParams,
  DeleteParams,
  SetDefaultParams,
  DetailParams,
  ValidateParams,
  ProviderSnapshotResponse,
};

/* 获取 Provider 列表（自动触发） */
export const useProviderList = () =>
  useRequest<ProviderWithKeyInfo[]>({
    url: NodeIPCServerUrl.OpenClawProvidersList,
    method: 'get',
  });

/* 获取供应商列表（自动触发） */
export const useProviderVendors = () =>
  useRequest<ProviderVendorInfo[]>({
    url: NodeIPCServerUrl.OpenClawProvidersVendors,
    method: 'get',
  });

/* 获取默认账户（自动触发） */
export const useProviderDefault = () =>
  useRequest<DefaultAccountResponse>({
    url: NodeIPCServerUrl.OpenClawProviderAccountsDefault,
    method: 'get',
  });

/* 获取 Provider 统一快照（手动触发） */
export const useProviderSnapshotApi = () =>
  useRequest<ProviderSnapshotResponse>(
    {
      url: NodeIPCServerUrl.OpenClawProviderSnapshot,
      method: 'get',
    },
    { manual: true },
  );

/* 创建/更新 Provider（手动触发） */
export const useProviderUpsert = () =>
  useRequest<UpsertResponse, UpsertParams>(
    { url: NodeIPCServerUrl.OpenClawProvidersUpsert, method: 'post' },
    { manual: true },
  );

/* 删除 Provider（手动触发） */
export const useProviderDelete = () =>
  useRequest<UpsertResponse, DeleteParams>(
    { url: NodeIPCServerUrl.OpenClawProvidersDel, method: 'post' },
    { manual: true },
  );

/* 验证 API Key（手动触发） */
export const useProviderValidate = () =>
  useRequest<ValidateResponse, ValidateParams>(
    { url: NodeIPCServerUrl.OpenClawProvidersValidate, method: 'post' },
    { manual: true },
  );

/* 获取 Provider 详情/API Key（手动触发） */
export const useProviderDetail = () =>
  useRequest<ProviderDetailResponse, DetailParams>(
    { url: NodeIPCServerUrl.OpenClawProvidersDetail, method: 'post' },
    { manual: true },
  );

/* 设置默认 Provider（手动触发） */
export const useProviderSetDefault = () =>
  useRequest<UpsertResponse, SetDefaultParams>(
    { url: NodeIPCServerUrl.OpenClawProviderAccountsDefault, method: 'put' },
    { manual: true },
  );

/* OAuth 操作（手动触发） */
export const useProviderOAuth = () =>
  useRequest<UpsertResponse, OAuthParams>(
    { url: NodeIPCServerUrl.OpenClawProvidersOAuth, method: 'post' },
    { manual: true },
  );

/* Provider 账户保存请求参数 */
interface AccountSaveParams {
  account?: ProviderAccount;
  apiKey?: string;
  action?: 'update';
  accountId?: string;
  updates?: Record<string, unknown>;
}

/* 创建/更新 Provider 账户（手动触发） */
export const useProviderAccountSave = () =>
  useRequest<UpsertResponse, AccountSaveParams>(
    { url: NodeIPCServerUrl.OpenClawProviderAccounts, method: 'post' },
    { manual: true },
  );

/* Provider 详情查询响应 */
interface ProviderDetailResponse {
  apiKey?: string | null;
  baseUrl?: string;
  model?: string;
  apiProtocol?: ProviderAccount['apiProtocol'];
}

/* Provider 详情查询请求参数 */
interface ProviderDetailQueryParams {
  providerId: string;
  action?: string;
}

export type {
  AccountSaveParams,
  ProviderDetailResponse,
  ProviderDetailQueryParams,
};
