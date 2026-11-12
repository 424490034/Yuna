import type { PetDownloadNoticePayload } from '../../petDesktop/petIdeEventBridge';

/** 任务终态通知输入 */
export interface Aria2TaskNotice {
  /** 是否成功完成 */
  ok: boolean;
  /** 任务展示名 */
  name: string;
  /** 失败原因（成功时为空） */
  error: string;
}

/** 下载通知发送函数 */
export type EmitDownloadNotice = (
  payload: Omit<PetDownloadNoticePayload, 'type'>,
) => void;

/** 聚合窗口（毫秒） */
const DEFAULT_WINDOW_MS = 1500;

/** 汇总时最多展示的文件名数量 */
const MAX_SUMMARY_NAMES = 3;

/** 单个文件名最大长度 */
const MAX_NAME_LENGTH = 30;

/** 截断文本 */
const truncate = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max)}…` : text;

/** 构建任务终态通知内容 */
const buildPayload = (items: Aria2TaskNotice[]): Omit<PetDownloadNoticePayload, 'type'> => {
  if (items.length === 1) {
    const item = items[0];
    return item.ok
      ? {
          kind: 'task',
          ok: true,
          title: '下载完成',
          body: item.name,
          speech: `下载完成：${item.name}`,
        }
      : {
          kind: 'task',
          ok: false,
          title: '下载失败',
          body: `${item.name}\n${item.error || '未知错误'}`,
          speech: `下载失败：${item.name}`,
        };
  }

  const successCount = items.filter((item) => item.ok).length;
  const failedCount = items.length - successCount;
  const names = items
    .slice(0, MAX_SUMMARY_NAMES)
    .map((item) => truncate(item.name, MAX_NAME_LENGTH))
    .join('、');
  const nameTail = items.length > MAX_SUMMARY_NAMES ? ` 等 ${items.length} 个` : '';
  const body = `${names}${nameTail}`;

  if (failedCount === 0) {
    return {
      kind: 'task',
      ok: true,
      title: `${items.length} 个任务已完成`,
      body,
      speech: `${items.length} 个下载任务已完成`,
    };
  }

  if (successCount === 0) {
    const firstError = items.find((item) => !item.ok && item.error)?.error ?? '';
    return {
      kind: 'task',
      ok: false,
      title: `${items.length} 个任务下载失败`,
      body: firstError ? `${body}\n${firstError}` : body,
      speech: `${items.length} 个下载任务失败`,
    };
  }

  const firstError = items.find((item) => !item.ok && item.error)?.error ?? '';
  return {
    kind: 'task',
    ok: false,
    title: '下载任务结果',
    body: `完成 ${successCount} 个，失败 ${failedCount} 个\n${body}${
      firstError ? `\n${firstError}` : ''
    }`,
    speech: `${items.length} 个下载任务，完成 ${successCount} 个，失败 ${failedCount} 个`,
  };
};

/** 任务终态通知聚合器（短窗口内合并，避免通知风暴） */
export class Aria2TaskNoticeAggregator {
  /** 待发送任务 */
  private pending: Aria2TaskNotice[] = [];

  /** 定时器 */
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly emit: EmitDownloadNotice,
    private readonly windowMs = DEFAULT_WINDOW_MS,
  ) {}

  /** 加入一条任务终态通知 */
  push(item: Aria2TaskNotice): void {
    this.pending.push(item);
    if (this.timer) {
      return;
    }
    this.timer = setTimeout(() => {
      this.flush();
    }, this.windowMs);
  }

  /** 立即发送当前聚合结果 */
  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.pending.length === 0) {
      return;
    }
    const items = this.pending;
    this.pending = [];
    this.emit(buildPayload(items));
  }

  /** 停止聚合并丢弃待发送事件 */
  stop(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.pending = [];
  }
}
