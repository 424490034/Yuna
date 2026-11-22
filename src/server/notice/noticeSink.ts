import type { TaskDto } from '../core/types';
import type {
  NotificationInsertInput,
  NotificationRecord,
} from '../history/types';
import {
  buildTaskTerminalNotification,
  isNoticeCategoryEnabled,
  isNoticeUnread,
  type NoticePolicy,
} from './policy';
import { isWithinSilentHours } from './preferences';

/** 通知仓储写入能力 */
export interface NotificationRepository {
  /** 写入通知，重复幂等键返回 undefined */
  insertNotification(
    input: NotificationInsertInput,
  ): NotificationRecord | undefined;
}

/** 通知写入输入，静默与未读由策略统一补齐 */
export type NoticeEmitInput = Omit<
  NotificationInsertInput,
  'silent' | 'isRead'
> & {
  /** 调用方显式静默标记 */
  silent?: boolean;
};

/** 通知告警函数 */
export type NoticeWarn = (message: string, error?: unknown) => void;

/**
 * 通知 sink
 * 负责构建任务终态通知、应用静默策略并隔离写入失败
 */
export class NoticeSink {
  /** 通知仓储 */
  private readonly repository: NotificationRepository;
  /** 通知策略，支持运行时更新 */
  private policy: NoticePolicy;
  /** 告警函数 */
  private readonly warn: NoticeWarn;

  constructor(
    repository: NotificationRepository,
    policy: NoticePolicy,
    warn: NoticeWarn,
  ) {
    this.repository = repository;
    this.policy = policy;
    this.warn = warn;
  }

  /**
   * 更新通知策略
   * @param policy 新通知策略
   */
  setPolicy(policy: NoticePolicy): void {
    this.policy = policy;
  }

  /**
   * 按分类、静默时段与未读策略写入通知
   * 关闭的分类不写入；静默时段只标记静默，记录仍保留
   * 写入异常只记录日志，不影响下载主流程
   * @param input 通知输入
   * @returns 新通知或 null
   */
  emit(input: NoticeEmitInput): NotificationRecord | null {
    const policy = this.policy;
    if (!isNoticeCategoryEnabled(policy, input.category)) {
      return null;
    }
    const silent =
      Boolean(input.silent) ||
      policy.silent ||
      isWithinSilentHours(policy.silentHours, input.createTime);
    try {
      return (
        this.repository.insertNotification({
          ...input,
          silent,
          isRead: !isNoticeUnread(policy, silent),
        }) ?? null
      );
    } catch (error) {
      this.warn(
        `[yuna-server] 写入通知失败：${input.sourceKey}`,
        error,
      );
      return null;
    }
  }

  /**
   * 生成任务终态通知
   * @param task 任务快照
   * @param now 当前时间
   * @returns 新通知或 null
   */
  emitTaskTerminal(
    task: TaskDto,
    now = Date.now(),
  ): NotificationRecord | null {
    const build = buildTaskTerminalNotification(task, now);
    if (!build) {
      return null;
    }
    return this.emit(build);
  }
}
