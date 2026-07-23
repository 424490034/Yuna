/**
 * 渠道数据 Hook
 * 封装渠道列表的获取、创建、删除、绑定等操作
 */
import { useCallback, useRef } from 'react';
import { NodeIPCServerUrl } from '../../../../../consts/request';
import { useRequest } from '../../../../../hooks/useRequest';
import type {
  ChannelAccountGroup,
  ChannelTypeInfo,
  AgentSummary,
  ChannelConfigParams,
  ChannelDeleteParams,
  ChannelBindingParams,
  ChannelClearBindingParams,
  ChannelConnectParams,
  ChannelFormParams,
} from '../../../apis/channel';

/* 渠道列表响应 */
export interface ChannelListResponseData {
  success: boolean;
  channels: ChannelAccountGroup[];
  error?: string;
}

/* 渠道类型响应 */
export interface ChannelTypesResponseData {
  success: boolean;
  types: ChannelTypeInfo[];
  error?: string;
}

/* Agent 列表响应 */
export interface AgentListResponseData {
  success: boolean;
  agents: AgentSummary[];
  defaultAgentId: string;
  error?: string;
}

/* 渠道配置响应 */
export interface ChannelConfigResponseData {
  success: boolean;
  error?: string;
  id?: string;
}

/* 渠道表单响应 */
export interface ChannelFormResponseData {
  success: boolean;
  values?: Record<string, string>;
  error?: string;
}

/* 渠道 Hook 返回值 */
export interface UseChannelsReturn {
  /* 渠道分组数据 */
  channels: ChannelAccountGroup[];
  /* 渠道类型列表 */
  channelTypes: ChannelTypeInfo[];
  /* Agent 列表 */
  agents: AgentSummary[];
  /* 加载中 */
  loading: boolean;
  /* 刷新所有数据 */
  refresh: () => void;
  /* 创建/更新渠道配置 */
  saveConfig: (params: ChannelConfigParams) => Promise<ChannelConfigResponseData>;
  /* 删除渠道/账号 */
  deleteChannel: (params: ChannelDeleteParams) => Promise<ChannelConfigResponseData>;
  /* 绑定 Agent */
  bindAgent: (params: ChannelBindingParams) => Promise<ChannelConfigResponseData>;
  /* 清除 Agent 绑定 */
  clearBinding: (params: ChannelClearBindingParams) => Promise<ChannelConfigResponseData>;
  /* 连接渠道 */
  connect: (params: ChannelConnectParams) => Promise<ChannelConfigResponseData>;
  /* 断开渠道 */
  disconnect: (params: ChannelConnectParams) => Promise<ChannelConfigResponseData>;
  /* 获取表单配置 */
  getForm: (params: ChannelFormParams) => Promise<ChannelFormResponseData>;
}

/**
 * 渠道数据 Hook
 * 封装所有渠道管理相关 API 调用
 */
export function useChannels(): UseChannelsReturn {
  /* 渠道列表 */
  const [listState, fetchList] = useRequest<ChannelListResponseData>({
    url: NodeIPCServerUrl.ChannelsList,
    method: 'get',
  }, { manual: true });

  /* 渠道类型 */
  const [typesState, fetchTypes] = useRequest<ChannelTypesResponseData>({
    url: NodeIPCServerUrl.ChannelsTypes,
    method: 'get',
  }, { manual: true });

  /* Agent 列表 */
  const [agentsState, fetchAgents] = useRequest<AgentListResponseData>({
    url: NodeIPCServerUrl.OpenClawAgentsList,
    method: 'get',
  }, { manual: true });

  /* 渠道配置 */
  const [, fetchConfig] = useRequest<ChannelConfigResponseData, ChannelConfigParams>({
    url: NodeIPCServerUrl.ChannelsConfig,
    method: 'post',
  }, { manual: true });

  /* 渠道删除 */
  const [, fetchDelete] = useRequest<ChannelConfigResponseData, ChannelDeleteParams>({
    url: NodeIPCServerUrl.ChannelsDelete,
    method: 'post',
  }, { manual: true });

  /* 渠道绑定 */
  const [, fetchBinding] = useRequest<ChannelConfigResponseData, ChannelBindingParams>({
    url: NodeIPCServerUrl.ChannelsBinding,
    method: 'post',
  }, { manual: true });

  /* 清除绑定 */
  const [, fetchClearBinding] = useRequest<ChannelConfigResponseData, ChannelClearBindingParams>({
    url: NodeIPCServerUrl.ChannelsClearBinding,
    method: 'post',
  }, { manual: true });

  /* 渠道连接 */
  const [, fetchConnect] = useRequest<ChannelConfigResponseData, ChannelConnectParams>({
    url: NodeIPCServerUrl.ChannelsConnect,
    method: 'post',
  }, { manual: true });

  /* 渠道断开 */
  const [, fetchDisconnect] = useRequest<ChannelConfigResponseData, ChannelConnectParams>({
    url: NodeIPCServerUrl.ChannelsDisconnect,
    method: 'post',
  }, { manual: true });

  /* 表单配置 */
  const [, fetchForm] = useRequest<ChannelFormResponseData, ChannelFormParams>({
    url: NodeIPCServerUrl.ChannelsForm,
    method: 'post',
  }, { manual: true });

  /* 保存 fetch 引用 */
  const fetchListRef = useRef(fetchList);
  fetchListRef.current = fetchList;
  const fetchTypesRef = useRef(fetchTypes);
  fetchTypesRef.current = fetchTypes;
  const fetchAgentsRef = useRef(fetchAgents);
  fetchAgentsRef.current = fetchAgents;

  /* 刷新所有数据 */
  const refresh = useCallback(() => {
    void fetchListRef.current();
    void fetchTypesRef.current();
    void fetchAgentsRef.current();
  }, []);

  /* 加载中状态 */
  const loading = listState.loading || typesState.loading || agentsState.loading;

  return {
    channels: listState.data?.channels || [],
    channelTypes: typesState.data?.types || [],
    agents: agentsState.data?.agents || [],
    loading,
    refresh,
    saveConfig: useCallback(async (params: ChannelConfigParams) => {
      const res = await fetchConfig({ data: params });
      return res.data as ChannelConfigResponseData;
    }, [fetchConfig]),
    deleteChannel: useCallback(async (params: ChannelDeleteParams) => {
      const res = await fetchDelete({ data: params });
      return res.data as ChannelConfigResponseData;
    }, [fetchDelete]),
    bindAgent: useCallback(async (params: ChannelBindingParams) => {
      const res = await fetchBinding({ data: params });
      return res.data as ChannelConfigResponseData;
    }, [fetchBinding]),
    clearBinding: useCallback(async (params: ChannelClearBindingParams) => {
      const res = await fetchClearBinding({ data: params });
      return res.data as ChannelConfigResponseData;
    }, [fetchClearBinding]),
    connect: useCallback(async (params: ChannelConnectParams) => {
      const res = await fetchConnect({ data: params });
      return res.data as ChannelConfigResponseData;
    }, [fetchConnect]),
    disconnect: useCallback(async (params: ChannelConnectParams) => {
      const res = await fetchDisconnect({ data: params });
      return res.data as ChannelConfigResponseData;
    }, [fetchDisconnect]),
    getForm: useCallback(async (params: ChannelFormParams) => {
      const res = await fetchForm({ data: params });
      return res.data as ChannelFormResponseData;
    }, [fetchForm]),
  };
}