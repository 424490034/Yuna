import { Notification } from 'electron';
import { IpcMainKey } from '../../../consts';
import { broadcastToAllWindows } from '../../nodeServer/utils/ipcBroadcast';
import { aria2Logger } from '../../logger';
import type EngineClient from '../core/EngineClient';
import {
  closeAria2HistoryStore,
  getAria2HistoryStore,
} from '../storage/Aria2HistoryStore';
import { getAria2TorrentStore } from '../storage/Aria2TorrentStore';
import { appendTaskSample } from '../utils/taskSamples';
import type {
  Aria2ActivityAction,
  Aria2MonitorEventPayload,
  Aria2MonitorEventType,
  Aria2MonitorTask,
  Aria2NatStatus,
  Aria2NotificationCategory,
  Aria2TaskSpeedSample,
  Aria2NotificationSeverity,
  Aria2TaskStatus,
  Aria2TrackerSyncState,
} from '../types/monitor';

/** 监控轮询间隔（毫秒） */
const MONITOR_INTERVAL = 2000;
/** 采样持久化间隔（毫秒） */
const SAMPLE_FLUSH_INTERVAL = 5000;
/** 单次任务查询的字段列表 */
const TASK_KEYS = [
  'gid',
  'status',
  'totalLength',
  'completedLength',
  'downloadSpeed',
  'uploadSpeed',
  'connections',
  'dir',
  'errorCode',
  'errorMessage',
  'files',
  'bittorrent',
  'infoHash',
  'seeder',
  'numSeeders',
];

/** aria2 原始任务结构 */
interface RawTask {
  gid?: string;
  status?: string;
  totalLength?: string;
  completedLength?: string;
  downloadSpeed?: string;
  uploadSpeed?: string;
  connections?: string;
  dir?: string;
  errorCode?: string;
  errorMessage?: string;
  files?: Array<{ path?: string; uris?: Array<{ uri?: string }> }>;
  bittorrent?: { info?: { name?: string } };
  infoHash?: string;
  seeder?: string;
  numSeeders?: string;
}

/** aria2 全局统计原始结构 */
interface RawGlobalStat {
  downloadSpeed?: string;
  uploadSpeed?: string;
  numActive?: string;
}

/**
 * 下载引擎监控服务
 * 轮询引擎状态、汇聚速度采样、记录任务事件与通知
 */
class Aria2MonitorClass {
  /** 轮询定时器 */
  private timer: NodeJS.Timeout | undefined;
  /** 采样持久化定时器 */
  private flushTimer: NodeJS.Timeout | undefined;
  /** 历史清理定时器 */
  private cleanupTimer: NodeJS.Timeout | undefined;
  /** 引擎客户端 */
  private client: EngineClient | undefined;
  /** 上一次任务快照映射 */
  private previousTasks = new Map<string, Aria2MonitorTask>();
  /** 是否已完成首轮任务快照 */
  private bootstrapped = false;
  /** 首轮快照稳定计数 */
  private bootstrapTicks = 0;
  /** RPC 端口 */
  private rpcPort = 0;
  /** 是否正在轮询 */
  private ticking = false;
  /** 最近一次全局统计时间 */
  private lastStatTime = 0;
  /** 待持久化的下载字节 */
  private pendingDownBytes = 0;
  /** 待持久化的上传字节 */
  private pendingUpBytes = 0;
  /** 引擎版本 */
  private engineVersion = '';
  /** 引擎是否在线 */
  private engineOnline = false;
  /** 最近一次引擎失败原因 */
  private engineReason = '';
  /** 是否启用任务通知 */
  private taskNotificationEnabled = true;

  /**
   * 设置任务通知开关
   * @param enabled 是否启用
   */
  setTaskNotificationEnabled(enabled: boolean) {
    this.taskNotificationEnabled = enabled;
  }

  /**
   * 设置 RPC 端口
   * @param port 端口号
   */
  setRpcPort(port: number) {
    this.rpcPort = port;
  }
  /** 最近任务快照 */
  private tasks: Aria2MonitorTask[] = [];
  /** 单任务速度采样 */
  private taskSamples = new Map<string, Aria2TaskSpeedSample[]>();

  /**
   * 启动监控
   * @param client 引擎客户端
   */
  start(client: EngineClient) {
    this.client = client;
    getAria2HistoryStore();
    if (this.timer) {
      return;
    }

    this.timer = setInterval(() => {
      void this.tick();
    }, MONITOR_INTERVAL);
    this.flushTimer = setInterval(() => {
      this.flushTransferDelta();
    }, SAMPLE_FLUSH_INTERVAL);
    this.cleanupTimer = setInterval(() => {
      getAria2HistoryStore().cleanup();
    }, 60 * 60 * 1000);
    void this.loadVersion();
    void this.tick();
  }

  /**
   * 停止监控
   */
  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = undefined;
    }
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = undefined;
    }
    this.flushTransferDelta();
    this.client = undefined;
    this.previousTasks.clear();
    this.bootstrapped = false;
    this.bootstrapTicks = 0;
    this.lastStatTime = 0;
    this.tasks = [];
    this.taskSamples.clear();
    this.emit('task-updated', []);
    this.setEngineOnline(false, '');
  }

  /**
   * 释放监控资源
   */
  dispose() {
    this.stop();
    closeAria2HistoryStore();
  }

  /**
   * 获取最近任务快照
   * @returns 任务列表
   */
  getTasks() {
    return this.tasks;
  }

  /**
   * 获取单任务速度采样
   * @param gid 任务标识
   * @param limit 返回数量上限
   * @returns 速度采样
   */
  getTaskSamples(gid: string, limit = 180) {
    const safeLimit = Math.max(1, Math.floor(limit));
    const samples = this.taskSamples.get(gid);
    if (samples && samples.length > 0) {
      return samples.slice(-safeLimit);
    }
    // 内存无数据时回读数据库，保证重启后仍可展示历史曲线
    return getAria2HistoryStore().queryTaskSamples(gid, safeLimit);
  }

  /**
   * 持久化任务原始 URI
   * 完成任务后引擎可能不再返回 URI，重加任务时回退到缓存
   * @param tasks 本轮任务快照
   */
  private persistTaskUris(tasks: Aria2MonitorTask[]) {
    const items = tasks
      .filter((task) => task.gid && (task.uris?.length ?? 0) > 0)
      .map((task) => ({ gid: task.gid, uris: task.uris ?? [] }));
    if (items.length === 0) {
      return;
    }
    try {
      getAria2HistoryStore().upsertTaskUris(items);
    } catch (err) {
      aria2Logger.warn(
        '[Yuna-Aria2] persist task uris failed:',
        (err as Error).message,
      );
    }
  }

  /**
   * 记录单任务速度采样
   * @param tasks 本轮任务快照
   */
  private recordTaskSamples(tasks: Aria2MonitorTask[]) {
    const now = Date.now();
    const pending: Array<{ gid: string } & Aria2TaskSpeedSample> = [];
    tasks.forEach((task) => {
      if (
        task.status !== 'active' &&
        task.status !== 'waiting' &&
        task.status !== 'paused'
      ) {
        return;
      }
      const sample: Aria2TaskSpeedSample = {
        createTime: now,
        downloadSpeed: task.downloadSpeed,
        uploadSpeed: task.uploadSpeed,
        completedLength: task.completedLength,
        totalLength: task.totalLength,
      };
      const previous = this.taskSamples.get(task.gid) ?? [];
      this.taskSamples.set(
        task.gid,
        appendTaskSample(previous, sample),
      );
      // 仅落库活动任务，避免暂停/等待任务重复写入
      if (task.status === 'active') {
        pending.push({ gid: task.gid, ...sample });
      }
    });

    // 单次批量落库，避免逐任务开启事务
    if (pending.length === 0) {
      return;
    }
    try {
      getAria2HistoryStore().insertTaskSamples(pending);
    } catch (err) {
      aria2Logger.warn(
        '[Yuna-Aria2] persist task samples failed:',
        (err as Error).message,
      );
    }
  }

  /**
   * 获取引擎版本
   * @returns 版本号
   */
  getEngineVersion() {
    return this.engineVersion;
  }

  /**
   * 读取引擎版本
   */
  private async loadVersion() {
    try {
      const info = (await this.client?.getVersion()) as
        | { version?: string }
        | undefined;
      this.engineVersion = info?.version ?? '';
    } catch (err) {
      aria2Logger.warn(
        '[Yuna-Aria2] read engine version failed:',
        (err as Error).message,
      );
    }
  }

  /**
   * 单轮轮询
   */
  private async tick() {
    if (this.ticking || !this.client) {
      return;
    }
    this.ticking = true;

    try {
      const [globalStat, activeTasks, stoppedTasks] = await Promise.all([
        this.client.getGlobalStat(),
        this.client.fetchDownloadingTaskList({
          num: 5000,
          keys: TASK_KEYS,
        }),
        this.client.fetchStoppedTaskList({
          num: 5000,
          keys: TASK_KEYS,
        }),
      ]);

      const rawActive = (activeTasks ?? []) as RawTask[];
      const rawStopped = (stoppedTasks ?? []) as RawTask[];
      const rawTasks = [...rawActive, ...rawStopped];
      const tasks = rawTasks.map((task) => this.toMonitorTask(task));
      this.tasks = tasks;
      this.persistTaskUris(tasks);
      this.recordTaskSamples(tasks);
      this.handleTaskChanges(tasks);
      this.handleStats(globalStat as RawGlobalStat | undefined);
      this.setEngineOnline(true, '');
      this.emit('task-updated', tasks);
    } catch (err) {
      const message = (err as Error).message;
      this.setEngineOnline(false, message);
      aria2Logger.warn('[Yuna-Aria2] monitor tick failed:', message);
    } finally {
      this.ticking = false;
    }
  }

  /**
   * 判断任务是否允许管理存储
   * @param task 原始任务
   * @returns 是否允许
   */
  private canManageStorage(task: RawTask): boolean {
    const infoHash = task.infoHash ?? '';
    if (!infoHash || task.bittorrent === undefined) {
      return false;
    }
    const totalLength = Number(task.totalLength ?? 0);
    const completedLength = Number(task.completedLength ?? 0);
    const status = task.status ?? '';
    const completed = completedLength >= totalLength;
    if (totalLength <= 0) {
      return false;
    }
    if (status !== 'complete' && status !== 'error' && !completed) {
      return false;
    }
    if (!['complete', 'error', 'paused', 'active'].includes(status)) {
      return false;
    }
    return getAria2TorrentStore().has(infoHash, [task.dir ?? '']);
  }

  /**
   * 转换原始任务为监控快照
   * @param task 原始任务
   * @returns 监控任务
   */
  private toMonitorTask(task: RawTask): Aria2MonitorTask {
    const gid = task.gid ?? '';
    const files = task.files ?? [];
    const firstPath = files[0]?.path ?? '';
    const torrentName = task.bittorrent?.info?.name ?? '';
    const name = torrentName || this.extractName(firstPath) || gid;

    return {
      gid,
      name,
      status: this.normalizeStatus(task.status),
      totalLength: Number(task.totalLength ?? 0),
      completedLength: Number(task.completedLength ?? 0),
      downloadSpeed: Number(task.downloadSpeed ?? 0),
      uploadSpeed: Number(task.uploadSpeed ?? 0),
      connections: Number(task.connections ?? 0),
      dir: task.dir ?? '',
      errorCode: task.errorCode ?? '0',
      errorMessage: task.errorMessage ?? '',
      isBitTorrent: task.bittorrent !== undefined,
      canManageStorage: this.canManageStorage(task),
      seeder: task.seeder === 'true',
      numSeeders: Number(task.numSeeders ?? 0),
      uris: [
        ...new Set(
          files.flatMap((file) =>
            (file.uris ?? [])
              .map((item) => item.uri ?? '')
              .filter(Boolean),
          ),
        ),
      ],
      infoHash: task.infoHash,
      createdAt: 0,
    };
  }

  /**
   * 从文件路径提取名称
   * @param filePath 文件路径
   * @returns 文件名
   */
  private extractName(filePath: string) {
    const normalized = filePath.replace(/\\/g, '/');
    const segments = normalized.split('/').filter(Boolean);
    return segments[segments.length - 1] ?? '';
  }

  /**
   * 归一化任务状态
   * @param status 原始状态
   * @returns 标准状态
   */
  private normalizeStatus(status?: string): Aria2TaskStatus {
    switch (status) {
      case 'active':
      case 'waiting':
      case 'paused':
      case 'complete':
      case 'error':
      case 'removed':
        return status;
      default:
        return 'waiting';
    }
  }

  /**
   * 处理任务状态变化
   * @param tasks 本轮任务快照
   */
  private handleTaskChanges(tasks: Aria2MonitorTask[]) {
    const nextTasks = new Map<string, Aria2MonitorTask>();

    tasks.forEach((task) => {
      if (!task.gid) {
        return;
      }
      nextTasks.set(task.gid, task);
      if (!this.bootstrapped) {
        return;
      }

      const previous = this.previousTasks.get(task.gid);
      if (!previous) {
        if (task.status !== 'complete' && task.status !== 'removed') {
          this.recordActivity('add', task);
          this.addNotification(
            'task-add',
            'info',
            `已添加任务：${task.name}`,
            '',
            task.gid,
          );
        }
        return;
      }

      if (previous.status !== task.status) {
        if (task.status === 'complete') {
          this.recordActivity('complete', task);
          this.addNotification(
            'task-complete',
            'info',
            `下载完成：${task.name}`,
            '',
            task.gid,
          );
        } else if (task.status === 'error') {
          this.recordActivity('error', task);
          this.addNotification(
            'task-error',
            'error',
            `下载失败：${task.name}`,
            task.errorMessage || `错误码 ${task.errorCode}`,
            task.gid,
          );
        } else if (task.status === 'removed') {
          this.recordActivity('remove', task);
        }
      }
    });

    this.previousTasks.forEach((task, gid) => {
      if (!nextTasks.has(gid) && this.bootstrapped) {
        this.recordActivity('remove', task);
      }
    });

    this.previousTasks = nextTasks;
    if (!this.bootstrapped) {
      this.bootstrapTicks += 1;
      if (this.bootstrapTicks >= 3) {
        this.bootstrapped = true;
      }
    }
  }

  /**
   * 记录任务活动
   * @param action 动作
   * @param task 任务
   */
  private recordActivity(action: Aria2ActivityAction, task: Aria2MonitorTask) {
    const store = getAria2HistoryStore();
    store.insertActivity({
      gid: task.gid,
      action,
      status: task.status,
      name: task.name,
      detail: task.errorMessage,
      createTime: Date.now(),
    });
    if (action === 'add') {
      store.addTaskDay('added');
    } else if (action === 'complete') {
      store.addTaskDay('completed');
    } else if (action === 'error') {
      store.addTaskDay('failed');
    }
    this.emit('activity-updated', { action, gid: task.gid });
  }

  /**
   * 处理全局统计并累积传输量
   * @param stat 全局统计
   */
  private handleStats(stat?: RawGlobalStat) {
    const now = Date.now();
    const downloadSpeed = Number(stat?.downloadSpeed ?? 0);
    const uploadSpeed = Number(stat?.uploadSpeed ?? 0);
    const activeCount = Number(stat?.numActive ?? 0);

    if (this.lastStatTime > 0) {
      const deltaSeconds = Math.min(
        15,
        Math.max(0, (now - this.lastStatTime) / 1000),
      );
      this.pendingDownBytes += downloadSpeed * deltaSeconds;
      this.pendingUpBytes += uploadSpeed * deltaSeconds;
    }
    this.lastStatTime = now;

    getAria2HistoryStore().insertSample({
      downloadSpeed,
      uploadSpeed,
      activeCount,
      createTime: now,
    });

    this.emit('stats-updated', {
      downloadSpeed,
      uploadSpeed,
      activeCount,
      createTime: now,
    });
  }

  /**
   * 持久化累积的传输字节
   */
  private flushTransferDelta() {
    if (this.pendingDownBytes <= 0 && this.pendingUpBytes <= 0) {
      return;
    }
    getAria2HistoryStore().addTransferDelta(
      Math.round(this.pendingDownBytes),
      Math.round(this.pendingUpBytes),
    );
    this.pendingDownBytes = 0;
    this.pendingUpBytes = 0;
  }

  /**
   * 更新引擎在线状态并广播
   * @param online 是否在线
   * @param reason 失败原因
   */
  private setEngineOnline(online: boolean, reason: string) {
    if (
      this.engineOnline === online &&
      this.engineReason === reason
    ) {
      return;
    }
    const wasOnline = this.engineOnline;
    this.engineOnline = online;
    this.engineReason = reason;
    if (!online && wasOnline && reason) {
      this.addNotification(
        'engine',
        'error',
        '下载引擎异常',
        reason,
        '',
      );
    }
    this.emit('engine-state', {
      online,
      version: this.engineVersion,
      rpcPort: this.rpcPort,
      reason,
    });
  }

  /**
   * 上报 Tracker 同步状态
   * @param state 同步状态
   */
  reportTrackerSync(state: Aria2TrackerSyncState) {
    this.emit('tracker-sync', state);
    if (state.phase === 'failed' && state.error) {
      this.addNotification(
        'tracker',
        'warning',
        'Tracker 同步失败',
        state.error,
        '',
      );
    }
  }

  /**
   * 上报 NAT 状态变化
   * @param status NAT 状态
   */
  reportNatChanged(status: Aria2NatStatus) {
    this.emit('nat-changed', status);
  }

  /**
   * 写入通知并广播
   * @param category 分类
   * @param severity 级别
   * @param title 标题
   * @param body 正文
   * @param gid 任务标识
   */
  addNotification(
    category: Aria2NotificationCategory,
    severity: Aria2NotificationSeverity,
    title: string,
    body: string,
    gid: string,
  ) {
    // 任务类通知受用户开关控制
    if (
      !this.taskNotificationEnabled &&
      (category === 'task-add' ||
        category === 'task-complete' ||
        category === 'task-error')
    ) {
      return;
    }

    const store = getAria2HistoryStore();
    const record = store.insertNotification({
      category,
      severity,
      title,
      body,
      gid,
      createTime: Date.now(),
    });
    if (!record) {
      return;
    }

    this.emit('notification-added', record);
    this.emit('notifications-changed', { unread: store.countUnread() });

    // 任务完成/失败与引擎异常额外发送系统通知
    if (['task-complete', 'task-error', 'engine'].includes(category)) {
      try {
        if (Notification?.isSupported?.()) {
          new Notification({ title, body }).show();
        }
      } catch (err) {
        aria2Logger.warn(
          '[Yuna-Aria2] system notification failed:',
          (err as { message?: string }).message,
        );
      }
    }
  }

  /**
   * 广播通知变更
   */
  notifyNotificationsChanged() {
    this.emit('notifications-changed', {
      unread: getAria2HistoryStore().countUnread(),
    });
  }

  /**
   * 发送监控事件到渲染进程
   * @param type 事件类型
   * @param data 事件数据
   */
  private emit(type: Aria2MonitorEventType, data: unknown) {
    const payload: Aria2MonitorEventPayload = { type, data };
    broadcastToAllWindows(null, IpcMainKey.Aria2MonitorEvent, payload);
  }
}

/** 监控服务单例 */
export const Aria2Monitor = new Aria2MonitorClass();
