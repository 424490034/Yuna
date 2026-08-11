/**
 * Provider 状态管理 Store
 * 仅管理状态（loading, error, data），不直接发请求
 * 所有 API 请求通过 useRequest hooks 在组件层发起
 *
 * 例外：Chat 页面（ChatInput）需要直接刷新 Provider 快照以构造模型选项，
 * 因此额外暴露 `refreshProviderSnapshot`，内部走 nodeServer HTTP 路由。
 */
import { create } from 'zustand';
import type {
  ProviderAccount,
  ProviderVendorInfo,
  ProviderWithKeyInfo,
} from '../lib/providers';
import type { ProviderSnapshot } from '../lib/provider-accounts';
import { NodeIPCServerUrl } from '../../../consts/request';
import { axiosInstance } from '../../../../setupAxios';

export type {
  ProviderAccount,
  ProviderConfig,
  ProviderVendorInfo,
  ProviderWithKeyInfo,
} from '../lib/providers';
export type { ProviderSnapshot } from '../lib/provider-accounts';

/* Provider 状态接口 */
interface ProviderState {
  /* Provider 列表（含 Key 信息） */
  statuses: ProviderWithKeyInfo[];
  /* Provider 账户列表 */
  accounts: ProviderAccount[];
  /* 供应商信息列表 */
  vendors: ProviderVendorInfo[];
  /* 默认账户 ID */
  defaultAccountId: string | null;
  /* 加载状态 */
  loading: boolean;
  /* 错误信息 */
  error: string | null;

  /* 设置 Provider 快照数据 */
  setProviderSnapshot: (snapshot: ProviderSnapshot) => void;
  /* 设置加载状态 */
  setLoading: (loading: boolean) => void;
  /* 设置错误信息 */
  setError: (error: string | null) => void;
  /* 更新列表中的 Provider 数据 */
  updateProviderInList: (providerId: string, updates: Partial<ProviderWithKeyInfo>) => void;
  /* 从列表中移除 Provider */
  removeProvider: (providerId: string) => void;
  /* 设置默认账户 ID */
  setDefaultAccountId: (accountId: string) => void;
  /* 重置所有状态 */
  reset: () => void;
  /*
   * 主动拉取 Provider 统一快照并写入 store（供 Chat 页面无 hook 绑定时使用）。
   * 返回当前快照，失败时写入 error 并 rethrow。
   */
  refreshProviderSnapshot: () => Promise<ProviderSnapshot>;
}

/* 初始状态 */
const initialState = {
  statuses: [],
  accounts: [],
  vendors: [],
  defaultAccountId: null,
  loading: false,
  error: null,
};

export const useProviderStore = create<ProviderState>((set) => ({
  ...initialState,

  /* 设置 Provider 快照数据 */
  setProviderSnapshot: (snapshot) => {
    set({
      statuses: snapshot.statuses ?? [],
      accounts: snapshot.accounts ?? [],
      vendors: snapshot.vendors ?? [],
      defaultAccountId: snapshot.defaultAccountId ?? null,
      loading: false,
      error: null,
    });
  },

  /* 设置加载状态 */
  setLoading: (loading) => {
    set({ loading });
  },

  /* 设置错误信息 */
  setError: (error) => {
    set({ error, loading: false });
  },

  /* 更新列表中的 Provider 数据 */
  updateProviderInList: (providerId, updates) => {
    set((state) => ({
      statuses: state.statuses.map((p) =>
        p.id === providerId ? { ...p, ...updates } : p,
      ),
      accounts: state.accounts.map((a) =>
        a.id === providerId ? { ...a, ...updates } : a,
      ),
    }));
  },

  /* 从列表中移除 Provider */
  removeProvider: (providerId) => {
    set((state) => ({
      statuses: state.statuses.filter((p) => p.id !== providerId),
      accounts: state.accounts.filter((a) => a.id !== providerId),
    }));
  },

  /* 设置默认账户 ID */
  setDefaultAccountId: (accountId) => {
    set({ defaultAccountId: accountId });
  },

  /* 重置所有状态 */
  reset: () => {
    set(initialState);
  },

  /*
   * 主动拉取 Provider 统一快照（走 nodeServer
   * `/openclaw/provider-accounts/snapshot` GET），成功后通过 setProviderSnapshot
   * 写入。失败时 setError 并 rethrow。
   */
  refreshProviderSnapshot: async () => {
    set({ loading: true, error: null });
    try {
      const response = await axiosInstance.get<{
        success: boolean;
        error?: string;
        data?: {
          statuses?: ProviderWithKeyInfo[];
          accounts?: ProviderAccount[];
          vendors: ProviderVendorInfo[];
          defaultAccountId: string | null;
        };
      }>(NodeIPCServerUrl.OpenClawProviderSnapshot);
      const payload = response.data;
      if (payload?.success && payload.data) {
        const snapshot: ProviderSnapshot = {
          accounts: payload.data.accounts ?? [],
          statuses: payload.data.statuses ?? [],
          vendors: payload.data.vendors ?? [],
          defaultAccountId: payload.data.defaultAccountId ?? null,
        };
        set({
          statuses: snapshot.statuses,
          accounts: snapshot.accounts,
          vendors: snapshot.vendors,
          defaultAccountId: snapshot.defaultAccountId,
          loading: false,
          error: null,
        });
        return snapshot;
      }
      const message = payload?.error || '拉取 Provider 快照失败';
      set({ loading: false, error: message });
      throw new Error(message);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ loading: false, error: message });
      throw err;
    }
  },
}));
