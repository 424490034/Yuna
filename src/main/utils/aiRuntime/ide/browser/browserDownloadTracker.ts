// info 内嵌浏览器下载跟踪：按会话登记 will-download，记录进度并支持按 id 等待/取消
// info 普通 HTTP 下载优先转交下载中心，转交失败时回退 Electron 原生下载

import * as path from 'node:path';
import type { DownloadItem, Session } from 'electron';
import {
  DownloadAttributor,
  type DownloadOwner,
} from './browserDownloadAttribution';

/** 下载状态（原生路径与 Electron DownloadItem 状态一致，转交路径扩展暂停/等待态） */
export type BrowserDownloadState =
  | 'progressing'
  | 'paused'
  | 'waiting'
  | 'completed'
  | 'cancelled'
  | 'interrupted';

/** 面向模型读取的下载记录 */
export interface BrowserDownloadRecord {
  /** 下载 id（会话内自增序号生成） */
  id: string;
  /** 下载来源 URL */
  url: string;
  /** 下载触发时的来源页面 URL（未提供为 undefined） */
  referrer?: string;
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
  /** 转交后的下载中心任务标识 */
  handoffTaskId?: string;
  /** 下载失败原因 */
  error?: string;
  /** 归因归属：发起该下载的受驱动标签（多标签场景用于区分来源） */
  owner?: DownloadOwner;
  /** 转交提交失败原因（独立保存，原生中断上报时不混用） */
  handoffError?: string;
  /** 本地已发起取消（阻止远端进行中状态回写本地） */
  cancelledByTracker?: boolean;
  /** 转交状态轮询已启动（防止重复建 watcher） */
  handoffWatched?: boolean;
}

/** 转交请求 */
export interface BrowserDownloadHandoffRequest {
  /** 下载来源 URL */
  url: string;
  /** 建议文件名 */
  filename: string;
  /** 来源页面 */
  referrer?: string;
  /** User-Agent */
  userAgent?: string;
  /** 会话 Cookie */
  cookies?: Array<{ name: string; value: string }>;
}

/** 转交结果 */
export interface BrowserDownloadHandoffResult {
  /** 下载中心任务标识 */
  taskId: string;
  /** 目标文件路径 */
  savePath?: string;
  /** 目标文件名 */
  filename?: string;
  /** 是否为重复提交 */
  duplicate?: boolean;
}

/** 转交任务状态 */
export interface BrowserDownloadHandoffState {
  /** 下载状态 */
  state: BrowserDownloadState;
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

/** 下载中心转交能力 */
export interface BrowserDownloadHandoff {
  /** 提交下载任务 */
  submit: (
    request: BrowserDownloadHandoffRequest,
  ) => Promise<BrowserDownloadHandoffResult>;
  /** 查询转交任务状态 */
  resolve: (taskId: string) => BrowserDownloadHandoffState | null;
  /** 取消转交任务 */
  cancel?: (taskId: string) => void;
}

/** 浏览器下载事件类型 */
export type BrowserDownloadEventType =
  | 'added'
  | 'started'
  | 'completed'
  | 'failed'
  | 'cancelled';

/** 浏览器下载事件 */
export interface BrowserDownloadEvent {
  /** 事件类型 */
  type: BrowserDownloadEventType;
  /** 下载记录 */
  record: BrowserDownloadRecord;
  /** 失败原因 */
  error?: string;
}

/** 跟踪器安装参数 */
export interface BrowserDownloadTrackerOptions {
  /** 缺省落盘目录 */
  downloadDir?: string | null;
  /** 下载中心转交能力 */
  handoff?: BrowserDownloadHandoff;
  /** 下载事件回调 */
  onEvent?: (event: BrowserDownloadEvent) => void;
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

/** 判断是否为可转交的 HTTP(S) 地址 */
function isHttpDownload(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/** 读取会话 Cookie（失败时返回 undefined，不影响原生下载回退） */
async function readSessionCookies(
  session: Session,
  url: string,
): Promise<Array<{ name: string; value: string }> | undefined> {
  try {
    const cookies = await session.cookies.get({ url });
    return cookies.map((cookie) => ({
      name: cookie.name,
      value: cookie.value,
    }));
  } catch {
    return undefined;
  }
}

/** 判断下载是否已结束（暂停与等待仍可恢复或取消，不算终态） */
function isTerminalState(state: BrowserDownloadState): boolean {
  return (
    state === 'completed' || state === 'cancelled' || state === 'interrupted'
  );
}

/** 下载跟踪器实现（事件驱动状态机） */
class DownloadTrackerImpl implements BrowserDownloadTracker {
  /** id 到下载记录的映射（插入顺序即下载顺序） */
  private readonly records = new Map<string, BrowserDownloadRecord>();
  /** id 到 Electron 下载项的映射（仅进行中的原生下载保留） */
  private readonly items = new Map<string, DownloadItem>();
  /** 等待下载完成的等待器列表 */
  private readonly waiters: DownloadWaiter[] = [];
  /** 已绑定原生事件的下载 id */
  private readonly nativeBound = new Set<string>();
  /** 缺省落盘目录（null 时保持 Electron 默认行为） */
  private downloadDir: string | null = null;
  /** 会话内下载序号（用于生成稳定 id） */
  private seq = 0;
  /** 下载归属判定器（按发起标签精确归属，缺省按来源 origin 兜底） */
  private readonly attributor = new DownloadAttributor();
  /** 下载中心转交能力 */
  private handoff: BrowserDownloadHandoff | null = null;
  /** 下载事件回调 */
  private onEvent: ((event: BrowserDownloadEvent) => void) | null = null;

  /** 更新缺省落盘目录 */
  setDownloadDir(dir: string | null): void {
    this.downloadDir = dir;
  }

  /** 列出下载记录（新记录在前，可按条数截断） */
  list(limit?: number): BrowserDownloadRecord[] {
    this.refreshHandoffRecords();
    const all = Array.from(this.records.values()).reverse();
    if (typeof limit !== 'number' || !Number.isFinite(limit) || limit <= 0) {
      return all;
    }
    return all.slice(0, Math.floor(limit));
  }

  /** 按 id 读取下载记录 */
  get(id: string): BrowserDownloadRecord | null {
    const record = this.records.get(id) ?? null;
    if (record) {
      this.refreshHandoff(record);
    }
    return record;
  }

  /** 从安装选项同步落盘目录与回调 */
  setOptionsFromOptions(options: BrowserDownloadTrackerOptions): void {
    if (options.downloadDir) {
      this.downloadDir = options.downloadDir;
    }
    this.handoff = options.handoff ?? null;
    this.onEvent = options.onEvent ?? null;
  }

  /** 处理 will-download：登记记录并尝试转交下载中心（referrer 为下载触发时的页面 URL） */
  handleWillDownload(
    item: DownloadItem,
    session: Session,
    referrer?: string,
    webContentsId?: number,
  ): void {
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
      ...(referrer ? { referrer } : {}),
    };
    this.records.set(id, record);
    this.items.set(id, item);
    // info 归属判定：优先发起标签（webContents 精确），缺省按下载 referrer/url 的 origin 兜底
    const reportedBy = webContentsId === undefined ? undefined : String(webContentsId);
    if (reportedBy && referrer) {
      this.attributor.tabChanged(reportedBy, referrer, undefined);
    }
    record.owner = this.attributor.created(
      id,
      { url: record.url, ...(referrer ? { referrer } : {}) },
      reportedBy,
      () => true,
    );
    // info 新下载绑定尚未指定 id 的等待器，避免误等更早的记录
    for (const waiter of this.waiters) {
      if (waiter.id === null) {
        waiter.id = id;
      }
    }
    if (this.handoff && isHttpDownload(record.url)) {
      void this.tryHandoff(item, session, record);
      return;
    }
    this.bindNative(item, record);
  }

  /** 尝试把下载转交下载中心，失败时恢复原生下载 */
  private async tryHandoff(
    item: DownloadItem,
    session: Session,
    record: BrowserDownloadRecord,
  ): Promise<void> {
    const handoff = this.handoff;
    if (!handoff) {
      this.bindNative(item, record);
      return;
    }
    try {
      item.pause();
    } catch {
      this.bindNative(item, record);
      return;
    }
    try {
      // info DownloadItem 无来源页 API，referrer 取 will-download 时的页面 URL
      const referrer = record.referrer;
      const cookies = await readSessionCookies(session, record.url);
      const result = await handoff.submit({
        url: record.url,
        filename: record.filename,
        ...(referrer ? { referrer } : {}),
        ...(session.getUserAgent()
          ? { userAgent: session.getUserAgent() }
          : {}),
        ...(cookies && cookies.length > 0 ? { cookies } : {}),
      });
      record.handoffTaskId = result.taskId;
      if (result.filename) {
        record.filename = result.filename;
      }
      if (result.savePath) {
        record.savePath = result.savePath;
      }
      this.refreshHandoff(record);
      this.items.delete(record.id);
      if (!isTerminalState(record.state)) {
        this.watchHandoff(record);
      }
      // info 转交成功后下载中心已有通知，不再重复发 added/started 事件
      try {
        item.cancel();
      } catch {
        // info 原生取消失败时先恢复再补一次取消，避免下载项永久停在暂停态
        try {
          item.resume();
          item.cancel();
        } catch {
          // info 二次取消仍失败时仅保留转交记录
        }
      }
    } catch (error) {
      try {
        item.resume();
      } catch {
        // info 恢复失败时走原生事件收尾
      }
      // info 转交失败信息独立保存，原生中断上报不再混用
      record.handoffError =
        error instanceof Error ? error.message : String(error ?? '');
      this.bindNative(item, record);
    }
  }

  /** 绑定 Electron 原生下载事件并发送接收/开始事件 */
  private bindNative(
    item: DownloadItem,
    record: BrowserDownloadRecord,
  ): void {
    if (this.nativeBound.has(record.id)) {
      return;
    }
    this.nativeBound.add(record.id);
    item.on('updated', () => this.refresh(record.id, record));
    item.on('done', (_event, state) => {
      record.state = normalizeDownloadState(String(state));
      record.completedAt = new Date().toISOString();
      this.refresh(record.id, record);
      this.items.delete(record.id);
      this.nativeBound.delete(record.id);
      this.attributor.finished(record.id);
      if (record.state === 'completed') {
        this.emitEvent('completed', record);
      } else if (record.state === 'interrupted') {
        this.emitEvent('failed', record, record.error);
      } else if (record.state === 'cancelled') {
        this.emitEvent('cancelled', record);
      }
      this.resolveWaiters(record);
    });
    this.emitEvent('added', record);
    if (record.state === 'progressing') {
      this.emitEvent('started', record);
    }
  }

  /** 刷新原生下载记录中的进度字段 */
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

  /** 刷新单条转交记录状态 */
  private refreshHandoff(record: BrowserDownloadRecord): void {
    const taskId = record.handoffTaskId;
    if (!taskId || !this.handoff) {
      return;
    }
    const state = this.handoff.resolve(taskId);
    if (!state) {
      return;
    }
    // info 本地已取消时不再被远端进行中状态覆盖，远端终态仍如实回填
    if (record.cancelledByTracker && !isTerminalState(state.state)) {
      return;
    }
    const wasTerminal = isTerminalState(record.state);
    record.state = state.state;
    if (state.savePath) {
      record.savePath = state.savePath;
    }
    if (typeof state.totalBytes === 'number') {
      record.totalBytes = state.totalBytes;
    }
    if (typeof state.receivedBytes === 'number') {
      record.receivedBytes = state.receivedBytes;
    }
    if (state.completedAt !== undefined) {
      record.completedAt = state.completedAt;
    }
    if (state.error !== undefined) {
      record.error = state.error;
    }
    // info 状态跃迁到终态时统一收口事件与等待器
    if (!wasTerminal && isTerminalState(record.state)) {
      this.settleHandoffRecord(record);
    }
  }

  /** 转交终态统一收口：发送终态事件并唤醒等待器 */
  private settleHandoffRecord(record: BrowserDownloadRecord): void {
    this.attributor.finished(record.id);
    if (record.state === 'completed') {
      this.emitEvent('completed', record);
    } else if (record.state === 'interrupted') {
      this.emitEvent('failed', record, record.error);
    } else {
      this.emitEvent('cancelled', record);
    }
    this.resolveWaiters(record);
  }

  /** 启动转交任务状态轮询（约 500ms 间隔，终态即停避免空转） */
  private watchHandoff(record: BrowserDownloadRecord): void {
    if (record.handoffWatched || isTerminalState(record.state)) {
      return;
    }
    record.handoffWatched = true;
    const interval = setInterval(() => {
      this.refreshHandoff(record);
      if (isTerminalState(record.state)) {
        clearInterval(interval);
      }
    }, 500);
  }

  /** 刷新全部转交记录状态 */
  private refreshHandoffRecords(): void {
    for (const record of this.records.values()) {
      this.refreshHandoff(record);
    }
  }

  /** 发送下载事件，回调异常不影响下载流程 */
  private emitEvent(
    type: BrowserDownloadEventType,
    record: BrowserDownloadRecord,
    error?: string,
  ): void {
    try {
      this.onEvent?.({ type, record, ...(error ? { error } : {}) });
    } catch {
      // info 通知回调异常不阻断浏览器下载
    }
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

  /** 等待转交任务完成 */
  private waitHandoff(
    record: BrowserDownloadRecord,
    timeoutMs: number,
  ): Promise<BrowserDownloadWaitResult> {
    return new Promise<BrowserDownloadWaitResult>((resolve) => {
      let settled = false;
      let interval: NodeJS.Timeout | null = null;
      let timer: NodeJS.Timeout | null = null;
      const cleanup = (): void => {
        if (interval) {
          clearInterval(interval);
          interval = null;
        }
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
      };
      const finish = (timedOut: boolean): void => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        resolve({ record, timedOut });
      };
      const check = (): void => {
        this.refreshHandoff(record);
        if (isTerminalState(record.state)) {
          finish(false);
        }
      };
      check();
      if (settled) {
        return;
      }
      interval = setInterval(check, 500);
      timer = setTimeout(() => {
        finish(true);
      }, Math.max(1, timeoutMs));
    });
  }

  /** 等待指定 id（缺省最近一次）下载完成，超时或未知 id 如实返回 */
  wait(id: string | undefined, timeoutMs: number): Promise<BrowserDownloadWaitResult> {
    const targetId = id ?? this.list(1)[0]?.id ?? null;
    const existing = targetId ? this.records.get(targetId) : null;
    if (existing) {
      this.refreshHandoff(existing);
    }
    if (existing && isTerminalState(existing.state)) {
      return Promise.resolve({ record: existing, timedOut: false });
    }
    if (id && !existing) {
      return Promise.resolve({ record: null, timedOut: false });
    }
    if (existing?.handoffTaskId) {
      return this.waitHandoff(existing, timeoutMs);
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

  /** 取消指定下载（记录不存在或已进入终态时返回 false） */
  cancel(id: string): boolean {
    const record = this.records.get(id);
    if (!record || isTerminalState(record.state)) {
      return false;
    }
    if (record.handoffTaskId) {
      this.handoff?.cancel?.(record.handoffTaskId);
      record.state = 'cancelled';
      record.completedAt = new Date().toISOString();
      // info 标记本地取消，阻止远端进行中状态回写覆盖
      record.cancelledByTracker = true;
      this.emitEvent('cancelled', record);
      this.resolveWaiters(record);
      return true;
    }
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
 * @param options 跟踪参数
 */
export function installBrowserDownloadTracker(
  session: Session,
  options?: BrowserDownloadTrackerOptions,
): BrowserDownloadTracker {
  let tracker = trackersBySession.get(session);
  if (!tracker) {
    tracker = new DownloadTrackerImpl();
    trackersBySession.set(session, tracker);
    session.on('will-download', (_event, item, webContents) => {
      // info 来源页取下载触发时 webContents 的当前 URL
      tracker?.handleWillDownload(
        item,
        session,
        webContents?.getURL() || undefined,
        webContents?.id,
      );
    });
  }
  tracker.setOptionsFromOptions(options ?? {});
  return tracker;
}

/** 解析下载落盘目录（工作区优先，否则系统临时目录） */
export function resolveBrowserDownloadDir(workspaceRoot: string | null): string {
  return workspaceRoot
    ? path.join(workspaceRoot, '.yuna', 'downloads')
    : path.join(process.env.TEMP ?? process.env.TMP ?? '/tmp', 'yuna-downloads');
}
