// info 渠道数据源 Hook：bots.integrations 列表、运行状态、Agent 与事件刷新
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { AgentSummary, ChannelAccountGroup } from '../../../apis/channel';
import {
  groupBotIntegrations,
  mapBotAgents,
  readBotIntegrations,
  toBotStatusItems,
} from '../utils/botChannelSource';
import type {
  BotIntegrationConfig,
  BotStatusMap,
  BotStatusOverride,
} from '../utils/botChannelSource';
import {
  fetchBotAgents,
  fetchBotChannelStatuses,
  fetchBotIntegrations,
  resolveChannelsShell,
} from '../utils/botChannelClient';

// info 数据源返回
export interface ChannelSourceState {
  channels: ChannelAccountGroup[];
  agents: AgentSummary[];
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  integrationsRef: MutableRefObject<BotIntegrationConfig[]>;
  statusOverridesRef: MutableRefObject<BotStatusOverride>;
  mutatingRef: MutableRefObject<number>;
  setIntegrations: Dispatch<SetStateAction<BotIntegrationConfig[]>>;
  setStatusOverrides: Dispatch<SetStateAction<BotStatusOverride>>;
  setError: Dispatch<SetStateAction<string | null>>;
  load: () => Promise<void>;
}

// info 空集成列表常量
const EMPTY_INTEGRATIONS: BotIntegrationConfig[] = [];

// info 归一错误文案
export function readErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * 渠道数据源 Hook
 * 列表/状态/Agent 读 settings，订阅宿主 IPC 与设置广播
 */
export function useChannelSource(): ChannelSourceState {
  /* bots 集成列表 */
  const [integrations, setIntegrations] = useState<BotIntegrationConfig[]>(EMPTY_INTEGRATIONS);
  /* 运行状态映射 */
  const [statuses, setStatuses] = useState<BotStatusMap>({});
  /* 本地乐观状态覆盖 */
  const [statusOverrides, setStatusOverrides] = useState<BotStatusOverride>({});
  /* 可绑定 Agent */
  const [agents, setAgents] = useState<AgentSummary[]>([]);
  /* 首次加载态 */
  const [loading, setLoading] = useState(true);
  /* 刷新态 */
  const [refreshing, setRefreshing] = useState(false);
  /* 读取错误 */
  const [error, setError] = useState<string | null>(null);
  /* 集成列表/覆盖/加载序号/变更计数 ref */
  const integrationsRef = useRef(integrations);
  integrationsRef.current = integrations;
  const statusOverridesRef = useRef(statusOverrides);
  statusOverridesRef.current = statusOverrides;
  const seqRef = useRef(0);
  const hasLoadedRef = useRef(false);
  const mutatingRef = useRef(0);

  /* 拉取集成、状态与 Agent */
  const load = useCallback(async (): Promise<void> => {
    const seq = ++seqRef.current;
    if (hasLoadedRef.current) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    try {
      const shell = resolveChannelsShell();
      if (!shell) {
        throw new Error('yuna 壳不可用');
      }
      const listResult = await fetchBotIntegrations(shell);
      if (!listResult.ok) {
        throw new Error(listResult.error);
      }
      const items = readBotIntegrations({ bots: { integrations: listResult.value } });
      const [statusResult, agentResult] = await Promise.all([
        fetchBotChannelStatuses(shell, toBotStatusItems(items)),
        fetchBotAgents(shell),
      ]);
      if (seq !== seqRef.current) {
        return;
      }
      setIntegrations(items);
      integrationsRef.current = items;
      setStatuses(statusResult.ok ? statusResult.value : {});
      setAgents(agentResult.ok ? mapBotAgents(agentResult.value) : []);
      if (!statusResult.ok) {
        setError(statusResult.error);
      } else if (!agentResult.ok) {
        setError(agentResult.error);
      } else {
        setError(null);
      }
    } catch (err) {
      if (seq === seqRef.current) {
        setIntegrations(EMPTY_INTEGRATIONS);
        integrationsRef.current = EMPTY_INTEGRATIONS;
        setStatuses({});
        setAgents([]);
        setError(readErrorMessage(err));
      }
    } finally {
      if (seq === seqRef.current) {
        hasLoadedRef.current = true;
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  /* 首次挂载拉取 */
  useEffect(() => {
    void load();
  }, [load]);

  /* 订阅宿主 IPC 状态事件与设置广播，变更期间跳过自动刷新 */
  useEffect(() => {
    const refreshSilently = (): void => {
      if (mutatingRef.current === 0) {
        void load();
      }
    };
    const cleanups: Array<() => void> = [];
    const ipc = window.electron?.ipcRenderer as unknown as
      | { on: (channel: 'connect', callback: () => void) => () => void }
      | undefined;
    if (ipc) {
      cleanups.push(ipc.on('channel.status_changed' as unknown as 'connect', refreshSilently));
      cleanups.push(ipc.on('channel.config_changed' as unknown as 'connect', refreshSilently));
    }
    window.addEventListener('bots-channels-synced', refreshSilently);
    cleanups.push(() => window.removeEventListener('bots-channels-synced', refreshSilently));
    const shell = resolveChannelsShell();
    const unsubscribe = shell?.subscribeSettingsChanged?.((payload) => {
      const path = payload.path ?? '';
      if (!path || path === 'bots' || path.startsWith('bots.')) {
        refreshSilently();
      }
    });
    if (unsubscribe) {
      cleanups.push(unsubscribe);
    }
    return () => {
      cleanups.forEach((cleanup) => cleanup());
    };
  }, [load]);

  /* 渠道分组（仅 bots 平台） */
  const channels = useMemo(
    () => groupBotIntegrations(integrations, statuses, statusOverrides),
    [integrations, statuses, statusOverrides],
  );

  return {
    channels,
    agents,
    loading,
    refreshing,
    error,
    integrationsRef,
    statusOverridesRef,
    mutatingRef,
    setIntegrations,
    setStatusOverrides,
    setError,
    load,
  };
}
