import type { Request, Response } from 'express';
import type { MdxpHandlerDeps } from './mdxpHandlers';
import {
  MDXP_EVENT_HEARTBEAT_MS,
  MDXP_EVENT_INTERVAL_MS,
  MDXP_NOTIFICATIONS,
} from './mdxpProtocol';
import {
  toDetailFromSummary,
  toMdxpStats,
  toMdxpTask,
  toProgressPhase,
} from './mdxpTaskMapper';
import type { BridgeTaskDetail } from './types';

/** 事件流选项 */
export interface MdxpSseOptions {
  /** 处理器依赖 */
  deps: MdxpHandlerDeps;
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

/** 读取任务详情 */
const readDetails = async (
  deps: MdxpHandlerDeps,
): Promise<BridgeTaskDetail[]> => {
  const tasks = deps.tasks;
  if (!tasks) {
    return [];
  }
  if (tasks.details) {
    return tasks.details();
  }
  const result = await tasks.list('all');
  return result.tasks.map(toDetailFromSummary);
};

/**
 * 挂载 MDXP 事件流
 * 固定间隔轮询任务状态，连接关闭时清理定时器
 * @param options 事件选项
 */
export const attachMdxpEvents = async (
  options: MdxpSseOptions,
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
  const finished = new Set<string>();
  let lastStats = '';
  let running = false;
  let closed = false;

  /** 推送一轮状态 */
  const tick = async (): Promise<void> => {
    if (running || closed || res.writableEnded) {
      return;
    }
    running = true;
    try {
      const tasks = (await readDetails(deps)).map(toMdxpTask);
      for (const task of tasks) {
        const signature = `${task.status}:${task.bytesDone}:${task.speedBps}:${task.error ?? ''}`;
        if (signatures.get(task.id) !== signature) {
          signatures.set(task.id, signature);
          sendEvent(res, MDXP_NOTIFICATIONS.taskProgress, {
            taskId: task.id,
            bytesDone: task.bytesDone,
            bytesTotal: task.bytesTotal,
            speedBps: task.speedBps,
            etaSec: task.etaSec,
            phase: toProgressPhase(task.status),
          });
        }
        if (task.status === 'completed' && !finished.has(task.id)) {
          finished.add(task.id);
          sendEvent(res, MDXP_NOTIFICATIONS.taskCompleted, {
            taskId: task.id,
            filePath: task.finalPath,
            durationMs: 0,
          });
        }
        if (task.status === 'error' && !finished.has(task.id)) {
          finished.add(task.id);
          sendEvent(res, MDXP_NOTIFICATIONS.taskError, {
            taskId: task.id,
            code: task.errorCode ?? 'TASK_ERROR',
            message: task.error ?? '任务失败',
          });
        }
      }
      const stats = toMdxpStats(tasks);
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
  }, MDXP_EVENT_INTERVAL_MS);
  timer.unref?.();
  const heartbeat = setInterval(() => {
    if (!closed && !res.writableEnded) {
      res.write(': ping\n\n');
    }
  }, MDXP_EVENT_HEARTBEAT_MS);
  heartbeat.unref?.();

  /** 清理事件流资源 */
  const cleanup = (): void => {
    if (closed) {
      return;
    }
    closed = true;
    clearInterval(timer);
    clearInterval(heartbeat);
    if (!res.writableEnded) {
      res.end();
    }
  };
  req.on('close', cleanup);
  res.on('close', cleanup);
};
