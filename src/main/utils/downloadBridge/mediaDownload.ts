import path from 'node:path';
import { getUserDataPath } from '../aria2/utils';
import type {
  Aria2NotificationCategory,
  Aria2NotificationSeverity,
} from '../aria2/types/monitor';
import { publishTaskNotice } from '../aria2/notice/aria2TaskNoticeSink';
import { createMediaDownloader } from './mediaDownloadRunner';
import { createMediaTaskStore } from './mediaTaskStore';
import { getMediaSegmentEngine } from './mediaSegmentEngineRegistry';
import type {
  MediaDownloader,
  MediaDownloadTask,
} from './mediaDownloadTypes';

export * from './mediaDownloadTypes';
export type { MediaMergeSegmentInfo } from '../mediaDownload/manualMerge';
export { createMediaDownloader } from './mediaDownloadRunner';
export { createMediaTaskStore } from './mediaTaskStore';
export { buildMediaFfmpegArgs, applyMediaProgress } from './mediaDownloadModel';

/** 共享媒体下载器 */
let sharedMediaDownloader: MediaDownloader | null = null;

/** 写入媒体任务通知 */
const publishMediaNotification = (
  category: Aria2NotificationCategory,
  severity: Aria2NotificationSeverity,
  title: string,
  body: string,
): void => {
  publishTaskNotice({
    category,
    severity,
    title,
    body,
    gid: '',
  });
};

/**
 * 读取共享媒体下载器
 * @returns 媒体下载器
 */
export const getSharedMediaDownloader = (): MediaDownloader => {
  if (!sharedMediaDownloader) {
    sharedMediaDownloader = createMediaDownloader({
      allowPrivateHosts: process.env.YUNA_MEDIA_ALLOW_PRIVATE === '1',
      createSegmentEngine: getMediaSegmentEngine,
      taskStore: createMediaTaskStore(
        path.resolve(getUserDataPath(), './aria2', 'media-tasks.json'),
      ),
      onCreated: (task: MediaDownloadTask) => {
        publishMediaNotification(
          'task-add',
          'info',
          `已接收下载：${task.filename}`,
          '',
        );
      },
      onStarted: (task: MediaDownloadTask) => {
        publishMediaNotification(
          'task-start',
          'info',
          `开始下载：${task.filename}`,
          '',
        );
      },
      onFinished: (task: MediaDownloadTask) => {
        if (task.status !== 'completed' && task.status !== 'failed') {
          return;
        }
        publishMediaNotification(
          task.status === 'completed' ? 'task-complete' : 'task-error',
          task.status === 'completed' ? 'info' : 'error',
          task.status === 'completed'
            ? `下载完成：${task.filename}`
            : `下载失败：${task.filename}`,
          task.status === 'completed' ? '' : task.error.slice(0, 200),
        );
      },
    });
  }
  return sharedMediaDownloader;
};

/**
 * 释放共享媒体下载器
 */
export const disposeSharedMediaDownloader = (): void => {
  sharedMediaDownloader?.dispose();
  sharedMediaDownloader = null;
};
