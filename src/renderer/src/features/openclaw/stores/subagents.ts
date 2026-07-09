/**
 * 子智能体状态管理 Store
 * 仅管理状态（loading, error, data），不直接发请求
 * 所有 API 请求通过 useRequest hooks 在组件层发起
 */
import { create } from 'zustand';
import { subscribeHostEvent } from '../lib/host-events';
import type {
  SubagentRuntimeInfo,
  SubagentStats,
  SubagentGraphData,
  SubagentEvent,
} from '../types/subagent';

/* 子智能体状态接口 */
interface SubagentsState {
  /* 子智能体列表 */
  subagents: SubagentRuntimeInfo[];
  /* 统计信息 */
  stats: SubagentStats;
  /* 图数据 */
  graphData: SubagentGraphData;
  /* 加载状态 */
  loading: boolean;
  /* 错误信息 */
  error: string | null;
  /* 选中的子智能体 */
  selectedSubagent: SubagentRuntimeInfo | null;
  /* 自动刷新 */
  autoRefresh: boolean;
  /* 刷新间隔 */
  refreshInterval: number;
  /* 设置子智能体列表 */
  setSubagents: (subagents: SubagentRuntimeInfo[]) => void;
  /* 设置统计信息 */
  setStats: (stats: SubagentStats) => void;
  /* 设置图数据 */
  setGraphData: (graphData: SubagentGraphData) => void;
  /* 设置加载状态 */
  setLoading: (loading: boolean) => void;
  /* 设置错误信息 */
  setError: (error: string | null) => void;
  /* 选中子智能体 */
  selectSubagent: (subagent: SubagentRuntimeInfo | null) => void;
  /* 设置自动刷新 */
  setAutoRefresh: (enabled: boolean) => void;
  /* 设置刷新间隔 */
  setRefreshInterval: (interval: number) => void;
  /* 清除错误 */
  clearError: () => void;
  /* 处理子智能体事件 */
  handleSubagentEvent: (event: SubagentEvent) => void;
}

/* 默认统计 */
const defaultStats: SubagentStats = {
  totalActive: 0,
  todaySpawned: 0,
  todayCompleted: 0,
  todayFailed: 0,
  averageDuration: 0,
  totalTokenUsage: { input: 0, output: 0, cache: 0, total: 0 },
};

/* 默认图数据 */
const defaultGraphData: SubagentGraphData = {
  nodes: [],
  edges: [],
};

export const useSubagentsStore = create<SubagentsState>((set, get) => ({
  subagents: [],
  stats: defaultStats,
  graphData: defaultGraphData,
  loading: false,
  error: null,
  selectedSubagent: null,
  autoRefresh: true,
  refreshInterval: 5000,

  setSubagents: (subagents) => set({ subagents }),
  setStats: (stats) => set({ stats }),
  setGraphData: (graphData) => set({ graphData }),
  setLoading: (loading) => set({ loading }),
  setError: (error) => set({ error }),
  selectSubagent: (subagent) => set({ selectedSubagent: subagent }),
  setAutoRefresh: (enabled) => set({ autoRefresh: enabled }),
  setRefreshInterval: (interval) => set({ refreshInterval: interval }),
  clearError: () => set({ error: null }),

  /* 处理子智能体事件 */
  handleSubagentEvent: (event: SubagentEvent) => {
    const { subagents, stats } = get();

    switch (event.type) {
      case 'spawned': {
        const newSubagent = event.data?.subagent as SubagentRuntimeInfo | undefined;
        if (newSubagent) {
          set({
            subagents: [newSubagent, ...subagents],
            stats: {
              ...stats,
              totalActive: stats.totalActive + 1,
              todaySpawned: stats.todaySpawned + 1,
            },
          });
        }
        break;
      }

      case 'completed':
      case 'failed':
      case 'timeout':
      case 'cancelled': {
        const { runId } = event;
        const updatedSubagents = subagents.map((subagent) =>
          subagent.runId === runId
            ? {
                ...subagent,
                status: event.type as SubagentRuntimeInfo['status'],
                completedAt: event.timestamp,
                result: event.data?.result as string | undefined,
                error: event.data?.error as string | undefined,
              }
            : subagent,
        );
        const activeCount = updatedSubagents.filter(
          (s) => s.status === 'running',
        ).length;
        set({
          subagents: updatedSubagents,
          stats: {
            ...stats,
            totalActive: activeCount,
            todayCompleted:
              event.type === 'completed' ? stats.todayCompleted + 1 : stats.todayCompleted,
            todayFailed:
              event.type === 'failed' ? stats.todayFailed + 1 : stats.todayFailed,
          },
        });
        break;
      }

      case 'progress': {
        const { runId } = event;
        const updatedSubagents = subagents.map((subagent) =>
          subagent.runId === runId && event.data
            ? { ...subagent, ...event.data }
            : subagent,
        );
        set({ subagents: updatedSubagents });
        break;
      }

      default:
        break;
    }
  },
}));

/* 订阅子智能体事件的 Hook */
export const useSubagentEventSubscription = () => {
  const handleSubagentEvent = useSubagentsStore((state) => state.handleSubagentEvent);

  const subscribe = () => {
    const unsubscribe = subscribeHostEvent('gateway:subagent-event', (event: SubagentEvent) => {
      handleSubagentEvent(event);
    });
    return unsubscribe;
  };

  return { subscribe };
};
