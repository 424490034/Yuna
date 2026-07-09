/**
 * 仓库导入 Store
 * 纯同步 setter 模式，不含异步 Action
 * 异步操作由组件层通过 useRequest Hook 触发
 */
import { create } from 'zustand';
import type {
  RepoScanResult,
  ImportProgress,
  ParsedAgentDefinition,
} from '../types/repoImport';

/* setImportProgress参数类型：支持直接值或函数式更新 */
type SetImportProgressArg =
  | ImportProgress
  | null
  | ((prev: ImportProgress | null) => ImportProgress | null);

/* 仓库导入Store状态接口 */
interface RepoImportState {
  /* 扫描结果 */
  scanResult: RepoScanResult | null;
  /* 选中的Agent索引集合（key为字符串索引） */
  selectedIndices: Record<string, boolean>;
  /* 扫描中标记 */
  scanning: boolean;
  /* 导入中标记 */
  importing: boolean;
  /* 导入进度 */
  importProgress: ImportProgress | null;
  /* 错误信息 */
  error: string | null;
  /* 用户编辑后的Agent数据（key为全局索引字符串，value为编辑后的定义） */
  editedAgents: Record<string, ParsedAgentDefinition>;
  /* 当前预览的Agent全局索引（null表示未打开预览） */
  previewIndex: string | null;

  /* 设置扫描结果 */
  setScanResult: (result: RepoScanResult | null) => void;
  /* 设置扫描中标记 */
  setScanning: (scanning: boolean) => void;
  /* 设置导入中标记 */
  setImporting: (importing: boolean) => void;
  /* 设置导入进度（支持直接值或函数式更新） */
  setImportProgress: (arg: SetImportProgressArg) => void;
  /* 设置错误信息 */
  setError: (error: string | null) => void;
  /* 切换选中 */
  toggleSelect: (index: string) => void;
  /* 全选 */
  selectAll: () => void;
  /* 反选 */
  invertSelection: () => void;
  /* 清除扫描结果 */
  clearScanResult: () => void;
  /* 更新编辑后的Agent数据 */
  updateEditedAgent: (index: string, agent: ParsedAgentDefinition) => void;
  /* 设置预览索引 */
  setPreviewIndex: (index: string | null) => void;
}

/* 仓库导入Store */
export const useRepoImportStore = create<RepoImportState>((set) => ({
  scanResult: null,
  selectedIndices: {},
  scanning: false,
  importing: false,
  importProgress: null,
  error: null,
  editedAgents: {},
  previewIndex: null,

  setScanResult: (result) => set({ scanResult: result }),
  setScanning: (scanning) => set({ scanning }),
  setImporting: (importing) => set({ importing }),
  setImportProgress: (arg) =>
    set((state) => {
      const newProgress =
        typeof arg === 'function' ? arg(state.importProgress) : arg;
      return { importProgress: newProgress };
    }),
  setError: (error) => set({ error }),
  toggleSelect: (index) =>
    set((state) => ({
      selectedIndices: {
        ...state.selectedIndices,
        [index]: !state.selectedIndices[index],
      },
    })),
  selectAll: () =>
    set((state) => {
      if (!state.scanResult) {
        return { selectedIndices: {} };
      }
      const indices: Record<string, boolean> = {};
      state.scanResult.agents.forEach((_, i) => {
        indices[String(i)] = true;
      });
      return { selectedIndices: indices };
    }),
  invertSelection: () =>
    set((state) => {
      if (!state.scanResult) {
        return { selectedIndices: {} };
      }
      const indices: Record<string, boolean> = {};
      state.scanResult.agents.forEach((_, i) => {
        indices[String(i)] = !state.selectedIndices[String(i)];
      });
      return { selectedIndices: indices };
    }),
  clearScanResult: () =>
    set({
      scanResult: null,
      selectedIndices: {},
      editedAgents: {},
      previewIndex: null,
      error: null,
    }),
  /* 更新编辑后的Agent数据 */
  updateEditedAgent: (index, agent) =>
    set((state) => ({
      editedAgents: {
        ...state.editedAgents,
        [index]: agent,
      },
    })),
  /* 设置预览索引 */
  setPreviewIndex: (index) => set({ previewIndex: index }),
}));
