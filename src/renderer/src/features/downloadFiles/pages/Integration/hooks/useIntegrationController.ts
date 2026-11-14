import { t } from '../../../i18n';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useRequest } from '../../../../../hooks/useRequest';
import { useMessage } from '../../../../../hooks/useMessage';
import {
  LOCAL_BRIDGE_HEADERS,
  TERMINAL_PAIR_STATUSES,
  readErrorText,
  type PairStatusBody,
  type RevokeBody,
} from './integrationRequest';
import { useIntegrationRefresh } from './useIntegrationRefresh';
import { NodeIPCServerUrl } from '../../../../../../../main/utils/nodeServer/consts/router';
import type {
  BridgePairStartResponse,
  BridgePairStatusResponse,
  BridgeRevokeResponse,
} from '../../../../../../../main/utils/downloadBridge/handlers';
import type {
  ClientsListResult,
  HealthCheckResult,
  PairStatusResult,
  TrustedClientInfo,
} from '../../../../../../../main/utils/downloadBridge/types';

/**
 * 扩展集成控制器
 * @returns 页面状态与操作
 */
export const useIntegrationController = () => {
  const messageApi = useMessage();
  const [healthResult, refetchHealth] = useRequest<HealthCheckResult, null>(
    {
      url: NodeIPCServerUrl.DownloadBridgeHealth,
      method: 'post',
      headers: LOCAL_BRIDGE_HEADERS,
      data: null,
    },
    { manual: true },
  );
  const [listResult, refetchList] = useRequest<ClientsListResult, null>(
    {
      url: NodeIPCServerUrl.DownloadBridgeClientsList,
      method: 'post',
      headers: LOCAL_BRIDGE_HEADERS,
      data: null,
    },
    { manual: true },
  );
  const [, pairStartFetch] = useRequest<BridgePairStartResponse, null>(
    {
      url: NodeIPCServerUrl.DownloadBridgePairStart,
      method: 'post',
      headers: LOCAL_BRIDGE_HEADERS,
      data: null,
    },
    { manual: true },
  );
  const [, pairStatusFetch] = useRequest<BridgePairStatusResponse, PairStatusBody>(
    {
      url: NodeIPCServerUrl.DownloadBridgePairStatus,
      method: 'post',
      headers: LOCAL_BRIDGE_HEADERS,
      data: {},
    },
    { manual: true },
  );
  const [, revokeFetch] = useRequest<BridgeRevokeResponse, RevokeBody>(
    {
      url: NodeIPCServerUrl.DownloadBridgeClientsRevoke,
      method: 'post',
      headers: LOCAL_BRIDGE_HEADERS,
      data: { clientId: '' },
    },
    { manual: true },
  );

  const [pair, setPair] = useState<PairStatusResult | null>(null);
  const [pairLoading, setPairLoading] = useState(false);
  const [pairActionLoading, setPairActionLoading] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<TrustedClientInfo | null>(null);
  const [revokeLoading, setRevokeLoading] = useState(false);
  const [hint, setHint] = useState<{ text: string; error: boolean } | null>(null);
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const pairStatusRef = useRef(pairStatusFetch);
  pairStatusRef.current = pairStatusFetch;
  const refetchHealthRef = useRef(refetchHealth);
  refetchHealthRef.current = refetchHealth;
  const refetchListRef = useRef(refetchList);
  refetchListRef.current = refetchList;

  /** 停止配对轮询 */
  const stopPolling = useCallback(() => {
    if (pollTimer.current) {
      clearInterval(pollTimer.current);
      pollTimer.current = null;
    }
  }, []);

  /** 刷新桥状态与客户端列表 */
  const refresh = useCallback(async () => {
    try {
      await Promise.all([refetchHealthRef.current(), refetchListRef.current()]);
    } catch (error) {
      setHint({ text: readErrorText(error), error: true });
    }
  }, []);

  /** 轮询配对状态 */
  const startPolling = useCallback(
    (pairId: string) => {
      stopPolling();
      pollTimer.current = setInterval(() => {
        void (async () => {
          try {
            const response = await pairStatusRef.current({ data: { pairId } });
            const next = response.data.pair;
            setPair(next);
            if (next && TERMINAL_PAIR_STATUSES.includes(next.status)) {
              stopPolling();
              await refresh();
            }
          } catch (error) {
            stopPolling();
            setHint({ text: readErrorText(error), error: true });
          }
        })();
      }, 1000);
    },
    [refresh, stopPolling],
  );

  /** 生成配对码 */
  const handleStartPair = useCallback(async () => {
    setPairLoading(true);
    setHint(null);
    try {
      const response = await pairStartFetch();
      setPair(response.data.pair);
      setHint({ text: t("Pairing code generated; enter it in the extension popup"), error: false });
      startPolling(response.data.pair.pairId);
      await refresh();
    } catch (error) {
      setHint({ text: readErrorText(error), error: true });
    } finally {
      setPairLoading(false);
    }
  }, [pairStartFetch, refresh, startPolling]);

  /** 确认或拒绝配对 */
  const handleDecision = useCallback(
    async (decision: 'approve' | 'deny') => {
      if (!pair?.pairId) {
        return;
      }
      setPairActionLoading(true);
      try {
        const response = await pairStatusRef.current({
          data: { pairId: pair.pairId, decision },
        });
        setPair(response.data.pair);
        if (decision === 'approve') {
          messageApi.success(t("Trusted the extension"));
        } else {
          messageApi.info(t("Rejected the extension"));
        }
        stopPolling();
        await refresh();
      } catch (error) {
        const text = readErrorText(error);
        setHint({ text, error: true });
        messageApi.error(text);
      } finally {
        setPairActionLoading(false);
      }
    },
    [messageApi, pair?.pairId, refresh, stopPolling],
  );

  /** 确认撤销 */
  const handleConfirmRevoke = useCallback(async () => {
    if (!revokeTarget) {
      return;
    }
    setRevokeLoading(true);
    try {
      const response = await revokeFetch({
        data: { clientId: revokeTarget.id },
      });
      if (!response.data.ok) {
        throw new Error(t("The client does not exist or was revoked"));
      }
      messageApi.success(t("Revoked the extension"));
      setRevokeTarget(null);
      setPair(null);
      await refresh();
    } catch (error) {
      const text = readErrorText(error);
      setHint({ text, error: true });
      messageApi.error(text);
    } finally {
      setRevokeLoading(false);
    }
  }, [messageApi, refresh, revokeFetch, revokeTarget]);

  useIntegrationRefresh(refresh, stopPolling);

  const clients = useMemo(
    () => listResult.data?.clients ?? [],
    [listResult.data],
  );
  const health = useMemo(
    () => healthResult.data ?? listResult.data?.bridge ?? null,
    [healthResult.data, listResult.data],
  );

  return {
    health,
    clients,
    loading: healthResult.loading || listResult.loading,
    pair,
    pairLoading,
    pairActionLoading,
    revokeTarget,
    revokeLoading,
    message: hint?.text ?? null,
    messageError: hint?.error ?? false,
    refresh: () => {
      void refresh();
    },
    startPair: () => {
      void handleStartPair();
    },
    approve: () => {
      void handleDecision('approve');
    },
    deny: () => {
      void handleDecision('deny');
    },
    requestRevoke: setRevokeTarget,
    cancelRevoke: () => setRevokeTarget(null),
    confirmRevoke: () => {
      void handleConfirmRevoke();
    },
  };
};
