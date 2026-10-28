// info 渠道数据 Hook：组合 bots 数据源、变更操作与宿主表单能力
import { useCallback, useState } from 'react';
import { NodeIPCServerUrl } from '../../../../../consts/request';
import { useRequest } from '../../../../../hooks/useRequest';
import type { AgentSummary, ChannelAccountGroup, ChannelFormParams } from '../../../apis/channel';
import { useChannelSource } from './useChannelSource';
import { useChannelMutations } from './useChannelMutations';
import type { ChannelMutationActions } from './useChannelMutations';

// info 宿主表单响应
export interface ChannelFormResponseData {
  success: boolean;
  values?: Record<string, string>;
  error?: string;
}

// info 渠道 Hook 返回值
export interface UseChannelsReturn extends ChannelMutationActions {
  /* 渠道分组数据（仅 bots.integrations） */
  channels: ChannelAccountGroup[];
  /* Agent 列表 */
  agents: AgentSummary[];
  /* 首次加载中 */
  loading: boolean;
  /* 刷新中 */
  refreshing: boolean;
  /* 最近一次读取错误 */
  error: string | null;
  /* 逐项操作中的账号键 */
  busyKeys: string[];
  /* 刷新列表/状态/Agent */
  refresh: () => void;
  /* 获取宿主表单配置 */
  getForm: (params: ChannelFormParams) => Promise<ChannelFormResponseData>;
}

/**
 * 渠道数据 Hook
 * 列表/状态/绑定以 bots.integrations 为唯一源，表单读取保留宿主路由
 */
export function useChannels(): UseChannelsReturn {
  /* bots 数据源 */
  const source = useChannelSource();
  /* 逐项操作中账号键 */
  const [busyKeys, setBusyKeys] = useState<string[]>([]);
  /* 操作忙碌集合（同步更新，防重入） */
  const [busySet] = useState(() => new Set<string>());

  /* 开始忙碌（重复操作直接拒绝） */
  const beginBusy = useCallback(
    (actionKey: string): boolean => {
      if (busySet.has(actionKey)) {
        return false;
      }
      busySet.add(actionKey);
      setBusyKeys(Array.from(busySet));
      return true;
    },
    [busySet],
  );

  /* 结束忙碌 */
  const endBusy = useCallback(
    (actionKey: string) => {
      busySet.delete(actionKey);
      setBusyKeys(Array.from(busySet));
    },
    [busySet],
  );

  /* 变更操作 */
  const mutations = useChannelMutations({
    integrationsRef: source.integrationsRef,
    statusOverridesRef: source.statusOverridesRef,
    mutatingRef: source.mutatingRef,
    setIntegrations: source.setIntegrations,
    setStatusOverrides: source.setStatusOverrides,
    setError: source.setError,
    beginBusy,
    endBusy,
    load: source.load,
  });

  /* 宿主表单配置读取（保留 ChannelsForm 能力） */
  const [, fetchForm] = useRequest<ChannelFormResponseData, ChannelFormParams>(
    {
      url: NodeIPCServerUrl.ChannelsForm,
      method: 'post',
    },
    { manual: true },
  );

  /* 获取宿主表单配置 */
  const getForm = useCallback(
    async (params: ChannelFormParams): Promise<ChannelFormResponseData> => {
      const response = await fetchForm({ data: params });
      return response.data as ChannelFormResponseData;
    },
    [fetchForm],
  );

  /* 刷新入口 */
  const loadSource = source.load;
  const refresh = useCallback((): void => {
    void loadSource();
  }, [loadSource]);

  return {
    channels: source.channels,
    agents: source.agents,
    loading: source.loading,
    refreshing: source.refreshing,
    error: source.error,
    busyKeys,
    refresh,
    getForm,
    ...mutations,
  };
}
