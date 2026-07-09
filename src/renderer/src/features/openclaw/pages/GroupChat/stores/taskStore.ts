/**
 * 任务发布与拆解 Store
 * Zustand状态管理，含任务列表、当前任务、子任务、编辑状态等
 */
import { create } from 'zustand';
import type { Task, SubTask } from '../types/task';

/* 任务Store状态 */
interface TaskState {
  /* 任务列表 */
  tasks: Task[];
  /* 总数 */
  total: number;
  /* 当前选中任务ID */
  activeTaskId: string | null;
  /* 加载状态 */
  loading: boolean;
  /* 错误信息 */
  error: string | null;
  /* 任务发布弹窗可见 */
  isTaskPublishVisible: boolean;
  /* 任务详情面板可见 */
  isTaskDetailVisible: boolean;

  /* 设置任务列表 */
  setTasks: (tasks: Task[]) => void;
  /* 设置总数 */
  setTotal: (total: number) => void;
  /* 设置当前选中任务 */
  setActiveTaskId: (id: string | null) => void;
  /* 设置加载状态 */
  setLoading: (loading: boolean) => void;
  /* 设置错误信息 */
  setError: (error: string | null) => void;
  /* 显示任务发布弹窗 */
  showTaskPublish: () => void;
  /* 隐藏任务发布弹窗 */
  hideTaskPublish: () => void;
  /* 显示任务详情面板 */
  showTaskDetail: (taskId: string) => void;
  /* 隐藏任务详情面板 */
  hideTaskDetail: () => void;
  /* 添加任务到列表 */
  addTask: (task: Task) => void;
  /* 更新列表中的任务 */
  updateTaskInList: (id: string, updates: Partial<Task>) => void;
  /* 从列表中移除任务 */
  removeTask: (id: string) => void;
  /* 更新子任务状态 */
  updateSubTaskInTask: (taskId: string, subTaskId: string, updates: Partial<SubTask>) => void;
  /* 清空错误 */
  clearError: () => void;
}

/* 任务Store */
export const useTaskStore = create<TaskState>((set) => ({
  tasks: [],
  total: 0,
  activeTaskId: null,
  loading: false,
  error: null,
  isTaskPublishVisible: false,
  isTaskDetailVisible: false,

  setTasks: (tasks) => set({ tasks }),
  setTotal: (total) => set({ total }),
  setActiveTaskId: (id) => set({ activeTaskId: id }),
  setLoading: (loading) => set({ loading }),
  setError: (error) => set({ error }),
  showTaskPublish: () => set({ isTaskPublishVisible: true }),
  hideTaskPublish: () => set({ isTaskPublishVisible: false }),
  showTaskDetail: (taskId) => set({ isTaskDetailVisible: true, activeTaskId: taskId }),
  hideTaskDetail: () => set({ isTaskDetailVisible: false, activeTaskId: null }),
  addTask: (task) => set((state) => ({ tasks: [task, ...state.tasks] })),
  updateTaskInList: (id, updates) => set((state) => ({
    tasks: state.tasks.map((t) => t.id === id ? { ...t, ...updates } : t),
  })),
  removeTask: (id) => set((state) => ({
    tasks: state.tasks.filter((t) => t.id !== id),
    activeTaskId: state.activeTaskId === id ? null : state.activeTaskId,
  })),
  updateSubTaskInTask: (taskId, subTaskId, updates) => set((state) => ({
    tasks: state.tasks.map((t) =>
      t.id === taskId
        ? {
            ...t,
            subTasks: t.subTasks.map((st) =>
              st.id === subTaskId ? { ...st, ...updates } : st,
            ),
          }
        : t,
    ),
  })),
  clearError: () => set({ error: null }),
}));
