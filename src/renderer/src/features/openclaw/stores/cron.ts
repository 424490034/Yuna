/**
 * 定时任务状态管理 Store
 * 纯状态管理，不包含 API 调用
 * API 调用由组件层通过 apis/cron.ts hooks 发起
 */
import { create } from 'zustand';
import type { CronJob } from '../types/cron';

/* 定时任务状态接口 */
interface CronState {
  /* 任务列表 */
  jobs: CronJob[];
  /* 加载状态 */
  loading: boolean;
  /* 错误信息 */
  error: string | null;
  /* 设置任务列表 */
  setJobs: (jobs: CronJob[]) => void;
  /* 设置加载状态 */
  setLoading: (loading: boolean) => void;
  /* 设置错误信息 */
  setError: (error: string | null) => void;
}

export const useCronStore = create<CronState>((set) => ({
  jobs: [],
  loading: false,
  error: null,

  /* 设置任务列表 */
  setJobs: (jobs) => set({ jobs }),

  /* 设置加载状态 */
  setLoading: (loading) => set({ loading }),

  /* 设置错误信息 */
  setError: (error) => set({ error }),
}));
