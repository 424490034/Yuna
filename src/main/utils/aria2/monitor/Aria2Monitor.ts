import { existsSync } from 'node:fs';
import { IpcMainKey } from '../../../consts';
import { broadcastToAllWindows } from '../../nodeServer/utils/ipcBroadcast';
import WindowClass from '../../nodeServer/mainWindow';
import { aria2Logger } from '../../logger';
import { getTaskSourceRegistry } from '../taskSourceRegistry';
import {
  buildGroupStartNotification,
  buildGroupTerminalNotification,
} from '../notice/groupNotification';
import type { DownloadTaskGroupMeta } from '../../../../shared/download/taskGroup';
import { tryWinNotification } from '../../ElectronNotification';
import { showItemInFolder } from '../utils/index';
import type EngineClient from '../core/EngineClient';
import {
  buildPeriodicNotificationSourceKey,
  buildTaskNotificationSourceKey,
  DEFAULT_NOTIFICATION_PREFERENCES,
  getHiddenNotificationKinds as resolveHiddenNotificationKinds,
  normalizeNotificationPreferences,
  type Aria2NotificationPreferences,
} from '../notice/aria2NotificationPolicy';
import {
  createAria2SystemNotificationBridge,
  type Aria2SystemNotificationBridge,
} from '../notice/aria2SystemNotificationBridge';
import { Aria2SystemNotificationAggregator } from '../notice/aria2SystemNotificationAggregator';
import {
  mapAria2State,
  setDownloadCenterTaskStateResolver,
  setTaskNoticeSink,
} from '../notice/aria2TaskNoticeSink';
import {
  DEFAULT_QUIET_HOURS,
  isWithinQuietHours,
  normalizeQuietHours,
  type Aria2QuietHoursSettings,
} from '../notice/aria2QuietHours';
import {
  createAria2NotificationDeliveryTracker,
  type Aria2NotificationDeliverySnapshot,
} from '../notice/aria2NotificationDeliveryStatus';
import {
  closeAria2HistoryStore,
  getAria2HistoryStore,
  type CommitTaskOccurrenceInput,
} from '../storage/Aria2HistoryStore';
import { Aria2TaskOccurrenceDispatcher } from '../notice/aria2TaskOccurrenceDispatcher';
import { getAria2TorrentStore } from '../storage/Aria2TorrentStore';
import { releaseMissingBtOutputReservations } from '../task/btOutputReservation';
import {
  isMagnetMetadataGid,
  observeMagnetMetadata,
  resetMagnetMetadataRuntime,
} from '../task/magnetMetadataRuntime';
import { shouldSkipForPendingMagnetMetadata } from '../task/metadataTaskFilter';
import { appendTaskSample } from '../utils/taskSamples';
import {
  clearAppIndicators,
  syncAppIndicators,
} from '../../appSettings/indicators';
import { MonitorEventThrottle } from '../activity/eventThrottle';
import { TransferStatsAccumulator } from '../activity/transferStats';
import { publishCompletionShutdownTasks } from '../completionShutdown/taskSnapshot';
import type {
  Aria2ActivityUpdatedPayload,
  Aria2MonitorEventPayload,
  Aria2MonitorEventType,
  Aria2MonitorTask,
  Aria2NatStatus,
  Aria2NotificationCategory,
  Aria2PersistedTaskState,
  Aria2PluginNotificationInput,
  Aria2TaskSpeedSample,
  Aria2NotificationSeverity,
  Aria2TaskOccurrence,
  Aria2TaskOccurrenceNotification,
  Aria2TaskStatus,
  Aria2TrackerSyncState,
  Aria2TransferStatsUpdatedPayload,
} from '../types/monitor';

/** 监控轮询间隔（毫秒） */
const MONITOR_INTERVAL = 2000;
/** 采样持久化间隔（毫秒） */
const SAMPLE_FLUSH_INTERVAL = 30 * 1000;
/** 活动事件广播节流间隔（毫秒） */
const ACTIVITY_EVENT_THROTTLE_MS = 1000;
/** 传输统计广播节流间隔（毫秒） */
const TRANSFER_EVENT_THROTTLE_MS = 5000;
/** 任务状态基线持久化间隔（毫秒） */
const TASK_STATE_PERSIST_INTERVAL_MS = 60 * 1000;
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
  /** 已发送过开始通知的任务标识（终态或移除时移除，防止集合无限增长） */
  private startedTaskIds = new Set<string>();
  /** 已发送批次开始通知的批次标识 */
  private startedGroupIds = new Set<string>();
  /** 是否已完成启动轮询 */
  private bootstrapped = false;
  /** 首轮快照稳定计数 */
  private bootstrapTicks = 0;
  /** RPC 端口 */
  private rpcPort = 0;
  /** 是否正在轮询 */
  private ticking = false;
  /** 传输统计累加器 */
  private transferAccumulator = new TransferStatsAccumulator();
  /** 持久化的任务状态基线 */
  private previousTaskStates = new Map<string, Aria2PersistedTaskState>();
  /** 最近一次持久化任务状态的时间 */
  private lastTaskStatePersistAt = 0;
  /** 是否存在覆盖率缺口 */
  private coverageGapActive = false;
  /** 上一次 stats-updated 广播是否为空闲态（空闲静默去重用） */
  private lastStatsBroadcastIdle = false;
  /** 活动事件节流器 */
  private activityThrottle: MonitorEventThrottle<Aria2ActivityUpdatedPayload> | null =
    null;
  /** 传输事件节流器 */
  private transferThrottle: MonitorEventThrottle<Aria2TransferStatsUpdatedPayload> | null =
    null;
  /** 引擎版本 */
  private engineVersion = '';
  /** 引擎是否在线 */
  private engineOnline = false;
  /** 最近一次引擎失败原因 */
  private engineReason = '';
  /** 通知偏好（站内/系统双通道） */
  private notificationPreferences: Aria2NotificationPreferences = {
    ...DEFAULT_NOTIFICATION_PREFERENCES,
  };
  /** 单一系统通知桥 */
  private systemBridge: Aria2SystemNotificationBridge | null = null;
  /** 任务阶段系统通知聚合器 */
  private systemNotificationAggregator: Aria2SystemNotificationAggregator | null =
    null;
  /** 桌面通知静默时段 */
  private quietHours: Aria2QuietHoursSettings = { ...DEFAULT_QUIET_HOURS };
  /** 系统通知投递状态记录器 */
  private readonly notificationDelivery =
    createAria2NotificationDeliveryTracker();
  /** 任务终态事件投递器 */
  private occurrenceDispatcher: Aria2TaskOccurrenceDispatcher | null = null;
  /** 任务失败处理器（供引擎侧 DNS 回退等能力接入） */
  private taskErrorHandler: ((task: Aria2MonitorTask) => void) | null = null;
  /** 是否已加载完成后关机运行时 */
  private completionShutdownRuntimeLoading = false;

  /**
   * 设置任务失败处理器
   * @param handler 处理器，null 表示移除
   */
  setTaskErrorHandler(handler: ((task: Aria2MonitorTask) => void) | null) {
    this.taskErrorHandler = handler;
  }

  /**
   * 设置任务通知总开关（兼容旧调用）
   * @param enabled 是否启用
   */
  setTaskNotificationEnabled(enabled: boolean) {
    this.notificationPreferences = {
      ...this.notificationPreferences,
      taskNotification: enabled,
    };
  }

  /**
   * 更新通知偏好
   * @param preferences 通知偏好
   */
  setNotificationPreferences(preferences: Aria2NotificationPreferences) {
    this.notificationPreferences = normalizeNotificationPreferences(preferences);
  }

  /**
   * 更新桌面通知静默时段
   * @param settings 静默设置
   */
  setQuietHours(
    settings: Partial<Record<keyof Aria2QuietHoursSettings, unknown>>,
  ) {
    this.quietHours = normalizeQuietHours(settings);
  }

  /**
   * 获取系统通知运行时状态
   * @returns 静默时段、当前静默状态与最近投递结果
   */
  getSystemNotificationRuntimeState(): {
    /** 静默时段设置 */
    quietHours: Aria2QuietHoursSettings;
    /** 当前是否处于静默时段 */
    quietActive: boolean;
    /** 最近投递结果 */
    delivery: Aria2NotificationDeliverySnapshot;
  } {
    const now = Date.now();
    return {
      quietHours: { ...this.quietHours },
      quietActive: isWithinQuietHours(this.quietHours, new Date(now)),
      delivery: this.notificationDelivery.snapshot(),
    };
  }

  /**
   * 获取站内通知需要隐藏的分类
   * @returns 隐藏分类列表
   */
  getHiddenNotificationKinds() {
    return resolveHiddenNotificationKinds(this.notificationPreferences);
  }

  /**
   * 按任务标识读取当前任务视图
   * @param gid 任务标识
   * @returns 任务视图
   */
  getNotificationTask(gid: string) {
    const task = this.tasks.find((item) => item.gid === gid);
    if (!task) {
      return null;
    }
    return {
      status: task.status,
      filePath: task.filePath ?? '',
      dir: task.dir,
    };
  }

  /**
   * 获取单一系统通知桥（懒加载）
   * @returns 系统通知桥
   */
  private getSystemBridge(): Aria2SystemNotificationBridge {
    if (!this.systemBridge) {
      this.systemBridge = createAria2SystemNotificationBridge({
        getPreferences: () => this.notificationPreferences,
        getTask: (gid) => this.getNotificationTask(gid),
        showMainWindow: () => {
          const win = WindowClass.mainWindow;
          if (!win || win.isDestroyed()) {
            return;
          }
          if (win.isMinimized()) {
            win.restore();
          }
          win.show();
          win.focus();
        },
        navigateToTask: (gid) => {
          this.emit('task-focus', { gid });
        },
        navigateToGroup: (groupId) => {
          this.emit('task-focus', { groupId });
        },
        navigateToDownloads: () => {
          broadcastToAllWindows(null, IpcMainKey.Aria2ProtocolUrl, {
            kind: 'command',
            command: 'application:task-list',
          });
        },
        revealTaskInFolder: async (task) => {
          const candidates = [task.filePath, task.dir].filter(
            (item): item is string => Boolean(item),
          );
          const target = candidates.find((item) => existsSync(item));
          if (!target) {
            throw new Error('任务文件不存在');
          }
          showItemInFolder(target);
        },
        notify: ({ title, body, onClick }) =>
          tryWinNotification({ title, body, onClick: () => onClick() }),
        warn: (message, error) => {
          aria2Logger.warn(message, error);
        },
        getQuietHours: () => this.quietHours,
        now: () => Date.now(),
        recordDelivery: (event) => this.notificationDelivery.record(event),
      });
    }
    return this.systemBridge;
  }

  /**
   * 获取任务阶段系统通知聚合器（懒加载）
   * @returns 系统通知聚合器
   */
  private getSystemNotificationAggregator(): Aria2SystemNotificationAggregator {
    if (!this.systemNotificationAggregator) {
      this.systemNotificationAggregator = new Aria2SystemNotificationAggregator(
        (records) => this.getSystemBridge().handleBatch(records),
      );
    }
    return this.systemNotificationAggregator;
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
   * 加载完成后关机运行时
   * 使用动态导入避免应用生命周期模块形成循环依赖
   */
  private ensureCompletionShutdownRuntime() {
    if (this.completionShutdownRuntimeLoading) {
      return;
    }
    this.completionShutdownRuntimeLoading = true;
    void import('../completionShutdown/runtime')
      .then((runtime) => runtime.initCompletionShutdownRuntime())
      .catch((err: unknown) => {
        aria2Logger.warn(
          '[Yuna-Aria2] load completion shutdown runtime failed:',
          (err as Error).message,
        );
      });
  }

  /**
   * 获取监控基线是否已就绪
   * @returns 是否已完成首轮基线建立
   */
  isBootstrapped() {
    return this.bootstrapped;
  }

  /**
   * 启动监控
   * @param client 引擎客户端
   */
  start(client: EngineClient) {
    this.client = client;
    this.ensureCompletionShutdownRuntime();
    const store = getAria2HistoryStore();
    if (!this.activityThrottle) {
      this.activityThrottle = new MonitorEventThrottle(
        ACTIVITY_EVENT_THROTTLE_MS,
        (payload) => this.emit('activity-updated', payload),
      );
    }
    if (!this.transferThrottle) {
      this.transferThrottle = new MonitorEventThrottle(
        TRANSFER_EVENT_THROTTLE_MS,
        (payload) => this.emit('transfer-stats-updated', payload),
      );
    }
    if (!this.occurrenceDispatcher) {
      this.occurrenceDispatcher = new Aria2TaskOccurrenceDispatcher({
        getStore: () => getAria2HistoryStore(),
        consumers: [
          {
            name: 'activity',
            consume: (occurrence) =>
              this.dispatchActivityOccurrence(occurrence),
          },
          {
            name: 'notification',
            consume: (occurrence) =>
              this.dispatchNotificationOccurrence(occurrence),
          },
        ],
      });
    }
    try {
      this.previousTaskStates = new Map(
        store.queryTaskStates().map((state) => [state.gid, state]),
      );
    } catch (err) {
      this.previousTaskStates.clear();
      aria2Logger.warn(
        '[Yuna-Aria2] load task states failed:',
        (err as Error).message,
      );
    }
    this.transferAccumulator.reset();
    this.coverageGapActive = false;
    this.lastTaskStatePersistAt = 0;
    // info 重启监控即视为新周期：空闲静默基线复位，首个统计周期照常广播终态
    this.lastStatsBroadcastIdle = false;
    if (this.timer) {
      return;
    }

    this.startedTaskIds.clear();
    this.startedGroupIds.clear();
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
    void this.occurrenceDispatcher?.drain();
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
    this.activityThrottle?.flush();
    this.transferThrottle?.flush();
    this.systemNotificationAggregator?.flush();
    this.systemNotificationAggregator?.stop();
    this.activityThrottle?.dispose();
    this.transferThrottle?.dispose();
    this.activityThrottle = null;
    this.transferThrottle = null;
    this.occurrenceDispatcher = null;
    this.transferAccumulator.reset();
    this.previousTaskStates.clear();
    this.lastTaskStatePersistAt = 0;
    this.coverageGapActive = false;
    this.client = undefined;
    this.previousTasks.clear();
    this.startedTaskIds.clear();
    this.startedGroupIds.clear();
    this.bootstrapped = false;
    this.bootstrapTicks = 0;
    this.tasks = [];
    this.taskSamples.clear();
    resetMagnetMetadataRuntime();
    clearAppIndicators();
    this.emit('task-updated', []);
    this.setEngineOnline(false, '');
  }

  /**
   * 释放监控资源
   */
  dispose() {
    this.stop();
    this.systemBridge?.dispose();
    this.systemBridge = null;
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
   * 获取尚未落库的传输分桶增量
   * @returns 分桶增量副本
   */
  getPendingTransferBuckets() {
    return this.transferAccumulator.getPending();
  }

  /**
   * 获取最近一次有效传输采样时间
   * @returns 时间戳或 null
   */
  getLatestTransferSampleAt() {
    return this.transferAccumulator.getLatestValidWallMs();
  }

  /**
   * 立即落库待提交的传输增量
   */
  flushTransferStats() {
    this.flushTransferDelta();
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
      // 先观测元数据任务就绪状态，再将元数据任务从普通列表与通知中隔离
      observeMagnetMetadata(tasks);
      const metadataObserver = { isOwnedGid: isMagnetMetadataGid };
      const visibleTasks = tasks.filter(
        (task) => !shouldSkipForPendingMagnetMetadata(task.gid, metadataObserver),
      );
      releaseMissingBtOutputReservations(
        new Set(visibleTasks.map((task) => task.gid)),
      );
      this.tasks = visibleTasks;
      this.persistTaskUris(visibleTasks);
      this.recordTaskSamples(visibleTasks);
      this.handleTaskChanges(visibleTasks);
      publishCompletionShutdownTasks(visibleTasks, this.bootstrapped);
      this.handleStats(globalStat as RawGlobalStat | undefined);
      this.coverageGapActive = false;
      this.setEngineOnline(true, '');
      this.emit('task-updated', visibleTasks);
    } catch (err) {
      const message = (err as Error).message;
      this.markCoverageGap();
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

    const entry = getTaskSourceRegistry().getEntry(gid);
    const source = entry?.source;
    const group = entry?.group;

    return {
      gid,
      ...(source ? { source } : {}),
      ...(group ? { group } : {}),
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
      filePath: firstPath,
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
    const recovered = this.coverageGapActive;
    const now = Date.now();

    tasks.forEach((task) => {
      if (!task.gid) {
        return;
      }
      nextTasks.set(task.gid, task);

      // 启动首轮对比上次进程落库的状态，识别关闭期间完成的恢复事件
      const persisted = this.previousTaskStates.get(task.gid);
      if (!this.bootstrapped && persisted) {
        if (task.status === 'complete' && persisted.status !== 'complete') {
          this.commitTaskOccurrence({
            action: 'complete',
            task,
            accuracy: 'recovered',
          });
          this.markActivityGapAt(persisted.updatedAt);
        }
      }

      if (!this.bootstrapped) {
        return;
      }

      const previous = this.previousTasks.get(task.gid);
      if (!previous) {
        if (task.status === 'complete') {
          // 同一轮询周期内新增并完成，按恢复精度记录避免伪造精确时间
          this.commitTaskOccurrence({
            action: 'complete',
            task,
            accuracy: 'recovered',
          });
        } else if (task.status !== 'removed') {
          this.commitTaskOccurrence({ action: 'add', task });
          if (task.status === 'active') {
            this.commitTaskStart(task);
          }
        }
        return;
      }

      if (previous.status !== task.status) {
        if (task.status === 'complete') {
          this.commitTaskOccurrence({
            action: 'complete',
            task,
            accuracy: recovered ? 'recovered' : 'exact',
          });
        } else if (task.status === 'error') {
          this.commitTaskOccurrence({ action: 'error', task });
          try {
            this.taskErrorHandler?.(task);
          } catch (err) {
            aria2Logger.warn(
              '[Yuna-Aria2] task error handler failed:',
              (err as Error).message,
            );
          }
        } else if (task.status === 'active') {
          this.commitTaskStart(task);
        } else if (task.status === 'removed') {
          this.recordTaskRemoval(task);
        }
      }
    });

    this.previousTasks.forEach((task, gid) => {
      if (!nextTasks.has(gid) && this.bootstrapped) {
        this.recordTaskRemoval(task);
      }
    });

    this.previousTasks = nextTasks;
    this.persistTaskStates(tasks, now);
    if (!this.bootstrapped) {
      this.bootstrapTicks += 1;
      if (this.bootstrapTicks >= 3) {
        this.bootstrapped = true;
        // 首轮快照只标记已活动任务，避免升级或重启后补发历史开始通知
        this.startedTaskIds.clear();
        this.startedGroupIds.clear();
        tasks.forEach((task) => {
          if (task.gid && task.status === 'active') {
            if (task.group) {
              this.startedGroupIds.add(task.group.id);
            } else {
              this.startedTaskIds.add(task.gid);
            }
          }
        });
      }
    }
    if (this.bootstrapped) {
      this.emitGroupTerminalNotifications(tasks);
    }
  }

  /**
   * 持久化任务状态基线
   * @param tasks 任务快照
   * @param now 当前时间
   */
  private persistTaskStates(tasks: Aria2MonitorTask[], now: number) {
    const states = tasks
      .filter((task) => Boolean(task.gid))
      .map((task) => ({
        gid: task.gid,
        status: task.status,
        updatedAt: now,
      }));
    const changed = states.some(
      (state) => this.previousTaskStates.get(state.gid)?.status !== state.status,
    );
    const due = now - this.lastTaskStatePersistAt >= TASK_STATE_PERSIST_INTERVAL_MS;
    this.previousTaskStates = new Map(
      states.map((state) => [state.gid, state]),
    );
    if (!changed && !due) {
      return;
    }
    this.lastTaskStatePersistAt = now;
    try {
      getAria2HistoryStore().upsertTaskStates(states);
    } catch (err) {
      aria2Logger.warn(
        '[Yuna-Aria2] persist task states failed:',
        (err as Error).message,
      );
    }
  }

  /**
   * 提交任务终态事件并投递
   * 活动统计、每日统计与事件 outbox 在一次事务内完成
   * @param input 提交输入
   */
  private commitTaskOccurrence(input: {
    action: 'add' | 'complete' | 'error';
    task: Aria2MonitorTask;
    accuracy?: 'exact' | 'recovered';
    detail?: string;
  }) {
    // 终态任务从开始通知集合移除，避免集合随任务数无限增长；
    // 同 gid 若再次活跃，重复通知由幂等键与去重台账兜底
    if (input.action !== 'add') {
      this.startedTaskIds.delete(input.task.gid);
    }
    const notification = this.buildTaskOccurrenceNotification(
      input.action,
      input.task,
    );
    const accuracy = input.accuracy ?? 'exact';
    const detail =
      input.detail ??
      (input.action === 'complete' && accuracy === 'recovered'
        ? 'recovered'
        : input.action === 'error'
          ? (notification?.body ?? input.task.errorMessage)
          : '');
    const occurrenceInput: CommitTaskOccurrenceInput = {
      gid: input.task.gid,
      action: input.action,
      status: input.task.status,
      name: input.task.name,
      detail,
      occurredAt: Date.now(),
      accuracy,
      activityKind:
        input.action === 'add'
          ? 'submitted'
          : input.action === 'complete'
            ? 'download_completed'
            : null,
      notification,
      dailyField:
        input.action === 'add'
          ? 'added'
          : input.action === 'complete'
            ? 'completed'
            : 'failed',
    };

    try {
      const occurrence = getAria2HistoryStore().commitTaskOccurrence(
        occurrenceInput,
      );
      if (occurrence) {
        void this.occurrenceDispatcher?.dispatch(occurrence);
      }
    } catch (err) {
      // 事件写入失败不应中断轮询，仅记录缺口
      aria2Logger.warn(
        '[Yuna-Aria2] commit task occurrence failed:',
        (err as Error).message,
      );
      this.markActivityGapAt(occurrenceInput.occurredAt);
    }
  }

  /**
   * 首次进入活动状态时写入开始通知
   * @param task 任务快照
   */
  private commitTaskStart(task: Aria2MonitorTask) {
    if (task.group) {
      if (this.startedGroupIds.has(task.group.id)) {
        return;
      }
      this.startedGroupIds.add(task.group.id);
      const record = buildGroupStartNotification(task);
      if (record) {
        this.publishNotification(record);
      }
      return;
    }
    if (!task.gid || this.startedTaskIds.has(task.gid)) {
      return;
    }
    this.startedTaskIds.add(task.gid);
    this.addNotification(
      'task-start',
      'info',
      `开始下载：${task.name}`,
      '',
      task.gid,
    );
  }

  /**
   * 发送批次终态总结通知
   * @param tasks 当前任务快照
   */
  private emitGroupTerminalNotifications(tasks: Aria2MonitorTask[]): void {
    const groups = new Map<string, Aria2MonitorTask[]>();
    tasks.forEach((task) => {
      if (!task.group) {
        return;
      }
      const list = groups.get(task.group.id) ?? [];
      list.push(task);
      groups.set(task.group.id, list);
    });
    groups.forEach((list) => {
      const record = buildGroupTerminalNotification(list);
      if (record) {
        this.publishNotification(record);
      }
    });
  }

  /**
   * 构建任务终态通知
   * @param action 事件动作
   * @param task 任务
   * @returns 通知内容
   */
  private buildTaskOccurrenceNotification(
    action: 'add' | 'complete' | 'error',
    task: Aria2MonitorTask,
  ): Aria2TaskOccurrenceNotification | null {
    if (task.group) {
      return null;
    }
    if (action === 'add') {
      return {
        sourceKey: `task:${task.gid}:task-add`,
        category: 'task-add',
        severity: 'info',
        title: `已添加任务：${task.name}`,
        body: '',
      };
    }
    if (action === 'complete') {
      return {
        sourceKey: `task:${task.gid}:task-complete`,
        category: 'task-complete',
        severity: 'info',
        title: `下载完成：${task.name}`,
        body: '',
      };
    }
    return {
      sourceKey: `task:${task.gid}:task-error`,
      category: 'task-error',
      severity: 'error',
      title: `下载失败：${task.name}`,
      body: task.errorMessage || `错误码 ${task.errorCode}`,
    };
  }

  /**
   * 投递活动事件
   * @param occurrence 任务终态事件
   */
  private dispatchActivityOccurrence(occurrence: Aria2TaskOccurrence) {
    if (!occurrence.activityKind) {
      return;
    }
    this.activityThrottle?.push({
      type: 'inserted',
      generation: occurrence.generation,
      revision: occurrence.revision,
      kind: occurrence.activityKind,
      occurredAt: occurrence.occurredAt,
      accuracy: occurrence.accuracy,
    });
  }

  /**
   * 投递站内与系统通知
   * @param occurrence 任务终态事件
   */
  private dispatchNotificationOccurrence(occurrence: Aria2TaskOccurrence) {
    if (!occurrence.notification) {
      return;
    }
    this.publishNotification({
      ...occurrence.notification,
      gid: occurrence.gid,
      createTime: occurrence.occurredAt,
    });
  }

  /**
   * 写入通知并广播
   * @param notification 通知内容
   */
  private publishNotification(notification: {
    sourceKey?: string;
    category: Aria2NotificationCategory;
    severity: Aria2NotificationSeverity;
    title: string;
    body: string;
    gid: string;
    createTime: number;
    group?: DownloadTaskGroupMeta;
  }) {
    try {
      const store = getAria2HistoryStore();
      const group =
        notification.group ?? getTaskSourceRegistry().getGroup(notification.gid);
      const record = store.insertNotification({
        ...notification,
        ...(group ? { group } : {}),
      });
      // 重复事件不重复写入，也不重复系统弹窗
      if (!record) {
        return;
      }

      const hiddenKinds = this.getHiddenNotificationKinds();
      // 站内隐藏分类（偏好里关闭站内通知）不广播 notification-added 即时提示，
      // 列表与角标由下方 notifications-changed 独立刷新，系统通知通道仍按偏好投递
      if (!hiddenKinds.includes(record.category)) {
        this.emit('notification-added', record);
      }
      this.emit('notifications-changed', {
        unread: store.countUnread(hiddenKinds),
      });
      // 任务阶段系统弹窗按短窗口聚合，其他通知仍即时投递
      if (
        record.category === 'task-add' ||
        record.category === 'task-start' ||
        record.category === 'task-complete' ||
        record.category === 'task-error'
      ) {
        this.getSystemNotificationAggregator().push(record);
        return;
      }
      this.getSystemBridge().handle(record);
    } catch (error) {
      // 通知写入或广播失败只记录日志，不阻断下载主流程
      aria2Logger.warn('[Aria2-Notice] 通知写入失败', error);
    }
  }

  /**
   * 记录任务移除事件
   * @param task 任务
   */
  private recordTaskRemoval(task: Aria2MonitorTask) {
    this.startedTaskIds.delete(task.gid);
    const occurredAt = Date.now();
    try {
      getAria2HistoryStore().insertActivity({
        gid: task.gid,
        action: 'remove',
        status: task.status,
        name: task.name,
        detail: '',
        createTime: occurredAt,
      });
    } catch (err) {
      // 活动写入失败不应中断轮询，仅记录缺口
      aria2Logger.warn(
        '[Yuna-Aria2] record activity failed:',
        (err as Error).message,
      );
      this.markActivityGapAt(occurredAt);
    }
  }

  /**
   * 标记活动覆盖率缺口
   * @param at 缺口时间
   */
  private markActivityGapAt(at: number) {
    try {
      const update = getAria2HistoryStore().markActivityCoverageGap(at);
      if (!update) {
        return;
      }
      this.activityThrottle?.push({
        type: 'coverage_degraded',
        generation: update.generation,
        revision: update.revision,
        coverageGapAt: update.coverageGapAt,
      });
    } catch (err) {
      aria2Logger.warn(
        '[Yuna-Aria2] mark activity gap failed:',
        (err as Error).message,
      );
    }
  }

  /**
   * 标记活动与传输覆盖率缺口
   */
  private markCoverageGap() {
    if (this.coverageGapActive) {
      return;
    }
    this.coverageGapActive = true;
    this.transferAccumulator.reset();
    const now = Date.now();
    this.markActivityGapAt(now);
    try {
      const revision = getAria2HistoryStore().markTransferCoverageGap(now);
      this.transferThrottle?.push({
        revision,
        updatedAt: null,
      });
    } catch (err) {
      aria2Logger.warn(
        '[Yuna-Aria2] mark transfer gap failed:',
        (err as Error).message,
      );
    }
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

    this.transferAccumulator.record({
      wallMs: now,
      monotonicMs: performance.now(),
      downloadSpeed,
      uploadSpeed,
    });

    getAria2HistoryStore().insertSample({
      downloadSpeed,
      uploadSpeed,
      activeCount,
      createTime: now,
    });

    // info 空闲静默：全零统计（无任务无速率）对窗口渲染零价值，
    // info 但每个窗口 2s 收到一次无意义 IPC 事件；仅状态从活跃翻转为空闲时补发一次终态，
    // info 此后持续空闲期间跳过广播，消除渲染端事件处理链的常驻压力
    const idle = downloadSpeed === 0 && uploadSpeed === 0 && activeCount === 0;
    if (idle && this.lastStatsBroadcastIdle) {
      return;
    }
    this.lastStatsBroadcastIdle = idle;
    this.emit('stats-updated', {
      downloadSpeed,
      uploadSpeed,
      activeCount,
      createTime: now,
    });

    // info 同步托盘速度与任务栏进度
    syncAppIndicators({
      tasks: this.tasks,
      downloadSpeed,
      uploadSpeed,
    });
  }

  /**
   * 持久化累积的传输分桶增量
   */
  private flushTransferDelta() {
    if (!this.transferAccumulator.hasPending()) {
      return;
    }
    const pending = this.transferAccumulator.getPending();
    const updatedAt =
      this.transferAccumulator.getLatestValidWallMs() ?? Date.now();
    try {
      const revision = getAria2HistoryStore().checkpointTransfer(
        pending,
        updatedAt,
      );
      this.transferAccumulator.clearPending();
      this.transferThrottle?.push({ revision, updatedAt });
    } catch (err) {
      aria2Logger.warn(
        '[Yuna-Aria2] persist transfer stats failed:',
        (err as Error).message,
      );
    }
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
   * 构建通知幂等键
   * @param category 通知分类
   * @param gid 任务标识
   * @param detail 通知详情
   * @param now 当前时间戳
   * @returns 幂等键
   */
  private buildNotificationSourceKey(
    category: Aria2NotificationCategory,
    gid: string,
    detail: string,
    now: number,
  ): string {
    if (
      category === 'task-add' ||
      category === 'task-start' ||
      category === 'task-complete' ||
      category === 'task-error'
    ) {
      return buildTaskNotificationSourceKey(category, gid);
    }
    if (category === 'engine' || category === 'tracker') {
      return buildPeriodicNotificationSourceKey(category, detail, now);
    }
    return '';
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
    group?: DownloadTaskGroupMeta,
  ) {
    const now = Date.now();
    const sourceKey = this.buildNotificationSourceKey(
      category,
      gid,
      body || title,
      now,
    );
    this.publishNotification({
      ...(sourceKey ? { sourceKey } : {}),
      category,
      severity,
      title,
      body,
      gid,
      createTime: now,
      ...(group ? { group } : {}),
    });
  }

  /**
   * 写入插件站内通知
   * 插件通知只进入站内通知中心，不触发系统弹窗
   * @param pluginId 插件标识
   * @param event 通知内容
   */
  addPluginNotification(
    pluginId: string,
    event: Aria2PluginNotificationInput,
  ) {
    const title = event.title.trim() || `插件通知：${pluginId}`;
    this.publishNotification({
      category: 'plugin',
      severity: event.level ?? 'info',
      title,
      body: event.body,
      gid: '',
      createTime: Date.now(),
    });
  }

  /**
   * 广播通知变更
   */
  notifyNotificationsChanged() {
    this.emit('notifications-changed', {
      unread: getAria2HistoryStore().countUnread(
        this.getHiddenNotificationKinds(),
      ),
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

// 注册轻量通知入口，供媒体下载与浏览器桥接复用，避免反向加载主进程入口
// 模块加载即注册，随 Aria2Application 导入链在应用启动早期完成，注册前的通知会由 sink 输出降级告警
setTaskNoticeSink((input) => {
  Aria2Monitor.addNotification(
    input.category,
    input.severity,
    input.title,
    input.body,
    input.gid,
  );
});

setDownloadCenterTaskStateResolver((taskId) => {
  const task = Aria2Monitor.getNotificationTask(taskId);
  if (!task) {
    return null;
  }
  return {
    state: mapAria2State(task.status),
    savePath: task.filePath || task.dir,
  };
});
