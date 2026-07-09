/**
 * Agent 状态管理 Store
 * 仅管理状态（loading, error, data），不直接发请求
 * 所有 API 请求通过 useRequest hooks 在组件层发起
 * 组件调用 hook 获取数据后，通过 store 的 setter 更新状态
 */
import { create } from 'zustand';
import type {
  AgentsSnapshot,
  AgentDetail,
  AgentSummary,
} from '../types/agent';

/* Agent 状态接口 */
interface AgentsState {
  /* Agent 列表 */
  agents: AgentSummary[];
  /* 默认 Agent ID */
  defaultAgentId: string;
  /* 默认模型引用 */
  defaultModelRef: string | null;
  /* 已配置的 Channel 类型列表 */
  configuredChannelTypes: string[];
  /* Channel 所有者映射 */
  channelOwners: Record<string, string>;
  /* Channel 账号所有者映射 */
  channelAccountOwners: Record<string, string>;
  /* 列表加载状态 */
  loading: boolean;
  /* 错误信息 */
  error: string | null;
  /* 选中的 Agent 详情 */
  selectedAgentDetail: AgentDetail | null;
  /* 详情加载状态 */
  detailLoading: boolean;

  /* 设置 Agent 列表快照数据 */
  setAgentsSnapshot: (snapshot: AgentsSnapshot) => void;
  /* 设置列表加载状态 */
  setLoading: (loading: boolean) => void;
  /* 设置详情加载状态 */
  setDetailLoading: (detailLoading: boolean) => void;
  /* 设置错误信息 */
  setError: (error: string | null) => void;
  /* 设置选中的 Agent 详情 */
  setAgentDetail: (detail: AgentDetail) => void;
  /* 更新列表中指定 Agent 的名称 */
  updateAgentNameInList: (agentId: string, name: string) => void;
  /* 从列表中移除指定 Agent */
  removeAgent: (agentId: string) => void;
  /* 清除选中的 Agent 详情 */
  clearSelectedAgentDetail: () => void;
  /* 清除错误信息 */
  clearError: () => void;
}

/* 应用快照数据到状态 */
function applySnapshot(snapshot: AgentsSnapshot) {
  return {
    agents: snapshot.agents ?? [],
    defaultAgentId: snapshot.defaultAgentId ?? 'main',
    defaultModelRef: snapshot.defaultModelRef ?? null,
    configuredChannelTypes: snapshot.configuredChannelTypes ?? [],
    channelOwners: snapshot.channelOwners ?? {},
    channelAccountOwners: snapshot.channelAccountOwners ?? {},
  };
}

export const useAgentsStore = create<AgentsState>((set, get) => ({
  agents: [],
  defaultAgentId: 'main',
  defaultModelRef: null,
  configuredChannelTypes: [],
  channelOwners: {},
  channelAccountOwners: {},
  loading: false,
  error: null,
  selectedAgentDetail: null,
  detailLoading: false,

  /* 设置 Agent 列表快照数据 */
  setAgentsSnapshot: (snapshot: AgentsSnapshot) => {
    set(applySnapshot(snapshot));
  },

  /* 设置列表加载状态 */
  setLoading: (loading: boolean) => {
    set({ loading });
  },

  /* 设置详情加载状态 */
  setDetailLoading: (detailLoading: boolean) => {
    set({ detailLoading });
  },

  /* 设置错误信息 */
  setError: (error: string | null) => {
    set({ error });
  },

  /* 设置选中的 Agent 详情 */
  setAgentDetail: (detail: AgentDetail) => {
    set({ selectedAgentDetail: detail });
  },

  /* 更新列表中指定 Agent 的名称 */
  updateAgentNameInList: (agentId: string, name: string) => {
    const { agents } = get();
    const updatedAgents = agents.map((agent) =>
      agent.id === agentId ? { ...agent, name } : agent,
    );
    set({ agents: updatedAgents });
  },

  /* 从列表中移除指定 Agent */
  removeAgent: (agentId: string) => {
    const { agents } = get();
    const filteredAgents = agents.filter((agent) => agent.id !== agentId);
    set({ agents: filteredAgents });
  },

  /* 清除选中的 Agent 详情 */
  clearSelectedAgentDetail: () => {
    set({ selectedAgentDetail: null });
  },

  /* 清除错误信息 */
  clearError: () => set({ error: null }),
}));
