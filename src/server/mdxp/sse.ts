import type { Request, Response } from 'express';
import type { RouteDeps } from '../routes/deps';
import { MDXP_NOTIFICATIONS } from './constants';
import { toMdxpStats } from './statsMapper';
import { toMdxpTask } from './taskMapper';
import type {
  MdxpProgressPhase,
  MdxpTask,
  MdxpTaskStatus,
} from './types';

/** 八值任务状态到四值进度阶段的映射 */
const PROGRESS_PHASE: Record<MdxpTaskStatus, MdxpProgressPhase> = {
  queued: 'queued',
  fetching_metadata: 'queued',
  paused: 'queued',
  downloading: 'downloading',
  seeding: 'downloading',
  finalizing: 'finalizing',
  completed: 'finalizing',
  error: 'finalizing',
};

/**
 * 将任务状态映射为事件流进度阶段
 * @param status 任务状态
 * @returns 四值进度阶段
 */
export const toProgressPhase = (
  status: MdxpTaskStatus,
): MdxpProgressPhase => PROGRESS_PHASE[status];

/** 事件上下文 */
interface MdxpEventOptions {
  /** 路由依赖 */
  deps: RouteDeps;
  /** 请求 */
  req: Request;
  /** 响应 */
  res: Response;
}

/** 发送 SSE 帧 */
const sendEvent = (res: Response, event: string, data: unknown): void => {
  if (res.writableEnded) {
    return;
  }
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
};

/** 任务进度载荷 */
const toProgress = (task: MdxpTask): Record<string, unknown> => ({
  taskId: task.id,
  bytesDone: task.bytesDone,
  bytesTotal: task.bytesTotal,
  speedBps: task.speedBps,
  etaSec: task.etaSec,
  phase: toProgressPhase(task.status),
});

/**
 * 挂载 MDXP 事件流
 * 使用 1 秒轮询真实任务状态，避免依赖宿主事件总线
 * @param options 事件选项
 */
export const attachMdxpEvents = async (
  options: MdxpEventOptions,
): Promise<void> => {
  const { deps, req, res } = options;
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-store');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  res.write(': connected\n\n');

  const signatures = new Map<string, string>();
  const completed = new Set<string>();
  let lastStats = '';
  let running = false;

  /** 推送一轮状态 */
  const tick = async (): Promise<void> => {
    if (running || res.writableEnded) {
      return;
    }
    running = true;
    try {
      const tasks = await deps.core.listTasks({
        status: 'all',
        offset: 0,
        limit: deps.config.maxTaskQuery,
      });
      const mapped = tasks.map(toMdxpTask);
      for (const task of mapped) {
        const signature = `${task.status}:${task.bytesDone}:${task.speedBps}:${task.error ?? ''}`;
        if (signatures.get(task.id) !== signature) {
          signatures.set(task.id, signature);
          sendEvent(res, MDXP_NOTIFICATIONS.taskProgress, toProgress(task));
        }
        if (task.status === 'completed' && !completed.has(task.id)) {
          completed.add(task.id);
          sendEvent(res, MDXP_NOTIFICATIONS.taskCompleted, {
            taskId: task.id,
            filePath: task.finalPath,
            durationMs: 0,
          });
        }
        if (task.status === 'error' && !completed.has(task.id)) {
          completed.add(task.id);
          sendEvent(res, MDXP_NOTIFICATIONS.taskError, {
            taskId: task.id,
            code: task.errorCode ?? 'TASK_ERROR',
            message: task.error ?? '任务失败',
          });
        }
      }
      const stats = toMdxpStats(await deps.core.getStats());
      const serialized = JSON.stringify(stats);
      if (serialized !== lastStats) {
        lastStats = serialized;
        sendEvent(res, MDXP_NOTIFICATIONS.stats, stats);
      }
    } catch (error) {
      sendEvent(res, MDXP_NOTIFICATIONS.taskError, {
        taskId: '',
        code: 'STREAM_ERROR',
        message: error instanceof Error ? error.message : '事件流读取失败',
      });
    } finally {
      running = false;
    }
  };

  await tick();
  const timer = setInterval(() => {
    void tick();
  }, 1000);
  timer.unref?.();
  const heartbeat = setInterval(() => {
    if (!res.writableEnded) {
      res.write(': ping\n\n');
    }
  }, 15000);
  heartbeat.unref?.();
  const cleanup = (): void => {
    clearInterval(timer);
    clearInterval(heartbeat);
    if (!res.writableEnded) {
      res.end();
    }
  };
  req.on('close', cleanup);
  res.on('close', cleanup);
};
