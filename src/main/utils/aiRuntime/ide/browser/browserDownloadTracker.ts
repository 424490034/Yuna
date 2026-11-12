// info 内嵌浏览器下载跟踪：按会话登记 will-download，记录进度并支持按 id 等待/取消
// info 仅依赖 Electron 类型与 node:path，状态机可在测试中用事件替身驱动

import * as path from 'node:path';
import type { DownloadItem, Session } from 'electron';

/** 下载状态（与 Electron DownloadItem 状态一致） */
export type BrowserDownloadState =
  | 'progressing'
  | 'completed'
  | 'cancelled'
  | 'interrupted';

/** 面向模型读取的下载记录 */
export interface BrowserDownloadRecord {
  /** 下载 id（会话内自增序号生成） */
  id: string;
  /** 下载来源 URL */
  url: string;
  /** 建议文件名 */
  filename: string;
  /** 当前状态 */
  state: BrowserDownloadState;
  /** 总字节数（未知为 0） */
  totalBytes: number;
  /** 已接收字节数 */
  receivedBytes: number;
  /** 落盘绝对路径 */
  savePath: string;
  /** 完成时间（未完成或失败为 null） */
  completedAt: string | null;
}

/** 等待下载的结果 */
export interface BrowserDownloadWaitResult {
  /** 命中的记录（未找到为 null） */
  record: BrowserDownloadRecord | null;
  /** 是否超时 */
  timedOut: boolean;
}

/** 下载跟踪器对外能力 */
export interface BrowserDownloadTracker {
  /** 列出下载记录（新记录在前） */
  list(limit?: number): BrowserDownloadRecord[];
  /** 按 id 读取记录 */
  get(id: string): BrowserDownloadRecord | null;
  /** 等待指定 id（缺省为最近一次）完成 */
  wait(id: string | undefined, timeoutMs: number): Promise<BrowserDownloadWaitResult>;
  /** 取消指定下载 */
  cancel(id: string): boolean;
  /** 更新缺省落盘目录 */
  setDownloadDir(dir: string | null): void;
}

/** 等待器（id 为 null 时绑定下一个开始的下载） */
type DownloadWaiter = {
  id: string | null;
  resolve: (result: BrowserDownloadWaitResult) => void;
  timer: NodeJS.Timeout;
};

/** 归一化 Electron 下载状态 */
function normalizeDownloadState(raw: string): BrowserDownloadState {
  return raw === 'completed' || raw === 'cancelled' || raw === 'interrupted'
    ? raw
    : 'progressing';
}

/** 清理文件名中的路径分隔符与非法字符 */
function sanitizeFilename(raw: string): string {
  const base = path.basename(String(raw ?? '').trim()) || 'download';
  const printable = Array.from(base)
    .map((char) => (char.charCodeAt(0) < 32 ? '_' : char))
    .join('');
  return printable.replace(/[<>:"/\\|?*]/g, '_');
}

/** 下载跟踪器实现（事件驱动状态机） */
class DownloadTrackerImpl implements BrowserDownloadTracker {
  /** id 到下载记录的映射（插入顺序即下载顺序） */
  private readonly records = new Map<string, BrowserDownloadRecord>();
  /** id 到 Electron 下载项的映射（仅进行中的下载保留） */
  private readonly items = new Map<string, DownloadItem>();
  /** 等待下载完成的等待器列表 */
  private readonly waiters: DownloadWaiter[] = [];
  /** 缺省落盘目录（null 时保持 Electron 默认行为） */
  private downloadDir: string | null = null;
  /** 会话内下载序号（用于生成稳定 id） */
  private seq = 0;

  /** 更新缺省落盘目录 */
  setDownloadDir(dir: string | null): void {
    this.downloadDir = dir;
  }

  /** 列出下载记录（新记录在前，可按条数截断） */
  list(limit?: number): BrowserDownloadRecord[] {
    const all = Array.from(this.records.values()).reverse();
    if (typeof limit !== 'number' || !Number.isFinite(limit) || limit <= 0) {
      return all;
    }
    return all.slice(0, Math.floor(limit));
  }

  /** 按 id 读取下载记录 */
  get(id: string): BrowserDownloadRecord | null {
    return this.records.get(id) ?? null;
  }

  /** 从安装选项同步落盘目录（仅接受有效目录） */
  setDownloadDirFromOptions(dir: string | null | undefined): void {
    if (dir) {
      this.downloadDir = dir;
    }
  }

  /** 处理 will-download：登记记录并接管落盘路径 */
  handleWillDownload(item: DownloadItem): void {
    this.seq += 1;
    const id = `download-${Date.now().toString(36)}-${this.seq}`;
    const filename = sanitizeFilename(item.getFilename());
    let savePath = item.getSavePath();
    if (!savePath && this.downloadDir) {
      savePath = path.join(this.downloadDir, filename);
      try {
        item.setSavePath(savePath);
      } catch {
        // info 保存路径设置失败时保留原路径，后续仍按 Electron 默认流程记录
      }
    }
    const record: BrowserDownloadRecord = {
      id,
      url: item.getURL(),
      filename,
      state: normalizeDownloadState(item.getState()),
      totalBytes: item.getTotalBytes(),
      receivedBytes: item.getReceivedBytes(),
      savePath,
      completedAt: null,
    };
    this.records.set(id, record);
    this.items.set(id, item);
    // info 新下载绑定尚未指定 id 的等待器，避免误等更早的记录
    for (const waiter of this.waiters) {
      if (waiter.id === null) {
        waiter.id = id;
      }
    }
    item.on('updated', () => this.refresh(id, record));
    item.on('done', (_event, state) => {
      record.state = normalizeDownloadState(String(state));
      record.completedAt = new Date().toISOString();
      this.refresh(id, record);
      this.items.delete(id);
      this.resolveWaiters(record);
    });
  }

  /** 刷新记录中的进度字段 */
  private refresh(id: string, record: BrowserDownloadRecord): void {
    const item = this.items.get(id);
    if (!item) {
      return;
    }
    record.state = normalizeDownloadState(item.getState());
    record.totalBytes = item.getTotalBytes();
    record.receivedBytes = item.getReceivedBytes();
    record.savePath = item.getSavePath() || record.savePath;
  }

  /** 完成时唤醒匹配的等待器 */
  private resolveWaiters(record: BrowserDownloadRecord): void {
    for (let index = this.waiters.length - 1; index >= 0; index -= 1) {
      const waiter = this.waiters[index];
      if (waiter.id === record.id) {
        clearTimeout(waiter.timer);
        this.waiters.splice(index, 1);
        waiter.resolve({ record, timedOut: false });
      }
    }
  }

  /** 等待指定 id（缺省最近一次）下载完成，超时或未知 id 如实返回 */
  wait(id: string | undefined, timeoutMs: number): Promise<BrowserDownloadWaitResult> {
    const targetId = id ?? this.list(1)[0]?.id ?? null;
    const existing = targetId ? this.records.get(targetId) : null;
    if (existing && existing.state !== 'progressing') {
      return Promise.resolve({ record: existing, timedOut: false });
    }
    if (id && !existing) {
      return Promise.resolve({ record: null, timedOut: false });
    }
    return new Promise<BrowserDownloadWaitResult>((resolve) => {
      const timer = setTimeout(() => {
        const index = this.waiters.findIndex((item) => item.resolve === resolve);
        if (index >= 0) {
          this.waiters.splice(index, 1);
        }
        resolve({ record: existing ?? null, timedOut: true });
      }, Math.max(1, timeoutMs));
      this.waiters.push({ id: targetId, resolve, timer });
    });
  }

  /** 取消指定下载（记录已结束或不存在时返回 false） */
  cancel(id: string): boolean {
    const item = this.items.get(id);
    if (!item) {
      return false;
    }
    item.cancel();
    return true;
  }
}

/** 按会话缓存跟踪器（同一 session 只注册一次 will-download） */
const trackersBySession = new WeakMap<Session, DownloadTrackerImpl>();

/**
 * 安装或更新会话下载跟踪
 * @param session Electron 会话
 * @param options.downloadDir 缺省落盘目录（缺省保持 Electron 原生行为）
 */
export function installBrowserDownloadTracker(
  session: Session,
  options?: { downloadDir?: string | null },
): BrowserDownloadTracker {
  let tracker = trackersBySession.get(session);
  if (!tracker) {
    tracker = new DownloadTrackerImpl();
    trackersBySession.set(session, tracker);
    session.on('will-download', (_event, item) => {
      tracker?.handleWillDownload(item);
    });
  }
  tracker.setDownloadDirFromOptions(options?.downloadDir);
  return tracker;
}

/** 解析下载落盘目录（工作区优先，否则系统临时目录） */
export function resolveBrowserDownloadDir(workspaceRoot: string | null): string {
  return workspaceRoot
    ? path.join(workspaceRoot, '.yuna', 'downloads')
    : path.join(process.env.TEMP ?? process.env.TMP ?? '/tmp', 'yuna-downloads');
}
