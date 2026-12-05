import type {
  Aria2NotificationCategory,
  Aria2NotificationSeverity,
  Aria2TaskStatus,
} from '../types/monitor';

/** 任务通知输入 */
export interface Aria2TaskNoticeInput {
  /** 通知分类 */
  category: Aria2NotificationCategory;
  /** 通知级别 */
  severity: Aria2NotificationSeverity;
  /** 标题 */
  title: string;
  /** 正文 */
  body: string;
  /** 任务标识 */
  gid: string;
}

/** 下载中心任务状态 */
export interface DownloadCenterTaskState {
  /** 归一化状态（如实保留暂停与等待，不做语义合并） */
  state:
    | 'progressing'
    | 'paused'
    | 'waiting'
    | 'completed'
    | 'cancelled'
    | 'interrupted';
  /** 目标文件路径 */
  savePath?: string;
  /** 总字节数 */
  totalBytes?: number;
  /** 已接收字节数 */
  receivedBytes?: number;
  /** 完成时间 */
  completedAt?: string | null;
  /** 失败原因 */
  error?: string;
}

/** 任务通知接收器 */
type TaskNoticeSink = (input: Aria2TaskNoticeInput) => void;

/** 下载中心任务状态解析器 */
type TaskStateResolver = (taskId: string) => DownloadCenterTaskState | null;

/** 当前任务通知接收器 */
let noticeSink: TaskNoticeSink | null = null;

/** 当前下载中心任务状态解析器 */
let stateResolver: TaskStateResolver | null = null;

/**
 * 注册任务通知接收器
 * @param sink 接收器
 */
export const setTaskNoticeSink = (sink: TaskNoticeSink | null): void => {
  noticeSink = sink;
};

/**
 * 写入任务通知；接收器未注册时输出降级告警并丢弃
 * @param input 通知输入
 */
export const publishTaskNotice = (input: Aria2TaskNoticeInput): void => {
  if (!noticeSink) {
    // 接收器注册前到达的通知无法投递，输出告警避免静默丢失
    console.warn('[aria2] 任务通知接收器未注册，通知已丢弃:', input.title);
    return;
  }
  noticeSink(input);
};

/**
 * 注册下载中心任务状态解析器
 * @param resolver 解析器
 */
export const setDownloadCenterTaskStateResolver = (
  resolver: TaskStateResolver | null,
): void => {
  stateResolver = resolver;
};

/**
 * 查询下载中心任务状态
 * @param taskId 任务标识
 * @returns 任务状态
 */
export const resolveDownloadCenterTaskState = (
  taskId: string,
): DownloadCenterTaskState | null => stateResolver?.(taskId) ?? null;

/** 把 aria2 任务状态映射为下载中心状态 */
export const mapAria2State = (
  status: Aria2TaskStatus,
): DownloadCenterTaskState['state'] => {
  if (status === 'complete') {
    return 'completed';
  }
  if (status === 'error') {
    return 'interrupted';
  }
  if (status === 'removed') {
    return 'cancelled';
  }
  // 暂停与等待态如实映射，避免语义损失
  if (status === 'paused') {
    return 'paused';
  }
  if (status === 'waiting') {
    return 'waiting';
  }
  return 'progressing';
};
