/**
 * Agent 状态管理 Store
 * 仅管理状态（loading, error, data），不直接发请求
 * 所有 API 请求通过 useRequest hooks 在组件层发起
 * 组件调用 hook 获取数据后，通过 store 的 setter 更新状态
 *
 * 例外：Chat 页面（ChatInput / Chat/index）在没有完整 useRequest 绑定的
 * 上下文中需要直接拉取 Agent 列表 / 更新 Agent 模型，因此额外暴露
 * `fetchAgents` 与 `updateAgentModel`，内部走 nodeServer HTTP 路由。
 */
import { create } from 'zustand';
import type {
  AgentsSnapshot,
  AgentDetail,
  AgentSummary,
} from '../types/agent';
import { NodeIPCServerUrl } from '../../../consts/request';
import { axiosInstance } from '../../../../setupAxios';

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

  /*
   * 主动拉取 Agent 列表快照并写入 store（供 Chat 页面无 hook 绑定时使用）。
   * 返回当前快照，失败时写入 error 并 rethrow。
   */
  fetchAgents: () => Promise<AgentsSnapshot>;
  /*
   * 更新指定 Agent 的模型引用（modelRef=null 时清除 override）。
   * 同步本地列表中对应 Agent 的 modelRef 字段；返回后端响应。
   */
  updateAgentModel: (agentId: string, modelRef: string | null) => Promise<{ success: boolean; error?: string }>;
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

  /*
   * 主动拉取 Agent 列表快照（走 nodeServer `/openclaw/agents/list` GET）。
   * 成功时通过 setAgentsSnapshot 写入，失败时 setError 并 rethrow。
   */
  fetchAgents: async () => {
    set({ loading: true, error: null });
    try {
      const response = await axiosInstance.get<{
        success: boolean;
        error?: string;
      } & AgentsSnapshot>(NodeIPCServerUrl.OpenClawAgentsList);
      const payload = response.data;
      if (payload && payload.success !== false) {
        const snapshot: AgentsSnapshot = {
          agents: payload.agents ?? [],
          defaultAgentId: payload.defaultAgentId ?? 'main',
          defaultModelRef: payload.defaultModelRef ?? null,
          configuredChannelTypes: payload.configuredChannelTypes ?? [],
          channelOwners: payload.channelOwners ?? {},
          channelAccountOwners: payload.channelAccountOwners ?? {},
        };
        set({ ...applySnapshot(snapshot), loading: false });
        return snapshot;
      }
      const message = payload?.error || '拉取 Agent 列表失败';
      set({ loading: false, error: message });
      throw new Error(message);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ loading: false, error: message });
      throw err;
    }
  },

  /*
   * 更新指定 Agent 的模型引用（走 nodeServer `/openclaw/agents/edit` POST）。
   * 后端成功后同步本地列表中该 Agent 的 modelRef/overrideModelRef。
   * modelRef=null 表示清除 override，沿用默认模型。
   */
  updateAgentModel: async (agentId, modelRef) => {
    const response = await axiosInstance.post<{ success: boolean; error?: string }>(
      NodeIPCServerUrl.OpenClawAgentsEdit,
      { agentId, modelRef },
    );
    const payload = response.data;
    if (payload?.success === false) {
      throw new Error(payload.error || '更新 Agent 模型失败');
    }
    /* 本地同步：override 为空串时视为清除 */
    const { agents } = get();
    const override = modelRef ?? null;
    const nextAgents = agents.map((agent) =>
      agent.id === agentId
        ? { ...agent, overrideModelRef: override, modelRef: override ?? agent.modelRef ?? null }
        : agent,
    );
    set({ agents: nextAgents });
    return payload ?? { success: true };
  },
}));
