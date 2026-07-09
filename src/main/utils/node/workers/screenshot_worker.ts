import { Worker } from 'worker_threads';
import { IMAGE_AND_VIDEO_SCREENSHOT_PATH } from '../../../config/folderAssets';
import { getFfmpegPath } from '../ffmpeg';
import { NODE_WORKER_VIDEO_SCREENSHOT_WORKER } from '../../../config/config';
import windowClass from '../../nodeServer/mainWindow';

export type VideoGetCoverReturn = {
  fileName: string;
  filePath: string;
};

export type VideoGetInitCoverInWorkerProps = {
  videoPath: string;
  size?: string;
  folderPath?: string;
  ipcOnceKey: string;
  type?: 'fork' | 'worker';
};

type TaskQueue = {
  task: VideoGetInitCoverInWorkerProps;
  resolve: () => void;
  reject: (e?: Error) => void;
};

// 线程池类
class WorkerPool {
  private poolSize: number; // 线程池大小
  private activeWorkers: number; // 当前活动的线程数
  private taskQueue: TaskQueue[]; // 等待执行的任务队列

  constructor(poolSize: number) {
    this.poolSize = poolSize;
    this.activeWorkers = 0;
    this.taskQueue = [];
  }

  // 执行任务并限制并发
  public runTask(task: VideoGetInitCoverInWorkerProps): Promise<void> {
    return new Promise((resolve, reject) => {
      // info 线程池小于并发限制 - 直接执行
      if (this.activeWorkers < this.poolSize) {
        this.activeWorkers++;
        this.executeTask(task, resolve, reject);
      } else {
        // info 线程池大于并发限制 - 延后执行
        this.taskQueue.push({ task, resolve, reject });
      }
    });
  }

  // 执行任务
  private executeTask(
    task: VideoGetInitCoverInWorkerProps,
    resolve: () => void,
    reject: (e?: Error) => void
  ) {
    const { ffmpegPath } = getFfmpegPath();

    const worker = new Worker(NODE_WORKER_VIDEO_SCREENSHOT_WORKER, {
      workerData: {
        videoPath: task.videoPath,
        size: task.size,
        folderPath: task.folderPath,
        ffmpegPath,
        ipcOnceKey: task.ipcOnceKey,
      },
    });

    worker.on('message', (data) => {
      if (windowClass.mainWindow) {
        windowClass.mainWindow.webContents.send(task.ipcOnceKey, [data]);
      }
      resolve();
      this.afterTaskFinish();
    });

    worker.on('error', (e) => {
      reject(e);
      this.afterTaskFinish();
    });

    worker.on('exit', (code) => {
      if (code !== 0) {
        reject(new Error(`Worker stopped with exit code ${code}`));
      }
      this.afterTaskFinish();
    });
  }

  // 任务完成后更新状态并尝试执行排队的任务
  private afterTaskFinish() {
    this.activeWorkers--;
    if (this.taskQueue.length > 0) {
      const nextTask = this.taskQueue.shift();
      if (nextTask) {
        this.executeTask(nextTask.task, nextTask.resolve, nextTask.reject);
      }
    }
  }
}

// 全局线程池实例
const workerPool = new WorkerPool(10); // 假设线程池最大并发为 10

export function runVideoGetInitCoverInWorker({
  videoPath,
  size = '1920x1080',
  folderPath = IMAGE_AND_VIDEO_SCREENSHOT_PATH,
  ipcOnceKey,
}: VideoGetInitCoverInWorkerProps) {
  return workerPool.runTask({
    videoPath,
    size,
    folderPath,
    ipcOnceKey,
  });
}
