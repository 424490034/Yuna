/**
 * 消息路由绑定状态管理 Store
 * 仅管理状态（loading, error, data），不直接发请求
 * 所有 API 请求通过 useRequest hooks 在组件层发起
 */
import { create } from 'zustand';
import type {
  BindingRule,
  BindingGraphData,
  BindingStats,
  BindingTestResult,
  ChannelInfo,
} from '../types/binding';

/* 消息路由状态接口 */
interface BindingsState {
  /* 绑定规则列表 */
  bindings: BindingRule[];
  /* 图数据 */
  graphData: BindingGraphData;
  /* 统计信息 */
  stats: BindingStats;
  /* 渠道信息列表 */
  channels: ChannelInfo[];
  /* 加载状态 */
  loading: boolean;
  /* 错误信息 */
  error: string | null;
  /* 选中的绑定规则 */
  selectedBinding: BindingRule | null;
  /* 测试结果 */
  testResult: BindingTestResult | null;
  /* 测试中状态 */
  testLoading: boolean;
  /* 设置绑定规则列表 */
  setBindings: (bindings: BindingRule[]) => void;
  /* 设置图数据 */
  setGraphData: (graphData: BindingGraphData) => void;
  /* 设置统计信息 */
  setStats: (stats: BindingStats) => void;
  /* 设置渠道信息 */
  setChannels: (channels: ChannelInfo[]) => void;
  /* 设置加载状态 */
  setLoading: (loading: boolean) => void;
  /* 设置错误信息 */
  setError: (error: string | null) => void;
  /* 选中绑定规则 */
  selectBinding: (binding: BindingRule | null) => void;
  /* 设置测试结果 */
  setTestResult: (result: BindingTestResult | null) => void;
  /* 设置测试中状态 */
  setTestLoading: (loading: boolean) => void;
  /* 清除测试结果 */
  clearTestResult: () => void;
  /* 清除错误 */
  clearError: () => void;
}

/* 默认统计 */
const defaultStats: BindingStats = {
  totalBindings: 0,
  enabledBindings: 0,
  disabledBindings: 0,
  bindingsByChannel: {},
  bindingsByAgent: {},
};

/* 默认图数据 */
const defaultGraphData: BindingGraphData = {
  nodes: [],
  edges: [],
};

export const useBindingsStore = create<BindingsState>((set) => ({
  bindings: [],
  graphData: defaultGraphData,
  stats: defaultStats,
  channels: [],
  loading: false,
  error: null,
  selectedBinding: null,
  testResult: null,
  testLoading: false,

  setBindings: (bindings) => set({ bindings }),
  setGraphData: (graphData) => set({ graphData }),
  setStats: (stats) => set({ stats }),
  setChannels: (channels) => set({ channels }),
  setLoading: (loading) => set({ loading }),
  setError: (error) => set({ error }),
  selectBinding: (binding) => set({ selectedBinding: binding }),
  setTestResult: (result) => set({ testResult: result }),
  setTestLoading: (loading) => set({ testLoading: loading }),
  clearTestResult: () => set({ testResult: null }),
  clearError: () => set({ error: null }),
}));
