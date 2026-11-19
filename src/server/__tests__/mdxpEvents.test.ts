/**
 * @jest-environment node
 */
import http from 'node:http';
import { MDXP_NOTIFICATIONS } from '../mdxp/constants';
import { closeMdxpEventStreams } from '../mdxp/sse';
import { startHarness, task } from './helpers/serverHarness';

/** 认证头 */
const AUTH = { authorization: 'Bearer secret-token' };

/** SSE 事件 */
interface SseEvent {
  /** 事件名 */
  event: string;
  /** 事件载荷 */
  data: Record<string, unknown>;
}

/**
 * 解析单个 SSE 数据块
 * @param block 数据块
 * @returns 事件或 null
 */
const parseBlock = (block: string): SseEvent | null => {
  const lines = block.split('\n');
  const eventLine = lines.find((line) => line.startsWith('event: '));
  const dataLine = lines.find((line) => line.startsWith('data: '));
  if (!eventLine || !dataLine) {
    return null;
  }
  try {
    const raw: unknown = JSON.parse(dataLine.slice('data: '.length));
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      return null;
    }
    return {
      event: eventLine.slice('event: '.length).trim(),
      data: raw as Record<string, unknown>,
    };
  } catch {
    return null;
  }
};

/**
 * 读取 SSE 事件直到满足结束条件
 * @param port 端口
 * @param isDone 结束条件
 * @param timeoutMs 超时时间
 * @returns 已读取事件
 */
const readEvents = (
  port: number,
  isDone: (events: SseEvent[]) => boolean,
  timeoutMs = 5000,
): Promise<SseEvent[]> => {
  return new Promise((resolve, reject) => {
    const events: SseEvent[] = [];
    let buffer = '';
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (callback: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer) {
        clearTimeout(timer);
      }
      callback();
    };
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: '/mdxp/events',
        method: 'GET',
        headers: { ...AUTH, accept: 'text/event-stream' },
      },
      (res) => {
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          buffer += chunk;
          let index = buffer.indexOf('\n\n');
          while (index >= 0) {
            const parsed = parseBlock(buffer.slice(0, index));
            buffer = buffer.slice(index + 2);
            if (parsed) {
              events.push(parsed);
            }
            index = buffer.indexOf('\n\n');
          }
          if (!settled && isDone(events)) {
            finish(() => {
              req.destroy();
              resolve(events);
            });
          }
        });
      },
    );
    timer = setTimeout(() => {
      finish(() => {
        req.destroy();
        reject(new Error('SSE 读取超时'));
      });
    }, timeoutMs);
    req.on('error', (error) => {
      finish(() => reject(error));
    });
    req.end();
  });
};

describe('mdxp sse', () => {
  it('推送标准阶段、数字时长与标准统计字段', async () => {
    const harness = await startHarness();
    const active = { ...task, gid: 'active-task', status: 'active' };
    const done = {
      ...task,
      gid: 'done-task',
      status: 'complete',
      completedLength: 100,
      progress: 100,
      files: [
        {
          index: 1,
          path: '/downloads/file.zip',
          length: 100,
          completedLength: 100,
          selected: true,
          uris: [],
        },
      ],
    };
    harness.listTasks.mockResolvedValue([active, done]);
    try {
      const events = await readEvents(harness.port, (items) => {
        const hasActive = items.some(
          (item) =>
            item.event === MDXP_NOTIFICATIONS.taskProgress &&
            item.data.taskId === 'active-task',
        );
        const hasDone = items.some(
          (item) =>
            item.event === MDXP_NOTIFICATIONS.taskProgress &&
            item.data.taskId === 'done-task',
        );
        const hasCompleted = items.some(
          (item) =>
            item.event === MDXP_NOTIFICATIONS.taskCompleted &&
            item.data.taskId === 'done-task',
        );
        const hasStats = items.some(
          (item) => item.event === MDXP_NOTIFICATIONS.stats,
        );
        return hasActive && hasDone && hasCompleted && hasStats;
      });

      const activeProgress = events.find(
        (item) =>
          item.event === MDXP_NOTIFICATIONS.taskProgress &&
          item.data.taskId === 'active-task',
      );
      const doneProgress = events.find(
        (item) =>
          item.event === MDXP_NOTIFICATIONS.taskProgress &&
          item.data.taskId === 'done-task',
      );
      const completedEvent = events.find(
        (item) =>
          item.event === MDXP_NOTIFICATIONS.taskCompleted &&
          item.data.taskId === 'done-task',
      );
      const statsEvent = events.find(
        (item) => item.event === MDXP_NOTIFICATIONS.stats,
      );

      expect(activeProgress?.data.phase).toBe('downloading');
      expect(doneProgress?.data.phase).toBe('finalizing');
      expect(typeof completedEvent?.data.durationMs).toBe('number');
      expect(completedEvent?.data.durationMs).toBe(0);
      expect(completedEvent?.data.filePath).toBe('/downloads/file.zip');
      expect(statsEvent?.data).toMatchObject({
        downloadSpeed: 1024,
        uploadSpeed: 32,
        numActive: 2,
        numWaiting: 3,
        numStopped: 4,
        totalDownloadSpeed: 1024,
        totalUploadSpeed: 32,
        activeTasks: 2,
        waitingTasks: 3,
        stoppedTasks: 4,
      });
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  }, 10000);

  it('任务被取消后推送 $/task/cancelled 且只推一次', async () => {
    const harness = await startHarness();
    let cancelled = false;
    harness.listTasks.mockImplementation(async () => (cancelled ? [] : [{ ...task, gid: 'active-task', status: 'active' }]));
    const seen: SseEvent[] = [];
    const request1 = http.request(
      {
        host: '127.0.0.1',
        port: harness.port,
        path: '/mdxp/events',
        method: 'GET',
        headers: { ...AUTH, accept: 'text/event-stream' },
      },
      (res) => {
        let buffer = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          buffer += chunk;
          let index = buffer.indexOf('\n\n');
          while (index >= 0) {
            const parsed = parseBlock(buffer.slice(0, index));
            buffer = buffer.slice(index + 2);
            if (parsed) {
              seen.push(parsed);
            }
            index = buffer.indexOf('\n\n');
          }
        });
      },
    );
    try {
      request1.end();
      await new Promise((resolve) => setTimeout(resolve, 300));
      cancelled = true;
      await new Promise((resolve) => setTimeout(resolve, 2600));
      const cancelEvents = seen.filter(
        (item) => item.event === MDXP_NOTIFICATIONS.taskCancelled && item.data.taskId === 'active-task',
      );
      expect(cancelEvents).toHaveLength(1);
      expect(cancelEvents[0]?.data.bytesDone).toBe(task.completedLength);
    } finally {
      request1.destroy();
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  }, 10000);

  it('headless 关闭时结束全部事件流（无悬挂连接）', async () => {
    const harness = await startHarness();
    const request1 = http.request(
      {
        host: '127.0.0.1',
        port: harness.port,
        path: '/mdxp/events',
        method: 'GET',
        headers: { ...AUTH, accept: 'text/event-stream' },
      },
      () => undefined,
    );
    try {
      request1.end();
      await new Promise((resolve) => setTimeout(resolve, 300));
      const ended = new Promise<void>((resolve) => {
        request1.on('close', () => resolve());
      });
      closeMdxpEventStreams();
      await ended;
    } finally {
      request1.destroy();
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  }, 10000);
});
