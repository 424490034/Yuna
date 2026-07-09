import { IMAGE_AND_VIDEO_SCREENSHOT_PATH } from '../../../config/folderAssets';
import { getFfmpegPath } from '../ffmpeg';
import { NODE_WORKER_VIDEO_SCREENSHOT_FORK } from '../../../config/config';
import windowClass from '../../nodeServer/mainWindow';
import { fork } from 'child_process';

export type VideoGetCoverReturn = {
  fileName: string;
  filePath: string;
};

export type VideoGetInitCoverInForkProps = {
  videoPath: string;
  size?: string;
  folderPath?: string;
  ipcOnceKey: string;
  type?: 'fork' | 'worker';
};

type TaskQueue = {
  task: VideoGetInitCoverInForkProps;
  resolve: () => void;
  reject: (e?: Error) => void;
};

// 线程池类
class ForkPool {
  private poolSize: number; // 线程池大小
  private activeForks: number; // 当前活动的线程数
  private taskQueue: TaskQueue[]; // 等待执行的任务队列

  constructor(poolSize: number) {
    this.poolSize = poolSize;
    this.activeForks = 0;
    this.taskQueue = [];
  }

  // 执行任务并限制并发
  public runTask(task: VideoGetInitCoverInForkProps): Promise<void> {
    return new Promise((resolve, reject) => {
      // info 线程池小于并发限制 - 直接执行
      if (this.activeForks < this.poolSize) {
        this.activeForks++;
        this.executeTask(task, resolve, reject);
      } else {
        // info 线程池大于并发限制 - 延后执行
        this.taskQueue.push({ task, resolve, reject });
      }
    });
  }

  // 执行任务
  private executeTask(
    task: VideoGetInitCoverInForkProps,
    resolve: () => void,
    reject: (e?: Error) => void
  ) {
    const { ffmpegPath } = getFfmpegPath();

    // 使用 fork 启动子进程
    const forker = fork(NODE_WORKER_VIDEO_SCREENSHOT_FORK, [
      task.videoPath,
      task.size as string,
      task.folderPath as string,
      ffmpegPath,
      task.ipcOnceKey,
    ]);

    forker.on('message', (data: VideoGetCoverReturn) => {
      if (windowClass.mainWindow) {
        windowClass.mainWindow.webContents.send(task.ipcOnceKey, [data]);
      }
      resolve();
      this.afterTaskFinish();
    });

    forker.on('error', (e: Error) => {
      reject(e);
      this.afterTaskFinish();
    });

    forker.on('exit', (code: number) => {
      if (code !== 0) {
        reject(new Error(`Worker stopped with exit code ${code}`));
      }
      this.afterTaskFinish();
    });
  }

  // 任务完成后更新状态并尝试执行排队的任务
  private afterTaskFinish() {
    this.activeForks--;
    if (this.taskQueue.length > 0) {
      const nextTask = this.taskQueue.shift();
      if (nextTask) {
        this.executeTask(nextTask.task, nextTask.resolve, nextTask.reject);
      }
    }
  }
}

// 全局线程池实例
const forkPool = new ForkPool(10); // 假设线程池最大并发为 10

export function runVideoGetInitCoverInFork({
  videoPath,
  size = '1920x1080',
  folderPath = IMAGE_AND_VIDEO_SCREENSHOT_PATH,
  ipcOnceKey,
}: VideoGetInitCoverInForkProps) {
  return forkPool.runTask({
    videoPath,
    size,
    folderPath,
    ipcOnceKey,
  });
}
