// info 本地模型网关状态与操作 hook：列表轮询、增删改、启停

import { useCallback, useEffect, useRef, useState } from 'react';

import type {
  LocalModelGatewayCreateInput,
  LocalModelGatewayListPayload,
  LocalModelGatewayUpdateInput,
  LocalModelGatewayView,
} from '../../../../../../../../../../shared/ide/localModelGateway';
import {
  useLocalModelGatewayCreate,
  useLocalModelGatewayList,
  useLocalModelGatewayRemove,
  useLocalModelGatewayStart,
  useLocalModelGatewayStop,
  useLocalModelGatewayUpdate,
  type LocalModelGatewayEnvelope,
} from './localGatewayApi';

// info 列表轮询间隔（状态同步）
const POLL_INTERVAL_MS = 3000;

// info 错误文本提取
function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// info 校验响应信封
function unwrapEnvelope<T>(envelope: LocalModelGatewayEnvelope<T> | undefined): T {
  if (!envelope?.success || envelope.data === undefined) {
    throw new Error(envelope?.error || 'Local gateway request failed');
  }
  return envelope.data;
}

// info 本地模型网关操作 hook
export function useLocalModelGateways() {
  const [, fetchList] = useLocalModelGatewayList();
  const [, fetchCreate] = useLocalModelGatewayCreate();
  const [, fetchUpdate] = useLocalModelGatewayUpdate();
  const [, fetchRemove] = useLocalModelGatewayRemove();
  const [, fetchStart] = useLocalModelGatewayStart();
  const [, fetchStop] = useLocalModelGatewayStop();

  // info 当前列表快照
  const [snapshot, setSnapshot] = useState<LocalModelGatewayListPayload>({
    gateways: [],
    availableHosts: [],
  });
  // info 首次加载标记
  const [loading, setLoading] = useState(true);
  // info 新增/编辑提交中
  const [saving, setSaving] = useState(false);
  // info 正在执行启停/删除的网关 id
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(new Set());
  // info 最近一次错误
  const [error, setError] = useState<string | undefined>(undefined);
  // info 手动刷新中
  const [refreshing, setRefreshing] = useState(false);

  // info 拉取列表
  const refresh = useCallback(async () => {
    try {
      const response = await fetchList({ data: {} });
      const payload = unwrapEnvelope(response.data);
      setSnapshot(payload);
      setError(undefined);
    } catch (refreshError) {
      setError(toErrorMessage(refreshError));
    } finally {
      setLoading(false);
    }
  }, [fetchList]);

  // info 稳定引用，供轮询与操作复用
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  // info 首次加载 + 周期轮询
  useEffect(() => {
    void refreshRef.current();
    const timer = window.setInterval(() => {
      void refreshRef.current();
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, []);

  // info 手动刷新（带加载反馈）
  const manualRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refreshRef.current();
    } finally {
      setRefreshing(false);
    }
  }, []);

  // info 登记/移除网关忙碌标记
  const markPending = useCallback((id: string, pending: boolean) => {
    setPendingIds((prev) => {
      const next = new Set(prev);
      if (pending) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  // info 创建网关
  const createGateway = useCallback(
    async (input: LocalModelGatewayCreateInput): Promise<boolean> => {
      setSaving(true);
      try {
        const response = await fetchCreate({ data: input });
        unwrapEnvelope(response.data);
        await refreshRef.current();
        return true;
      } catch (createError) {
        setError(toErrorMessage(createError));
        return false;
      } finally {
        setSaving(false);
      }
    },
    [fetchCreate],
  );

  // info 更新网关
  const updateGateway = useCallback(
    async (input: LocalModelGatewayUpdateInput): Promise<boolean> => {
      setSaving(true);
      markPending(input.id, true);
      try {
        const response = await fetchUpdate({ data: input });
        unwrapEnvelope(response.data);
        await refreshRef.current();
        return true;
      } catch (updateError) {
        setError(toErrorMessage(updateError));
        return false;
      } finally {
        setSaving(false);
        markPending(input.id, false);
      }
    },
    [fetchUpdate, markPending],
  );

  // info 删除网关
  const removeGateway = useCallback(
    async (id: string) => {
      markPending(id, true);
      try {
        const response = await fetchRemove({ data: { id } });
        unwrapEnvelope(response.data);
        await refreshRef.current();
      } catch (removeError) {
        setError(toErrorMessage(removeError));
      } finally {
        markPending(id, false);
      }
    },
    [fetchRemove, markPending],
  );

  // info 启动网关
  const startGateway = useCallback(
    async (id: string) => {
      markPending(id, true);
      try {
        const response = await fetchStart({ data: { id } });
        unwrapEnvelope(response.data);
        await refreshRef.current();
      } catch (startError) {
        setError(toErrorMessage(startError));
      } finally {
        markPending(id, false);
      }
    },
    [fetchStart, markPending],
  );

  // info 停止网关
  const stopGateway = useCallback(
    async (id: string) => {
      markPending(id, true);
      try {
        const response = await fetchStop({ data: { id } });
        unwrapEnvelope(response.data);
        await refreshRef.current();
      } catch (stopError) {
        setError(toErrorMessage(stopError));
      } finally {
        markPending(id, false);
      }
    },
    [fetchStop, markPending],
  );

  return {
    gateways: snapshot.gateways,
    availableHosts: snapshot.availableHosts,
    loading,
    saving,
    pendingIds,
    error,
    refreshing,
    refresh,
    manualRefresh,
    createGateway,
    updateGateway,
    removeGateway,
    startGateway,
    stopGateway,
  };
}

// info hook 返回类型
export type UseLocalModelGatewaysResult = ReturnType<typeof useLocalModelGateways>;

// info 单网关视图类型别名
export type LocalModelGatewayItem = LocalModelGatewayView;
