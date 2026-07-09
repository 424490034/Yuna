/**
 * useProviderSnapshot Hook
 * 优先使用 Provider 统一快照接口，并在路由不可用时回退到旧三接口组合
 */
import { useCallback } from 'react';
import { useProviderStore } from '../stores/providers';
import {
  buildProviderSnapshot,
  type ProviderSnapshot,
} from '../lib/provider-accounts';
import {
  useProviderList,
  useProviderVendors,
  useProviderDefault,
  useProviderSnapshotApi,
} from '../apis/provider';
import type { ProviderAccount, ProviderWithKeyInfo } from '../lib/providers';
import type { DefaultAccountResponse } from '../apis/provider';
import type { ProviderVendorInfo } from '../lib/providers';

/* Provider 快照 Hook 返回值 */
interface UseProviderSnapshotReturn {
  /* 刷新 Provider 快照数据并返回快照 */
  refreshSnapshot: () => Promise<ProviderSnapshot>;
  /* 列表请求加载状态 */
  loading: boolean;
}

/* 从统一接口结果构建快照 */
function buildSnapshotFromUnifiedResponse(
  accounts: ProviderAccount[],
  statuses: ProviderWithKeyInfo[],
  vendors: ProviderVendorInfo[],
  defaultAccountId: string | null,
): ProviderSnapshot {
  return {
    accounts,
    statuses,
    vendors,
    defaultAccountId,
  };
}

/* Provider 快照 Hook */
export function useProviderSnapshot(): UseProviderSnapshotReturn {
  /* 统一快照请求 */
  const [snapshotRes, snapshotFetch] = useProviderSnapshotApi();
  /* 列表请求 */
  const [listRes, listFetch] = useProviderList();
  /* 供应商请求 */
  const [vendorsRes, vendorsFetch] = useProviderVendors();
  /* 默认账户请求 */
  const [defaultRes, defaultFetch] = useProviderDefault();

  const setProviderSnapshot = useProviderStore(
    (state) => state.setProviderSnapshot,
  );
  const setLoading = useProviderStore((state) => state.setLoading);
  const setError = useProviderStore((state) => state.setError);

  /* 刷新快照数据 */
  const refreshSnapshot = useCallback(async (): Promise<ProviderSnapshot> => {
    setLoading(true);
    try {
      const snapshotResult = await snapshotFetch();
      if (snapshotResult.data?.success && snapshotResult.data.data) {
        const snapshotData = snapshotResult.data.data;
        const statuses = snapshotData.statuses ?? [];
        const snapshot = buildSnapshotFromUnifiedResponse(
          snapshotData.accounts ?? buildProviderSnapshot(statuses, [], null).accounts,
          statuses,
          snapshotData.vendors,
          snapshotData.defaultAccountId,
        );
        setProviderSnapshot(snapshot);
        return snapshot;
      }
    } catch {
      /* 统一快照接口不可用时回退到旧三接口 */
    }

    try {
      const [listResult, vendorsResult, defaultResult] = await Promise.all([
        listFetch(),
        vendorsFetch(),
        defaultFetch(),
      ]);

      const statuses: ProviderWithKeyInfo[] = listResult?.data ?? [];
      const vendors: ProviderVendorInfo[] = vendorsResult?.data ?? [];
      const defaultAccountId: string | null =
        (defaultResult?.data as DefaultAccountResponse | undefined)
          ?.accountId ?? null;

      const snapshot = buildProviderSnapshot(
        statuses,
        vendors,
        defaultAccountId,
      );
      setProviderSnapshot(snapshot);
      return snapshot;
    } catch (err) {
      setError(String(err));
      throw err;
    }
  }, [
    snapshotFetch,
    listFetch,
    vendorsFetch,
    defaultFetch,
    setProviderSnapshot,
    setLoading,
    setError,
  ]);

  /* 综合加载状态 */
  const loading =
    snapshotRes.loading ||
    listRes.loading ||
    vendorsRes.loading ||
    defaultRes.loading;

  return { refreshSnapshot, loading };
}
