// info 供应商账户快照 hook（替代主渲染 zustand store，直接读取 nodeServer 快照）
import { useCallback, useEffect, useRef, useState } from 'react';
import { axiosInstance } from '../../vendor/renderer/packages/ide/src/config/setupAxios';
import { NodeIPCServerUrl } from '../../vendor/renderer/packages/ide/src/consts/request';
import type { OpenClawProviderSnapshotResponse } from '../../types/codeCli';
import type { ProviderAccount } from '../../types/codeCli';
import { deepEqualJson } from './store/codeCliStable';

/** 供应商账户快照 hook（挂载即拉取；失败置空不抛出；卸载安全） */
export function useOpenClawProviderAccounts(): {
  accounts: ProviderAccount[];
  loading: boolean;
  refresh: () => Promise<void>;
} {
  // info 账户状态
  const [accounts, setAccounts] = useState<ProviderAccount[]>([]);
  // info 加载态
  const [loading, setLoading] = useState(false);
  // info 卸载标记（异步回包后禁止再写状态）
  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);

  /** 拉取供应商快照并写入状态 */
  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axiosInstance.get<OpenClawProviderSnapshotResponse>(
        NodeIPCServerUrl.OpenClawProviderSnapshot,
      );
      if (mountedRef.current) {
        const next = res.data?.data?.accounts ?? [];
        setAccounts((prev) => (deepEqualJson(prev, next) ? prev : next));
      }
    } catch {
      // info 拉取失败静默置空，不向调用方抛出
      if (mountedRef.current) setAccounts((prev) => (prev.length === 0 ? prev : []));
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  // info 挂载即拉取
  useEffect(() => { void refresh(); }, [refresh]);

  return { accounts, loading, refresh };
}

