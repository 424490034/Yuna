/** Tracker 应用决策 */
export interface TaskTrackerApplyDecision {
  /** 写入前是否需要暂停 */
  pause: boolean;
  /** 写入后是否需要恢复 */
  resume: boolean;
}

/** Tracker 应用失败恢复决策 */
export interface TaskTrackerFailureDecision {
  /** 是否需要恢复任务 */
  resume: boolean;
}

/** 判断任务是否处于活动状态 */
export const isActiveTaskStatus = (status: string): boolean =>
  status === 'active';

/**
 * 计算 Tracker 应用暂停与恢复决策
 * 活动任务存在实际变更时需要暂停，写入完成后恢复原活动状态
 * @param status 任务状态
 * @param changed 是否存在 Tracker 变更
 * @returns 应用决策
 */
export const resolveTaskTrackerApplyDecision = (
  status: string,
  changed: boolean,
): TaskTrackerApplyDecision => {
  const active = isActiveTaskStatus(status);
  return {
    pause: active && changed,
    resume: active && changed,
  };
};

/**
 * 计算写入失败后的恢复决策
 * 只有本次应用主动暂停过任务才需要恢复，避免改变用户原有暂停状态
 * @param pausedByApply 本次应用是否已暂停任务
 * @returns 失败恢复决策
 */
export const resolveTaskTrackerFailureDecision = (
  pausedByApply: boolean,
): TaskTrackerFailureDecision => ({
  resume: pausedByApply,
});

/**
 * 规范化 Tracker 应用错误文案
 * 避免把引擎的 GID not found 直接暴露给用户
 * @param error 原始错误
 * @returns 可读错误文案
 */
export const normalizeTaskTrackerError = (error: unknown): string => {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : '';
  if (/gid\s*.{0,32}not\s*found/i.test(message)) {
    return '任务已不在下载引擎中，无法读取 Tracker 信息';
  }
  return message || 'Tracker 操作失败';
};
