/**
 * subagentWorkerBootstrap — 子代理 worker 启动引导（纯数据）
 *
 * 主线程把应用 userData 目录随 workerData 注入；worker 入口将其写入环境变量，
 * 供线程链等落盘存储优先使用显式目录，禁止回落到 cwd。
 */

/** worker 启动引导数据 */
export interface SubagentWorkerBootstrap {
  /** 应用 userData 目录 */
  userDataDir?: string;
}

/**
 * 从 workerData 读取启动引导（非法形状返回空对象）。
 * @param workerData worker 线程启动参数
 * @returns 归一后的引导数据
 */
export function readSubagentWorkerBootstrap(workerData: unknown): SubagentWorkerBootstrap {
  if (!workerData || typeof workerData !== 'object') {
    return {};
  }
  const userDataDir = (workerData as { userDataDir?: unknown }).userDataDir;
  if (typeof userDataDir !== 'string' || !userDataDir.trim()) {
    return {};
  }
  return { userDataDir: userDataDir.trim() };
}

/**
 * 把启动引导应用到环境变量（已有显式值时保持调用方注入优先）。
 * @param bootstrap 引导数据
 * @param env 环境变量容器（测试注入）
 */
export function applySubagentWorkerBootstrap(
  bootstrap: SubagentWorkerBootstrap,
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (!bootstrap.userDataDir || env.YUNA_USER_DATA_DIR) {
    return;
  }
  env.YUNA_USER_DATA_DIR = bootstrap.userDataDir;
}

/**
 * 主线程侧构造 workerData（目录缺失时返回空对象）。
 * @param userDataDir 应用 userData 目录
 * @returns worker 启动参数
 */
export function createSubagentWorkerBootstrap(
  userDataDir: string | undefined,
): SubagentWorkerBootstrap {
  const trimmed = userDataDir?.trim();
  return trimmed ? { userDataDir: trimmed } : {};
}
