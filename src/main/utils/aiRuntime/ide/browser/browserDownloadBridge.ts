import type { Session } from 'electron';
import {
  publishTaskNotice,
  resolveDownloadCenterTaskState,
} from '../../../aria2/notice/aria2TaskNoticeSink';
import { getSharedMediaDownloader } from '../../../downloadBridge/mediaDownload';
import type { DownloadSubmitter } from '../../../downloadBridge/downloadSubmit';
import {
  installBrowserDownloadTracker,
  type BrowserDownloadEvent,
  type BrowserDownloadHandoff,
  type BrowserDownloadHandoffState,
  type BrowserDownloadTracker,
} from './browserDownloadTracker';
import type { MediaDownloadTask } from '../../../downloadBridge/mediaDownloadTypes';

/** 内嵌浏览器下载跟踪参数 */
export interface YunaBrowserDownloadTrackingOptions {
  /** 缺省落盘目录 */
  downloadDir: string | null;
}

/** 转交到下载中心的提交器（懒加载，避免启动期循环依赖） */
let submitter: DownloadSubmitter | null = null;

/** 进行中的提交器加载 Promise（并发调用复用同一实例） */
let submitterLoading: Promise<DownloadSubmitter> | null = null;

/** 读取转交提交器 */
const getSubmitter = async (): Promise<DownloadSubmitter> => {
  if (submitter) {
    return submitter;
  }
  if (!submitterLoading) {
    submitterLoading = import('../../../downloadBridge/downloadSubmit')
      .then(({ createAria2Submitter }) => {
        submitter = createAria2Submitter({
          allowPrivateHosts: process.env.YUNA_DOWNLOAD_BRIDGE_ALLOW_PRIVATE === '1',
        });
        return submitter;
      })
      .catch((error: unknown) => {
        // info 加载失败时清空进行中缓存，允许后续重试
        submitterLoading = null;
        throw error;
      });
  }
  return submitterLoading;
};

/** 把媒体任务状态映射为浏览器下载状态 */
const mapMediaState = (
  task: MediaDownloadTask,
): BrowserDownloadHandoffState => {
  const state =
    task.status === 'completed'
      ? 'completed'
      : task.status === 'cancelled'
        ? 'cancelled'
        : task.status === 'failed'
          ? 'interrupted'
          : 'progressing';
  return {
    state,
    savePath: task.outputPath,
    totalBytes: task.downloadedBytes,
    receivedBytes: task.downloadedBytes,
    completedAt: task.finishedAt > 0 ? new Date(task.finishedAt).toISOString() : null,
    ...(task.error ? { error: task.error } : {}),
  };
};

/** 查询转交任务状态 */
const resolveHandoffState = (
  taskId: string,
): BrowserDownloadHandoffState | null => {
  const media = getSharedMediaDownloader().get(taskId);
  if (media) {
    return mapMediaState(media);
  }
  return resolveDownloadCenterTaskState(taskId);
};

/** 取消转交任务 */
const cancelHandoffTask = (taskId: string): void => {
  const media = getSharedMediaDownloader();
  if (media.cancel(taskId)) {
    return;
  }
  void import('../../../aria2/Aria2Application')
    .then(({ Aria2Application }) => {
      const removing = Aria2Application.engineClient?.removeTask({ gid: taskId });
      if (removing) {
        return removing.catch(() => undefined);
      }
      return undefined;
    })
    .catch(() => undefined);
};

/** 创建浏览器下载转交能力 */
const createBrowserHandoff = (): BrowserDownloadHandoff => ({
  submit: async (request) => {
    const activeSubmitter = await getSubmitter();
    return activeSubmitter.submit(request);
  },
  resolve: resolveHandoffState,
  cancel: cancelHandoffTask,
});

/** 原生回退下载事件转为下载中心通知 */
const handleNativeDownloadEvent = (event: BrowserDownloadEvent): void => {
  if (event.type === 'cancelled') {
    return;
  }
  const titleMap = {
    added: `已接收下载：${event.record.filename}`,
    started: `开始下载：${event.record.filename}`,
    completed: `下载完成：${event.record.filename}`,
    failed: `下载失败：${event.record.filename}`,
  } as const;
  const category =
    event.type === 'added'
      ? 'task-add'
      : event.type === 'started'
        ? 'task-start'
        : event.type === 'completed'
          ? 'task-complete'
          : 'task-error';
  const severity = event.type === 'failed' ? 'error' : 'info';
  publishTaskNotice({
    category,
    severity,
    title: titleMap[event.type],
    body:
      event.type === 'failed'
        ? String(event.error ?? event.record.error ?? '').slice(0, 200)
        : '',
    gid: '',
  });
};

/**
 * 安装内嵌浏览器下载跟踪
 * 普通 HTTP(S) 优先转交下载中心，失败回退原生下载并发送阶段通知
 * @param session Electron 会话
 * @param options 跟踪参数
 * @returns 下载跟踪器
 */
export const installYunaBrowserDownloadTracking = (
  session: Session,
  options: YunaBrowserDownloadTrackingOptions,
): BrowserDownloadTracker =>
  installBrowserDownloadTracker(session, {
    downloadDir: options.downloadDir,
    handoff: createBrowserHandoff(),
    onEvent: handleNativeDownloadEvent,
  });
