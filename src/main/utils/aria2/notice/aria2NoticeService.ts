import type EngineClient from '../core/EngineClient';
import { aria2Logger } from '../../logger';
import {
  buildOperationPayload,
  isTerminalStatus,
  NOTICE_KEYS,
  readTaskSnapshot,
  TASK_LIST_LIMIT,
  toArray,
  type DownloadOperationNotice,
  type TaskSnapshot,
} from './aria2NoticeModel';
import {
  Aria2TaskNoticeAggregator,
  type EmitDownloadNotice,
} from './aria2TaskNoticeAggregator';

/** 默认轮询间隔（毫秒） */
const DEFAULT_POLL_INTERVAL_MS = 2000;

/** 连续失败阈值 */
const FAILURE_THRESHOLD = 2;

/** 服务依赖 */
export interface DownloadNoticeServiceOptions {
  /** 获取当前引擎客户端 */
  getEngineClient: () => EngineClient | undefined;
  /** 通知发送函数 */
  emit: EmitDownloadNotice;
  /** 轮询间隔 */
  pollIntervalMs?: number;
  /** 聚合窗口 */
  aggregateWindowMs?: number;
}

/** 下载通知服务：全局监听任务终态并汇聚操作结果 */
export class DownloadNoticeService {
  /** 任务状态基线 */
  private knownStatus = new Map<string, string>();

  /** 已通知终态任务 */
  private notifiedTerminal = new Set<string>();

  /** 终态聚合器 */
  private readonly aggregator: Aria2TaskNoticeAggregator;

  /** 轮询定时器 */
  private timer: ReturnType<typeof setInterval> | null = null;

  /** 是否正在轮询 */
  private polling = false;

  /** 是否已完成首轮基线 */
  private seeded = false;

  /** 连续失败次数 */
  private failureCount = 0;

  /** 引擎是否处于异常通知态 */
  private engineDown = false;

  /** 发送函数 */
  private readonly emit: EmitDownloadNotice;

  constructor(private readonly options: DownloadNoticeServiceOptions) {
    this.emit = options.emit;
    this.aggregator = new Aria2TaskNoticeAggregator(
      this.emit,
      options.aggregateWindowMs,
    );
  }

  /** 启动全局监听 */
  start(): void {
    if (this.timer) {
      return;
    }
    this.seeded = false;
    this.failureCount = 0;
    this.engineDown = false;
    this.knownStatus.clear();
    this.notifiedTerminal.clear();
    void this.poll();
    this.timer = setInterval(() => {
      void this.poll();
    }, this.options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS);
  }

  /** 停止监听并丢弃待发送事件 */
  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.aggregator.stop();
    this.polling = false;
    this.seeded = false;
    this.knownStatus.clear();
    this.notifiedTerminal.clear();
  }

  /** 上报用户操作结果 */
  notifyOperation(input: DownloadOperationNotice): void {
    this.emit(buildOperationPayload(input));
  }

  /** 拉取任务状态 */
  private async poll(): Promise<void> {
    if (this.polling) {
      return;
    }
    this.polling = true;
    try {
      const client = this.options.getEngineClient();
      if (!client) {
        throw new Error('Aria2 RPC 客户端未初始化');
      }
      const [active, waiting, stopped] = await Promise.all([
        client.fetchActiveTaskList({ keys: NOTICE_KEYS }),
        client.fetchWaitingTaskList({
          num: TASK_LIST_LIMIT,
          keys: NOTICE_KEYS,
        }),
        client.fetchStoppedTaskList({
          num: TASK_LIST_LIMIT,
          keys: NOTICE_KEYS,
        }),
      ]);
      const tasks = [...toArray(active), ...toArray(waiting), ...toArray(stopped)]
        .map(readTaskSnapshot)
        .filter((task): task is TaskSnapshot => task !== null);
      this.handlePollSuccess(tasks);
    } catch (error) {
      this.handlePollFailure(error);
    } finally {
      this.polling = false;
    }
  }

  /** 处理轮询成功 */
  private handlePollSuccess(tasks: TaskSnapshot[]): void {
    this.failureCount = 0;
    if (this.engineDown) {
      this.engineDown = false;
      this.emit({
        kind: 'engine',
        ok: true,
        title: '下载引擎已恢复',
        body: '任务列表已恢复更新',
        speech: '下载引擎已恢复',
      });
    }
    if (!this.seeded) {
      this.seedBaseline(tasks);
      return;
    }
    this.consumeTasks(tasks);
  }

  /** 建立历史任务基线（启动时不补发旧任务通知） */
  private seedBaseline(tasks: TaskSnapshot[]): void {
    for (const task of tasks) {
      this.knownStatus.set(task.gid, task.status);
      if (isTerminalStatus(task.status)) {
        this.notifiedTerminal.add(task.gid);
      }
    }
    this.seeded = true;
  }

  /** 消费任务状态变化 */
  private consumeTasks(tasks: TaskSnapshot[]): void {
    const nextKnown = new Map<string, string>();
    const nextNotified = new Set<string>();
    for (const task of tasks) {
      const previous = this.knownStatus.get(task.gid);
      const terminal = isTerminalStatus(task.status);
      if (!terminal) {
        this.notifiedTerminal.delete(task.gid);
      } else if (!this.notifiedTerminal.has(task.gid)) {
        const shouldNotify = !previous || !isTerminalStatus(previous);
        if (shouldNotify) {
          this.aggregator.push({
            ok: task.status === 'complete',
            name: task.name,
            error: task.error,
          });
        }
        this.notifiedTerminal.add(task.gid);
      }
      nextKnown.set(task.gid, task.status);
      if (this.notifiedTerminal.has(task.gid)) {
        nextNotified.add(task.gid);
      }
    }
    this.knownStatus = nextKnown;
    this.notifiedTerminal = nextNotified;
  }

  /** 处理轮询失败 */
  private handlePollFailure(error: unknown): void {
    this.failureCount += 1;
    if (this.failureCount < FAILURE_THRESHOLD || this.engineDown) {
      return;
    }
    this.engineDown = true;
    const message = error instanceof Error ? error.message : String(error);
    aria2Logger.warn('[Aria2-Notice] 任务列表轮询失败:', message);
    this.emit({
      kind: 'engine',
      ok: false,
      title: '下载引擎连接异常',
      body: '任务列表可能无法更新',
      speech: '下载引擎连接异常',
    });
  }

}
