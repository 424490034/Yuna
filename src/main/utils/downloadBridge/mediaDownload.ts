import path from 'node:path';
import { getUserDataPath } from '../aria2/utils';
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
      onFinished: (task: MediaDownloadTask) => {
        if (task.status !== 'completed' && task.status !== 'failed') {
          return;
        }
        void import('../ElectronNotification')
          .then((module) => {
            module.winNotification({
              title:
                task.status === 'completed'
                  ? '媒体下载完成'
                  : '媒体下载失败',
              body:
                task.status === 'completed'
                  ? task.filename
                  : `${task.filename}：${task.error}`.slice(0, 200),
            });
          })
          .catch(() => undefined);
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
