/**
 * 编排策略 Store
 * Zustand状态管理，含策略列表、当前策略、预览结果、变更历史
 * 参照CrewAI的Process枚举和AutoGen的SelectorGroupChat设计
 */
import { create } from 'zustand';
import type {
  StrategyConfig,
  StrategyCurrentResult,
  StrategyPreviewResult,
  StrategyChangeRecord,
} from '../types/strategy';

/* 策略Store状态 */
interface StrategyState {
  /* 可用策略列表 */
  strategies: StrategyConfig[];
  /* 当前策略ID */
  currentStrategyId: string;
  /* 当前策略详情 */
  currentResult: StrategyCurrentResult | null;
  /* 预览结果 */
  previewResult: StrategyPreviewResult | null;
  /* 变更历史记录 */
  historyRecords: StrategyChangeRecord[];
  /* 历史总数 */
  historyTotal: number;
  /* 策略选择器是否可见 */
  isStrategySelectorVisible: boolean;
  /* 预览对话框是否可见 */
  isPreviewDialogVisible: boolean;
  /* 目标切换策略ID */
  targetStrategyId: string | null;

  /* 设置策略列表 */
  setStrategies: (strategies: StrategyConfig[]) => void;
  /* 设置当前策略ID */
  setCurrentStrategyId: (id: string) => void;
  /* 设置当前策略详情 */
  setCurrentResult: (result: StrategyCurrentResult | null) => void;
  /* 设置预览结果 */
  setPreviewResult: (result: StrategyPreviewResult | null) => void;
  /* 设置变更历史 */
  setHistoryRecords: (records: StrategyChangeRecord[], total: number) => void;
  /* 显示策略选择器 */
  showStrategySelector: () => void;
  /* 隐藏策略选择器 */
  hideStrategySelector: () => void;
  /* 显示预览对话框 */
  showPreviewDialog: (targetId: string) => void;
  /* 隐藏预览对话框 */
  hidePreviewDialog: () => void;
  /* 清空状态 */
  clearStrategy: () => void;
}

/* 策略Store */
export const useStrategyStore = create<StrategyState>((set) => ({
  strategies: [],
  currentStrategyId: 'auto',
  currentResult: null,
  previewResult: null,
  historyRecords: [],
  historyTotal: 0,
  isStrategySelectorVisible: false,
  isPreviewDialogVisible: false,
  targetStrategyId: null,

  setStrategies: (strategies) => set({ strategies }),
  setCurrentStrategyId: (id) => set({ currentStrategyId: id }),
  setCurrentResult: (result) => set({ currentResult: result }),
  setPreviewResult: (result) => set({ previewResult: result }),
  setHistoryRecords: (records, total) => set({ historyRecords: records, historyTotal: total }),
  showStrategySelector: () => set({ isStrategySelectorVisible: true }),
  hideStrategySelector: () => set({ isStrategySelectorVisible: false }),
  showPreviewDialog: (targetId) => set({ isPreviewDialogVisible: true, targetStrategyId: targetId }),
  hidePreviewDialog: () => set({ isPreviewDialogVisible: false, targetStrategyId: null }),
  clearStrategy: () => set({
    strategies: [],
    currentStrategyId: 'auto',
    currentResult: null,
    previewResult: null,
    historyRecords: [],
    historyTotal: 0,
  }),
}));
