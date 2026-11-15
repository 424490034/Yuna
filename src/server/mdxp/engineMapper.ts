import type { EngineInfo } from '../core/types';
import type { MdxpEngineState } from './types';

/** 引擎能力报告，声明当前核心实际支持的功能 */
export const MDXP_FEATURE_REPORT: Readonly<Record<string, boolean>> = {
  taskList: true,
  taskQuery: true,
  taskGet: true,
  taskPause: true,
  taskResume: true,
  taskRemove: true,
  removeFiles: false,
  stats: true,
  engineStatus: true,
  downloadAdd: true,
  progress: true,
  events: true,
  cancellation: true,
};

/**
 * 根据引擎探测结果推导标准状态
 * @param info 引擎信息
 * @returns MDXP 引擎状态
 */
export const resolveEngineState = (info: EngineInfo): MdxpEngineState => {
  if (info.reachable) {
    return 'ready';
  }
  const reason = (info.error || '').toLowerCase();
  if (/restart/.test(reason)) {
    return 'restarting';
  }
  if (/(stop|not running|not started|未启动|已停止)/.test(reason)) {
    return 'stopped';
  }
  if (/(start|initializ|启动|初始化)/.test(reason)) {
    return 'starting';
  }
  return 'failed';
};
