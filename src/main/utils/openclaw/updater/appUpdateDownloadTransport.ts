/**
 * 应用更新全量下载中心传输接入
 *
 * 口径：
 * - 仅在禁用差分下载时替换 electron-updater 的运行时下载器；
 * - 下载完成后恢复原下载器，校验与安装状态继续由 electron-updater 负责。
 */

import { autoUpdater } from 'electron-updater';
import log from 'electron-log';

import {
  downloadAppUpdateViaCenter,
  type AppUpdateDownloadProgress,
  type DownloadedAppUpdate,
} from '../../aiRuntime/downloadCenter/appUpdateDownload';

/** electron-updater 运行时下载器（未在公开类型中声明） */
interface RuntimeUpdaterHttpExecutor {
  /** 下载到临时目标文件 */
  download: (
    url: URL,
    destination: string,
    options: {
      /** 请求头 */
      headers?: Record<string, unknown> | null;
      /** 进度回调 */
      onProgress?: (progress: AppUpdateDownloadProgress) => void;
    },
  ) => Promise<string>;
}

/** 含运行时下载器的 autoUpdater 类型 */
type RuntimeAutoUpdater = typeof autoUpdater & {
  /** electron-updater 构造时创建的下载执行器 */
  httpExecutor?: RuntimeUpdaterHttpExecutor;
};

/** 全量更新下载参数 */
export interface DownloadFullUpdateParams {
  /** 目标版本 */
  version: string;
  /** 下载被暂停回调 */
  onPaused?: (progress: AppUpdateDownloadProgress) => void;
  /** 下载中心任务失败回调 */
  onTaskError: (message: string) => void;
}

/**
 * 通过下载中心执行全量更新下载
 * @param params 版本与错误回调
 * @returns 已交给 electron-updater 校验的下载中心文件
 */
export async function downloadFullUpdateViaCenter(
  params: DownloadFullUpdateParams,
): Promise<DownloadedAppUpdate[]> {
  const runtimeUpdater = autoUpdater as unknown as RuntimeAutoUpdater;
  const executor = runtimeUpdater.httpExecutor;
  if (!executor || typeof executor.download !== 'function') {
    log.warn('[AppUpdater] 更新器缺少运行时下载器，全量下载回退为直接下载');
    await autoUpdater.downloadUpdate();
    return [];
  }
  const originalDownload = executor.download;
  const files: DownloadedAppUpdate[] = [];
  executor.download = async (url, destination, options) => {
    const file = await downloadAppUpdateViaCenter({
      url: url.toString(),
      version: params.version,
      destinationFile: destination,
      headers: options.headers,
      onProgress: options.onProgress,
      onPaused: params.onPaused,
      onTaskError: params.onTaskError,
    });
    files.push(file);
    return destination;
  };
  try {
    await autoUpdater.downloadUpdate();
  } finally {
    executor.download = originalDownload;
  }
  return files;
}
