/** 可终止的子进程句柄 */
export interface TerminableProcess {
  /** 温和终止 */
  abort: () => void;
  /** 强制终止 */
  force?: () => void;
}

/** 活动子进程句柄集合 */
const activeProcesses = new Set<TerminableProcess>();

/**
 * 登记活动子进程
 * @param process 子进程句柄
 * @returns 注销函数
 */
export const registerTerminableProcess = (
  process: TerminableProcess,
): (() => void) => {
  activeProcesses.add(process);
  return () => {
    activeProcesses.delete(process);
  };
};

/**
 * 温和终止全部活动子进程
 * @returns 终止数量
 */
export const abortActiveProcesses = (): number => {
  const handles = [...activeProcesses];
  handles.forEach((handle) => {
    try {
      handle.abort();
    } catch {
      // 单个子进程终止失败不阻塞其余进程
    }
  });
  return handles.length;
};

/**
 * 强制终止全部活动子进程
 * @returns 终止数量
 */
export const forceKillActiveProcesses = (): number => {
  const handles = [...activeProcesses];
  handles.forEach((handle) => {
    try {
      if (handle.force) {
        handle.force();
        return;
      }
      handle.abort();
    } catch {
      // 单个子进程终止失败不阻塞其余进程
    }
  });
  return handles.length;
};

/**
 * 查询活动子进程数量，仅测试使用
 * @returns 数量
 */
export const activeProcessCount = (): number => activeProcesses.size;
