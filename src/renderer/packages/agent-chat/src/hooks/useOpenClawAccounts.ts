/**
 * OpenClaw 平台账户管理 hook
 *
 * 经 IDE axios 实例调用 nodeServer openclaw 账户路由（与主应用模型页同一数据源）：
 * - providers/list → 账户列表（含 hasKey/keyMasked，编辑表单预填与凭证状态展示）
 * - providers/vendors → 预设清单（与主进程注册表同口径，IDE 侧动态渲染）
 * - providers/upsert / del / validate、provider-accounts/default → 增删改/验证/设默认
 * 端点不可达时静默退化为空列表（功能不中断，仅平台分组不可用）。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { axiosInstance } from '../vendor/renderer/packages/ide/src/config/setupAxios';

/** 平台账户列表项（ProviderWithKeyInfo 宽松形状） */
export interface OpenClawAccountItem {
  /** 账户 id（内置=openclaw key 如 zai；UI 创建=uuid 形态） */
  id?: string;
  /** 显示名称 */
  name?: string;
  /** vendor 标识（zai/anthropic/custom 等；与 id 可能不同） */
  type?: string;
  baseUrl?: string;
  apiProtocol?: string;
  /** 主模型 id */
  model?: string;
  /** 多模型列表 */
  fallbackModels?: string[];
  /** 账户元数据（enableVision/customModels 等，更新时透传防丢失） */
  metadata?: Record<string, unknown>;
  enabled?: boolean;
  /** 是否已配置密钥 */
  hasKey?: boolean;
  /** 掩码密钥（编辑表单展示） */
  keyMasked?: string | null;
}

/** 平台预设清单项（主进程 vendors 注册表宽松形状） */
export interface OpenClawVendorItem {
  id: string;
  name: string;
  icon?: string;
  placeholder?: string;
  requiresApiKey?: boolean;
  defaultBaseUrl?: string;
  /** 请求协议（由共享注册表补齐，模型发现用） */
  apiProtocol?: string;
  showBaseUrl?: boolean;
  showModelId?: boolean;
  showModelIdInDevModeOnly?: boolean;
  modelIdPlaceholder?: string;
  defaultModelId?: string;
  apiKeyUrl?: string;
  supportedAuthModes?: string[];
  defaultAuthMode?: string;
  supportsMultipleAccounts?: boolean;
}

/** 账户创建载荷（ProviderAccount 宽松形状） */
export interface OpenClawAccountPayload {
  id: string;
  vendorId: string;
  label: string;
  authMode: string;
  baseUrl?: string;
  apiProtocol?: string;
  model?: string;
  fallbackModels?: string[];
  metadata?: Record<string, unknown>;
  enabled: boolean;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

/** 通用操作结果 */
export interface OpenClawActionResult {
  ok: boolean;
  error?: string;
  accountId?: string;
}

/** hook 返回形状 */
export interface UseOpenClawAccountsResult {
  accounts: OpenClawAccountItem[];
  vendors: OpenClawVendorItem[];
  defaultAccountId: string | null;
  loading: boolean;
  refresh: () => Promise<void>;
  createAccount: (account: OpenClawAccountPayload, apiKey?: string) => Promise<OpenClawActionResult>;
  updateAccount: (
    providerId: string,
    updates: Partial<OpenClawAccountPayload>,
    apiKey?: string,
  ) => Promise<OpenClawActionResult>;
  deleteAccount: (providerId: string) => Promise<OpenClawActionResult>;
  validateKey: (params: {
    providerId: string;
    apiKey?: string;
    baseUrl?: string;
    apiProtocol?: string;
    modelId?: string;
  }) => Promise<{ valid: boolean; error?: string }>;
  setDefaultAccount: (accountId: string) => Promise<OpenClawActionResult>;
}

/** 平台账户默认账户响应 */
interface OpenClawDefaultResponse {
  accountId?: string | null;
  success?: boolean;
  error?: string;
}

/** 规范化数组字段（端点不可达/形状漂移时兜底） */
function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export function useOpenClawAccounts(): UseOpenClawAccountsResult {
  const [accounts, setAccounts] = useState<OpenClawAccountItem[]>([]);
  const [vendors, setVendors] = useState<OpenClawVendorItem[]>([]);
  const [defaultAccountId, setDefaultAccountId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  /** 防重复拉取标记（挂载后仅自动请求一次） */
  const fetchedRef = useRef(false);

  /** 拉取账户/预设/默认账户快照（失败静默退化） */
  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [accountRes, vendorRes, defaultRes] = await Promise.all([
        axiosInstance.get('/openclaw/providers/list'),
        axiosInstance.get('/openclaw/providers/vendors'),
        axiosInstance.get('/openclaw/provider-accounts/default'),
      ]);
      setAccounts(asArray<OpenClawAccountItem>(accountRes?.data));
      setVendors(asArray<OpenClawVendorItem>(vendorRes?.data));
      const defaultBody = (defaultRes?.data ?? {}) as OpenClawDefaultResponse;
      setDefaultAccountId(typeof defaultBody.accountId === 'string' ? defaultBody.accountId : null);
    } catch {
      // info 静默退化：平台端点不可达时保留空列表，功能不中断
      setAccounts((current) => current);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (fetchedRef.current) {
      return;
    }
    fetchedRef.current = true;
    void refresh();
  }, [refresh]);

  /** 创建平台账户（POST /openclaw/providers/upsert，account + apiKey） */
  const createAccount = useCallback(
    async (account: OpenClawAccountPayload, apiKey?: string): Promise<OpenClawActionResult> => {
      try {
        const res = await axiosInstance.post('/openclaw/providers/upsert', {
          account,
          apiKey: apiKey?.trim() || undefined,
        });
        const body = (res?.data ?? {}) as { success?: boolean; error?: string };
        if (!body.success) {
          return { ok: false, error: body.error || '创建失败' };
        }
        await refresh();
        return { ok: true, accountId: account.id };
      } catch (err) {
        return { ok: false, error: String(err) };
      }
    },
    [refresh],
  );

  /** 更新平台账户（POST /openclaw/providers/upsert，providerId + updates） */
  const updateAccount = useCallback(
    async (
      providerId: string,
      updates: Partial<OpenClawAccountPayload>,
      apiKey?: string,
    ): Promise<OpenClawActionResult> => {
      try {
        const res = await axiosInstance.post('/openclaw/providers/upsert', {
          providerId,
          updates,
          apiKey: apiKey?.trim() || undefined,
        });
        const body = (res?.data ?? {}) as { success?: boolean; error?: string };
        if (!body.success) {
          return { ok: false, error: body.error || '更新失败' };
        }
        await refresh();
        return { ok: true, accountId: providerId };
      } catch (err) {
        return { ok: false, error: String(err) };
      }
    },
    [refresh],
  );

  /** 删除平台账户（POST /openclaw/providers/del） */
  const deleteAccount = useCallback(
    async (providerId: string): Promise<OpenClawActionResult> => {
      try {
        const res = await axiosInstance.post('/openclaw/providers/del', { providerId });
        const body = (res?.data ?? {}) as { success?: boolean; error?: string };
        if (!body.success) {
          return { ok: false, error: body.error || '删除失败' };
        }
        await refresh();
        return { ok: true, accountId: providerId };
      } catch (err) {
        return { ok: false, error: String(err) };
      }
    },
    [refresh],
  );

  /** 验证 API Key（POST /openclaw/providers/validate） */
  const validateKey = useCallback(
    async (params: {
      providerId: string;
      apiKey?: string;
      baseUrl?: string;
      apiProtocol?: string;
      modelId?: string;
    }): Promise<{ valid: boolean; error?: string }> => {
      try {
        const res = await axiosInstance.post('/openclaw/providers/validate', {
          providerId: params.providerId,
          apiKey: params.apiKey,
          options: {
            ...(params.baseUrl ? { baseUrl: params.baseUrl } : {}),
            ...(params.apiProtocol ? { apiProtocol: params.apiProtocol } : {}),
            ...(params.modelId ? { modelId: params.modelId } : {}),
          },
        });
        const body = (res?.data ?? {}) as { valid?: boolean; error?: string };
        return { valid: body.valid === true, error: body.error };
      } catch (err) {
        return { valid: false, error: String(err) };
      }
    },
    [],
  );

  /** 设为平台默认账户（PUT /openclaw/provider-accounts/default） */
  const setDefaultAccount = useCallback(
    async (accountId: string): Promise<OpenClawActionResult> => {
      try {
        const res = await axiosInstance.put('/openclaw/provider-accounts/default', { accountId });
        const body = (res?.data ?? {}) as { success?: boolean; error?: string };
        if (!body.success) {
          return { ok: false, error: body.error || '设置默认失败' };
        }
        setDefaultAccountId(accountId);
        await refresh();
        return { ok: true, accountId };
      } catch (err) {
        return { ok: false, error: String(err) };
      }
    },
    [refresh],
  );

  return {
    accounts,
    vendors,
    defaultAccountId,
    loading,
    refresh,
    createAccount,
    updateAccount,
    deleteAccount,
    validateKey,
    setDefaultAccount,
  };
}
