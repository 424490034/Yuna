// dshShutdown — 应用退出时收敛 DSH 托管服务与插件运行时

import log from 'electron-log';

import { stopDeepSeekHarness } from './codeCli/deepSeekHarness/service';
import { disposeCordisRuntime } from './ide/plugins/cordis/cordisRuntime';

/** DSH 插件运行时卸载等待上限（毫秒）：插件清理卡住时放行退出 */
export const DSH_RUNTIME_DISPOSE_TIMEOUT_MS = 10_000;

/** DSH 托管服务停止等待上限（毫秒）：启动链卡住时放行退出 */
export const DSH_SERVICE_STOP_TIMEOUT_MS = 10_000;

/**
 * 给异步清理设置等待上限，超时后继续退出（不取消原任务）
 *
 * @param task 待等待的清理任务
 * @param timeoutMs 等待上限（毫秒）
 * @param label 诊断标签
 * @returns 在超时前完成返回 true，超时返回 false
 */
async function waitForCleanup(
  task: Promise<void>,
  timeoutMs: number,
  label: string,
): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  try {
    await Promise.race([
      task,
      new Promise<void>((resolve) => {
        timer = setTimeout(() => {
          timedOut = true;
          log.warn(`[shutdown] ${label} 超过 ${timeoutMs}ms，继续退出`);
          resolve();
        }, timeoutMs);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
  return !timedOut;
}

/**
 * 停止 DSH 托管服务并回收宿主插件运行时
 *
 * 两步互相独立：任一步失败只记录日志，不阻断另一步与后续退出清理。
 */
export async function shutdownDshRuntime(): Promise<void> {
  try {
    // info 先终止 dsh web 进程树，避免 Windows shim 下的 node 后代孤儿化
    const stopped = await waitForCleanup(
      stopDeepSeekHarness(),
      DSH_SERVICE_STOP_TIMEOUT_MS,
      'DSH 托管服务停止',
    );
    if (stopped) {
      log.info('[shutdown] DSH 托管服务已停止');
    }
  } catch (error) {
    log.error(
      `[shutdown] 停止 DSH 托管服务失败: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  try {
    // info 卸载插件 fiber，触发插件 effect 清理（子进程、任务、端口、端点发现文件）
    const disposed = await waitForCleanup(
      disposeCordisRuntime(),
      DSH_RUNTIME_DISPOSE_TIMEOUT_MS,
      'DSH 插件运行时卸载',
    );
    if (disposed) {
      log.info('[shutdown] DSH 插件运行时已回收');
    }
  } catch (error) {
    log.error(
      `[shutdown] 回收 DSH 插件运行时失败: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}
