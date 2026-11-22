import { HttpError } from './errors';
import { Aria2RpcClient, Aria2RpcError } from './aria2RpcClient';
import { ensureDirectory } from './directoryPolicy';
import { normalizeFileIndexes } from './fileSelection';
import { sanitizeOptions } from './optionPolicy';
import { mapAria2Task, type Aria2TaskRaw } from './taskMapper';
import { buildTaskInspector } from './taskInspector';
import { fetchTrackerList } from './trackerSync';
import {
  isTerminalTaskStatus,
  mergeHistoryRecords,
  type HistoryPersistence,
  type HistoryRecord,
  type TerminalJournalEntry,
  type TerminalJournalPort,
} from './history';
import { logWarn } from '../logger';
import { normalizeUris } from './uriPolicy';
import { planAddUriTasks } from './addUriPlan';
import {
  getTaskOperationGate,
  type TaskOperationGate,
} from './taskOperationGate';
import {
  isTaskNotFoundError,
  pauseTaskIdempotently,
  resumeTaskIdempotently,
} from './taskControl';
import {
  assertAria2ProxyUrl,
  copySettings,
  createDefaultSettings,
  isAria2ProxySupported,
  mergeSettings,
  type ServerSettings,
  type SettingsPersistence,
  type UpdateSettingsOptions,
} from './settings';
import { splitProxyCredentials } from '../../main/utils/aria2/proxy/serializers';
import { buildTuningOptions } from './tuning';
import {
  acquireBtInfoHashAdmission,
  loadBtDuplicateCandidates,
  formatDuplicateConflict,
  inspectBtDuplicate,
} from './btDuplicate';
import {
  addTorrentBuffer,
  addTorrentTask,
  createMemoryTorrentCache,
  type TorrentCache,
} from './torrentAdd';
import { addMetalinkTask } from './metalinkAdd';
import {
  batchPauseTasks,
  batchRemoveTasks,
  batchResumeTasks,
  deleteFiles,
  moveTasks,
  reAddTasks,
  stopSeedingTasks,
} from './taskActions';
import {
  DEFAULT_FILE_DELETION_POLICY,
  type FileDeletionPolicy,
} from './fileDeletion';
import {
  updateSeedTarget,
  updateSeedTargets,
} from './seedTargetTask';
import type { ApplySeedTargetResult } from '../../main/utils/aria2/seedTarget';
import { extractMagnetInfoHash } from '../../main/utils/aria2/task/btInfoHash';
import {
  assertFileSelectionWithinRange,
  isBtFileSelectionStatusAllowed,
  isBtFileTask,
} from '../../main/utils/aria2/task/btFileOptions';
import type {
  AddMetalinkInput,
  AddTaskInput,
  AddTorrentBufferInput,
  AddTorrentInput,
  AddTorrentResult,
  BatchTaskResult,
  BtDuplicatePolicy,
  DeleteFilesInput,
  DeleteFilesResult,
  DirectoryPolicy,
  DownloadCore,
  EngineInfo,
  GlobalStats,
  MoveTasksInput,
  MoveTasksResult,
  ReAddTaskBatchResult,
  ReAddTasksInput,
  StopSeedingBatchResult,
  TaskDto,
  TaskQuery,
  UpdateSeedTargetBatchResult,
  UpdateSeedTargetsInput,
  UpdateSeedTargetInput,
} from './types';

/** 检查器需要读取的 tellStatus 字段 */
const INSPECTOR_STATUS_KEYS = [
  'gid',
  'status',
  'totalLength',
  'completedLength',
  'uploadLength',
  'downloadSpeed',
  'uploadSpeed',
  'connections',
  'dir',
  'files',
  'bittorrent',
  'infoHash',
  'numSeeders',
  'seeder',
  'verifiedLength',
  'verifyIntegrityPending',
  'errorCode',
  'errorMessage',
  'trackers',
  'uris',
  'pieceLength',
  'numPieces',
  'bitfield',
];

/** 任务分段加载器 */
interface TaskSegment {
  /** 分段起始位置 */
  start: number;
  /** 分段数量 */
  count: number;
  /** 读取分段内容 */
  load: (offset: number, limit: number) => Promise<TaskDto[]>;
}

/**
 * 映射并去重任务 DTO
 * @param raws 原始任务列表
 * @returns 去重后的任务列表
 */
const dedupeTaskDtos = (raws: Aria2TaskRaw[]): TaskDto[] => {
  const seen = new Set<string>();
  const result: TaskDto[] = [];
  for (const raw of raws) {
    const dto = mapAria2Task(raw);
    if (!dto.gid || seen.has(dto.gid)) {
      continue;
    }
    seen.add(dto.gid);
    result.push(dto);
  }
  return result;
};

/** 下载核心配置 */
export interface Aria2DownloadCoreOptions {
  /** aria2 RPC 客户端 */
  rpc: Aria2RpcClient;
  /** 目录策略 */
  policy: DirectoryPolicy;
  /** 允许的协议 */
  allowedSchemes: string[];
  /** 单次最多任务数 */
  maxTasksPerAdd: number;
  /** 设置持久化，未提供时仅保存在内存 */
  settingsStore?: SettingsPersistence;
  /** 历史持久化，未提供时不保留历史 */
  historyStore?: HistoryPersistence;
  /** 终态 journal，用于崩溃后恢复终态、活动与传输统计 */
  terminalJournal?: TerminalJournalPort;
  /** 历史最大保留条数 */
  maxHistory?: number;
  /** 种子缓存，未提供时使用进程内存缓存 */
  torrentCache?: TorrentCache;
  /** 设置变更回调 */
  onSettingsChange?: (settings: ServerSettings) => void;
  /** 读取当前即时限速，避免调优基线覆盖生效限速 */
  getSpeedLimitEffective?: () => { download: number; upload: number };
  /** 任务进入终态终结器，返回更新后的任务或 null */
  onTerminalTask?: (task: TaskDto) => Promise<TaskDto | null>;
  /** 任务文件删除策略，默认永久删除 */
  fileDeletion?: FileDeletionPolicy;
}

/**
 * 判断错误是否为任务不存在
 * @param error 原始异常
 * @returns 是否不存在
 */
const isTaskNotFound = (error: unknown): boolean =>
  isTaskNotFoundError(error);

/**
 * 将 RPC 异常转换为对外错误
 * @param error 原始异常
 * @param fallbackCode 兜底错误码
 * @param fallbackMessage 兜底消息
 * @returns 业务错误
 */
const toCoreError = (
  error: unknown,
  fallbackCode: string,
  fallbackMessage: string,
): HttpError => {
  if (error instanceof HttpError) {
    return error;
  }
  const message = error instanceof Error ? error.message : fallbackMessage;
  return new HttpError(502, fallbackCode, message || fallbackMessage);
};

/**
 * 按黑名单排除 Tracker，保留原始顺序并去重
 * @param trackers 配置的 Tracker
 * @param blacklist 黑名单
 * @returns 有效 Tracker
 */
const excludeTrackers = (
  trackers: string[],
  blacklist: string[],
): string[] => {
  const blocked = new Set(blacklist);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const tracker of trackers) {
    if (blocked.has(tracker) || seen.has(tracker)) {
      continue;
    }
    seen.add(tracker);
    result.push(tracker);
  }
  return result;
};

/**
 * 校验输出文件名
 * @param raw 原始文件名
 * @returns 安全文件名
 */
const normalizeOut = (raw: string | undefined): string => {
  const value = (raw || '').trim();
  if (!value) {
    return '';
  }
  if (value.length > 255 || /[\\/]/.test(value) || value.includes('..')) {
    throw new HttpError(400, 'INVALID_OUT', `输出文件名非法：${value}`);
  }
  return value;
};

/** 允许下发的附加请求头 */
const SAFE_REQUEST_HEADERS = new Set([
  'accept',
  'accept-language',
  'origin',
  'range',
  'authorization',
]);

/** 请求头展示名 */
const SAFE_REQUEST_HEADER_DISPLAY: Record<string, string> = {
  accept: 'Accept',
  'accept-language': 'Accept-Language',
  origin: 'Origin',
  range: 'Range',
  authorization: 'Authorization',
};

/** Cookie 名称格式 */
const COOKIE_NAME_PATTERN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

/**
 * 校验并读取请求头文本
 * @param value 原始值
 * @returns 安全文本
 */
const normalizeRequestText = (value: string): string => {
  if (value.length > 8192 || /[\r\n\0]/.test(value)) {
    throw new HttpError(400, 'INVALID_HEADER', '请求头内容不合法');
  }
  return value.trim();
};

/**
 * 构建请求选项
 * @param input 添加任务入参
 * @returns aria2 请求选项
 */
const buildRequestOptions = (
  input: AddTaskInput,
): Record<string, string | string[]> => {
  const result: Record<string, string | string[]> = {};
  if (input.referrer) {
    result.referer = normalizeRequestText(input.referrer);
  }
  if (input.userAgent) {
    result['user-agent'] = normalizeRequestText(input.userAgent);
  }
  const headerLines: string[] = [];
  Object.entries(input.headers ?? {}).forEach(([rawName, rawValue]) => {
    const name = rawName.toLowerCase();
    if (!SAFE_REQUEST_HEADERS.has(name) || typeof rawValue !== 'string') {
      return;
    }
    headerLines.push(
      `${SAFE_REQUEST_HEADER_DISPLAY[name]}: ${normalizeRequestText(rawValue)}`,
    );
  });
  const cookieHeader = (input.cookies ?? [])
    .filter((item) => {
      if (!item || typeof item.name !== 'string') {
        return false;
      }
      if (!COOKIE_NAME_PATTERN.test(item.name)) {
        return false;
      }
      return (
        typeof item.value === 'string' &&
        item.value.length <= 4096 &&
        !/[;\r\n]/.test(item.value)
      );
    })
    .map((item) => `${item.name}=${item.value}`)
    .join('; ');
  if (cookieHeader) {
    headerLines.push(`Cookie: ${cookieHeader}`);
  }
  if (headerLines.length > 0) {
    result.header = headerLines;
  }
  return result;
};

/**
 * 将 aria2 统计值转换为安全数字
 * @param value 原始字符串
 * @returns 非负数字
 */
const toStatNumber = (value: string | undefined): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
};

/** 基于 aria2 JSON-RPC 的下载核心实现 */
export class Aria2DownloadCore implements DownloadCore {
  /** RPC 客户端 */
  private readonly rpc: Aria2RpcClient;
  /** 目录策略 */
  private readonly policy: DirectoryPolicy;
  /** 允许的协议 */
  private readonly allowedSchemes: string[];
  /** 单次最多任务数 */
  private readonly maxTasksPerAdd: number;
  /** 设置持久化 */
  private readonly settingsStore?: SettingsPersistence;
  /** 历史持久化 */
  private readonly historyStore?: HistoryPersistence;
  /** 终态 journal */
  private readonly terminalJournal?: TerminalJournalPort;
  /** 历史最大保留条数 */
  private readonly maxHistory: number;
  /** 种子缓存 */
  private readonly torrentCache: TorrentCache;
  /** 设置缓存 */
  private cachedSettings: ServerSettings | null = null;
  /** 设置变更回调 */
  private readonly onSettingsChange?: (settings: ServerSettings) => void;
  /** 即时限速读取器 */
  private readonly getSpeedLimitEffective?: () => {
    download: number;
    upload: number;
  };
  /** 任务进入终态终结器 */
  private readonly onTerminalTask?: (task: TaskDto) => Promise<TaskDto | null>;
  /** 任务文件删除策略 */
  private readonly fileDeletion: FileDeletionPolicy;
  /** 历史读写串行锁 */
  private historyLock: Promise<void> = Promise.resolve();
  /** 任务操作闸门，同一引擎实例共享 */
  private readonly gate: TaskOperationGate;

  constructor(options: Aria2DownloadCoreOptions) {
    this.rpc = options.rpc;
    this.policy = options.policy;
    this.allowedSchemes = options.allowedSchemes;
    this.maxTasksPerAdd = options.maxTasksPerAdd;
    this.settingsStore = options.settingsStore;
    this.historyStore = options.historyStore;
    this.terminalJournal = options.terminalJournal;
    this.maxHistory = Math.max(1, options.maxHistory ?? 1000);
    this.torrentCache = options.torrentCache ?? createMemoryTorrentCache();
    this.onSettingsChange = options.onSettingsChange;
    this.getSpeedLimitEffective = options.getSpeedLimitEffective;
    this.onTerminalTask = options.onTerminalTask;
    this.fileDeletion = options.fileDeletion ?? DEFAULT_FILE_DELETION_POLICY;
    this.gate = getTaskOperationGate(options.rpc);
  }

  /**
   * 串行执行历史读写，避免采集与接口并发覆盖
   * @param operation 历史操作
   * @returns 操作结果
   */
  private withHistoryLock<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.historyLock.then(operation, operation);
    this.historyLock = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  /**
   * 历史有变化时写入文件
   * @param stored 原记录
   * @param next 新记录
   */
  private async persistHistoryIfChanged(
    stored: HistoryRecord[],
    next: HistoryRecord[],
  ): Promise<void> {
    if (!this.historyStore) {
      return;
    }
    if (JSON.stringify(stored) === JSON.stringify(next)) {
      return;
    }
    await this.historyStore.write(next);
  }

  /**
   * 删除单条历史记录
   * @param gid 任务 GID
   */
  private async removeHistory(gid: string): Promise<void> {
    if (!this.historyStore) {
      return;
    }
    await this.withHistoryLock(() => this.historyStore?.remove(gid) ?? Promise.resolve());
  }

  /**
   * 执行终态终结器，异常时回退原始任务
   * @param task 终态任务
   * @returns 终结后的任务
   */
  private async finalizeTerminalTask(task: TaskDto): Promise<TaskDto> {
    if (!this.onTerminalTask) {
      return task;
    }
    try {
      const finalized = await this.onTerminalTask(task);
      return finalized ?? task;
    } catch {
      return task;
    }
  }

  /**
   * 复用已持久化的文件路径，避免后续采集覆盖终结结果
   * @param task 本次采集任务
   * @param previous 已持久化任务
   * @returns 保留终结路径的任务
   */
  private preserveFinalPath(task: TaskDto, previous: TaskDto): TaskDto {
    const previousPath = previous.files[0]?.path;
    if (!previousPath || task.files.length === 0) {
      return task;
    }
    return {
      ...task,
      files: task.files.map((file, index) =>
        index === 0 ? { ...file, path: previousPath } : file,
      ),
    };
  }

  /**
   * 准备待合并的任务快照：新任务先终结，已存在任务保留终结路径
   * @param stored 已持久化记录
   * @param incoming 本次采集任务
   * @returns 去重后的任务快照
   */
  private async prepareHistoryIncoming(
    stored: HistoryRecord[],
    incoming: TaskDto[],
  ): Promise<TaskDto[]> {
    const storedByGid = new Map(
      stored.map((record) => [record.task.gid, record.task]),
    );
    const seen = new Set<string>();
    const prepared: TaskDto[] = [];
    for (const task of incoming) {
      if (!task.gid || seen.has(task.gid)) {
        continue;
      }
      seen.add(task.gid);
      const previous = storedByGid.get(task.gid);
      if (previous) {
        prepared.push(this.preserveFinalPath(task, previous));
        continue;
      }
      prepared.push(await this.finalizeTerminalTask(task));
    }
    return prepared;
  }

  /**
   * 收集需要写入终态 journal 的任务
   * 仅记录新增或状态发生变化的终态任务，避免重复追加
   * @param stored 已持久化记录
   * @param incoming 本次待写入任务
   * @param now 当前时间
   * @returns 终态记录
   */
  private collectTerminalJournalEntries(
    stored: HistoryRecord[],
    incoming: TaskDto[],
    now: number,
  ): TerminalJournalEntry[] {
    if (!this.terminalJournal) {
      return [];
    }
    const previousByGid = new Map(
      stored.map((record) => [record.task.gid, record]),
    );
    const entries: TerminalJournalEntry[] = [];
    for (const task of incoming) {
      if (!task.gid || !isTerminalTaskStatus(task.status)) {
        continue;
      }
      const previous = previousByGid.get(task.gid);
      if (previous && previous.task.status === task.status) {
        continue;
      }
      entries.push({
        gid: task.gid,
        status: task.status,
        occurredAt: previous?.recordedAt ?? now,
        task,
      });
    }
    return entries;
  }

  /**
   * 先写 durable 终态 journal，再更新常规历史、活动与传输统计
   * journal 写入失败时继续写历史，避免影响主流程
   * @param stored 已持久化记录
   * @param incoming 本次待写入任务
   * @param now 当前时间
   * @returns 合并后的记录
   */
  private async persistHistoryWithJournal(
    stored: HistoryRecord[],
    incoming: TaskDto[],
    now: number,
  ): Promise<HistoryRecord[]> {
    const entries = this.collectTerminalJournalEntries(stored, incoming, now);
    const journaledGids: string[] = [];
    if (this.terminalJournal && entries.length > 0) {
      try {
        if (this.terminalJournal.appendMany) {
          this.terminalJournal.appendMany(entries);
          journaledGids.push(...entries.map((entry) => entry.gid));
        } else {
          for (const entry of entries) {
            this.terminalJournal.append(entry);
            journaledGids.push(entry.gid);
          }
        }
      } catch (error) {
        journaledGids.length = 0;
        logWarn(
          `终态 journal 写入失败：${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }

    const next = mergeHistoryRecords(stored, incoming, now, this.maxHistory);
    await this.persistHistoryIfChanged(stored, next);

    for (const gid of journaledGids) {
      try {
        this.terminalJournal?.markApplied(gid);
      } catch (error) {
        logWarn(
          `终态 journal 标记失败：${gid}：${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
    return next;
  }

  /**
   * 记录外部来源的历史任务，按 GID 合并去重
   * @param task 任务快照
   */
  async recordHistoryTask(task: TaskDto): Promise<void> {
    const store = this.historyStore;
    if (!store || !task.gid) {
      return;
    }
    await this.withHistoryLock(async () => {
      const stored = await store.read();
      await this.persistHistoryWithJournal(stored, [task], Date.now());
    });
  }

  /**
   * 查询任务列表
   * @param query 查询参数
   * @returns 任务 DTO 列表
   */
  async listTasks(query: TaskQuery): Promise<TaskDto[]> {
    try {
      if (query.status === 'active') {
        const active = dedupeTaskDtos(await this.rpc.tellActive());
        return active.slice(query.offset, query.offset + query.limit);
      }
      if (query.status === 'waiting') {
        const waiting = await this.rpc.tellWaiting(query.offset, query.limit);
        return dedupeTaskDtos(waiting);
      }
      if (query.status === 'stopped') {
        const stopped = await this.rpc.tellStopped(query.offset, query.limit);
        return dedupeTaskDtos(stopped);
      }

      return await this.listAllTasks(query);
    } catch (error) {
      throw toCoreError(error, 'ARIA2_UNAVAILABLE', '无法连接 aria2 引擎');
    }
  }

  /**
   * 按活动、等待、停止顺序合并全部分页
   * @param query 查询参数
   * @returns 当前页任务
   */
  private async listAllTasks(query: TaskQuery): Promise<TaskDto[]> {
    const [stats, activeRaw] = await Promise.all([
      this.getStats(),
      this.rpc.tellActive(),
    ]);
    const active = dedupeTaskDtos(activeRaw);
    const waitingCount = Math.max(0, stats.numWaiting);
    const stoppedCount = Math.max(0, stats.numStopped);
    const segments: TaskSegment[] = [
      {
        start: 0,
        count: active.length,
        load: async (offset, limit) =>
          active.slice(offset, offset + limit),
      },
      {
        start: active.length,
        count: waitingCount,
        load: async (offset, limit) =>
          dedupeTaskDtos(await this.rpc.tellWaiting(offset, limit)),
      },
      {
        start: active.length + waitingCount,
        count: stoppedCount,
        load: async (offset, limit) =>
          dedupeTaskDtos(await this.rpc.tellStopped(offset, limit)),
      },
    ];
    const pageStart = query.offset;
    const pageEnd = query.offset + query.limit;
    const page: TaskDto[] = [];
    const seen = new Set<string>();
    for (const segment of segments) {
      const from = Math.max(pageStart, segment.start);
      const to = Math.min(pageEnd, segment.start + segment.count);
      if (from >= to) {
        continue;
      }
      const items = await segment.load(from - segment.start, to - from);
      for (const item of items) {
        if (item.gid && !seen.has(item.gid)) {
          seen.add(item.gid);
          page.push(item);
        }
      }
    }
    return page;
  }

  /**
   * 查询单个任务详情
   * @param gid 任务 ID
   * @returns 任务 DTO
   */
  async getTask(gid: string): Promise<TaskDto> {
    try {
      const raw = await this.rpc.tellStatus(gid);
      return mapAria2Task(raw);
    } catch (error) {
      if (isTaskNotFound(error)) {
        throw new HttpError(404, 'TASK_NOT_FOUND', `任务不存在：${gid}`);
      }
      throw toCoreError(error, 'ARIA2_TASK_STATUS_FAILED', '查询任务详情失败');
    }
  }

  /**
   * 查询任务检查器详情
   * @param gid 任务 ID
   * @returns 带检查器字段的任务 DTO
   */
  async getTaskInspector(gid: string): Promise<TaskDto> {
    let raw: Aria2TaskRaw;
    try {
      raw = await this.rpc.tellStatus(gid, INSPECTOR_STATUS_KEYS);
    } catch (error) {
      if (isTaskNotFound(error)) {
        throw new HttpError(404, 'TASK_NOT_FOUND', `任务不存在：${gid}`);
      }
      throw toCoreError(error, 'ARIA2_TASK_STATUS_FAILED', '查询任务详情失败');
    }

    const [optionsResult, peersResult, serversResult, urisResult] =
      await Promise.allSettled([
        this.rpc.getOption(gid),
        this.rpc.getPeers(gid),
        this.rpc.getServers(gid),
        this.rpc.getUris(gid),
      ] as const);

    return buildTaskInspector(mapAria2Task(raw), raw, {
      ...(optionsResult.status === 'fulfilled'
        ? { options: optionsResult.value }
        : {}),
      ...(peersResult.status === 'fulfilled'
        ? { peers: peersResult.value }
        : {}),
      ...(serversResult.status === 'fulfilled'
        ? { servers: serversResult.value }
        : {}),
      ...(urisResult.status === 'fulfilled'
        ? { uris: urisResult.value }
        : {}),
    });
  }

  /**
   * 设置 BT 任务选中的文件
   * @param gid 任务 ID
   * @param indexes 文件序号列表（1-based）
   */
  async setTaskFiles(gid: string, indexes: number[]): Promise<void> {
    await this.gate.runTask(`task:${gid}`, () =>
      this.setTaskFilesUnlocked(gid, indexes),
    );
  }

  /**
   * 在任务锁内设置 BT 任务选中的文件
   * @param gid 任务 ID
   * @param indexes 文件序号列表（1-based）
   */
  private async setTaskFilesUnlocked(
    gid: string,
    indexes: number[],
  ): Promise<void> {
    const normalized = normalizeFileIndexes(indexes);
    let raw: Aria2TaskRaw;
    try {
      raw = await this.rpc.tellStatus(gid, [
        'status',
        'files',
        'bittorrent',
        'infoHash',
      ]);
    } catch (error) {
      if (isTaskNotFound(error)) {
        throw new HttpError(404, 'TASK_NOT_FOUND', `任务不存在：${gid}`);
      }
      throw toCoreError(error, 'ARIA2_TASK_STATUS_FAILED', '读取任务文件失败');
    }
    if (!isBtFileTask(raw)) {
      throw new HttpError(
        400,
        'BT_FILE_SELECTION_NOT_BT',
        '仅 BT 任务支持调整文件选择',
      );
    }
    const status = raw.status ?? '';
    if (status && !isBtFileSelectionStatusAllowed(status)) {
      throw new HttpError(
        409,
        'BT_FILE_SELECTION_STATUS_UNSUPPORTED',
        '当前任务状态不支持调整文件选择',
      );
    }
    try {
      assertFileSelectionWithinRange(normalized, raw.files?.length ?? 0);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : '文件序号超出范围';
      throw new HttpError(400, 'FILE_INDEX_OUT_OF_RANGE', message);
    }
    try {
      await this.rpc.changeOption(gid, {
        'select-file': normalized.join(','),
      });
    } catch (error) {
      if (isTaskNotFound(error)) {
        throw new HttpError(404, 'TASK_NOT_FOUND', `任务不存在：${gid}`);
      }
      throw toCoreError(error, 'ARIA2_SELECT_FILES_FAILED', '设置任务文件失败');
    }
  }

  /**
   * 添加任务
   * @param input 添加参数
   * @returns GID 列表
   */
  async addTasks(input: AddTaskInput): Promise<string[]> {
    const uris = normalizeUris(input.uris, {
      allowedSchemes: this.allowedSchemes,
      maxTasks: this.maxTasksPerAdd,
    });
    const out = normalizeOut(input.out);

    const options = sanitizeOptions(input.options);
    const dir = await ensureDirectory(this.policy, input.dir);
    const engineOptions: Record<string, string | string[]> = {
      ...options,
      ...buildRequestOptions(input),
      dir,
    };
    if (out) {
      engineOptions.out = out;
    }

    const duplicatePolicy: BtDuplicatePolicy =
      input.duplicatePolicy ?? 'reuse';
    // 指定输出文件名时多个地址表示同一任务的镜像，否则每个唯一地址独立建任务
    const plans = planAddUriTasks(uris, Boolean(out));
    const gids: string[] = [];
    for (const plan of plans) {
      try {
        const gid = await this.gate.runTask(
          `add:${plan.uris[0]}`,
          async (): Promise<string> => {
            if (plan.uris.length === 1) {
              const magnetHash = extractMagnetInfoHash(plan.uris[0]);
              if (magnetHash) {
                // 同一 info hash 的查重与创建必须串行，避免并发重复任务
                const release =
                  await acquireBtInfoHashAdmission(magnetHash);
                try {
                  return await this.addUriTask(
                    plan.uris,
                    engineOptions,
                    magnetHash,
                    dir,
                    duplicatePolicy,
                  );
                } finally {
                  release();
                }
              }
            }
            return this.addUriTask(
              plan.uris,
              engineOptions,
              '',
              dir,
              duplicatePolicy,
            );
          },
        );
        gids.push(gid);
      } catch (error) {
        if (error instanceof HttpError) {
          throw error;
        }
        const message = error instanceof Error ? error.message : '添加任务失败';
        throw new HttpError(
          502,
          'ARIA2_ADD_FAILED',
          `第 ${plan.sourceIndex + 1} 个任务添加失败：${message}`,
        );
      }
    }
    return gids;
  }

  /**
   * 创建单个 URI 任务，必要时复用或拒绝重复 BT 任务
   * @param uris 任务地址；多个地址表示镜像
   * @param engineOptions 引擎选项
   * @param magnetHash magnet info hash
   * @param dir 下载目录
   * @param duplicatePolicy BT 去重策略
   * @returns 任务 GID
   */
  private async addUriTask(
    uris: string[],
    engineOptions: Record<string, string | string[]>,
    magnetHash: string,
    dir: string,
    duplicatePolicy: BtDuplicatePolicy,
  ): Promise<string> {
    if (magnetHash) {
      const candidates = await loadBtDuplicateCandidates(
        this.rpc,
        magnetHash,
      );
      const admission = inspectBtDuplicate(candidates, {
        infoHash: magnetHash,
        saveDir: dir,
        selectedFiles: [],
        duplicatePolicy,
      });
      if (admission.action === 'conflict') {
        throw new HttpError(
          409,
          'BT_DUPLICATE_CONFLICT',
          formatDuplicateConflict(admission.conflict),
        );
      }
      if (admission.action === 'reuse') {
        return admission.gid;
      }
    }

    const gid = await this.rpc.addUri(uris, engineOptions);
    if (!gid) {
      throw new Aria2RpcError('aria2 未返回 GID');
    }
    return gid;
  }

  /**
   * 添加种子任务
   * @param input 添加参数
   * @returns 添加结果
   */
  async addTorrentTasks(input: AddTorrentInput): Promise<AddTorrentResult> {
    return this.gate.runTask('add:torrent', () =>
      addTorrentTask(
        {
          rpc: this.rpc,
          policy: this.policy,
          torrentCache: this.torrentCache,
          allowedSchemes: this.allowedSchemes,
          maxTasksPerAdd: this.maxTasksPerAdd,
        },
        input,
      ),
    );
  }

  /**
   * 添加原始种子任务
   * @param input 添加参数
   * @returns 添加结果
   */
  async addTorrentBuffer(
    input: AddTorrentBufferInput,
  ): Promise<AddTorrentResult> {
    return this.gate.runTask('add:torrent', () =>
      addTorrentBuffer(
        {
          rpc: this.rpc,
          policy: this.policy,
          torrentCache: this.torrentCache,
          allowedSchemes: this.allowedSchemes,
          maxTasksPerAdd: this.maxTasksPerAdd,
        },
        input,
      ),
    );
  }

  /**
   * 添加 Metalink 任务
   * @param input 添加参数
   * @returns GID 列表
   */
  async addMetalinkTasks(input: AddMetalinkInput): Promise<string[]> {
    return this.gate.runTask('add:metalink', () =>
      addMetalinkTask({ rpc: this.rpc, policy: this.policy }, input),
    );
  }

  /**
   * 批量暂停任务
   * @param gids 任务 GID 列表
   * @returns 批量结果
   */
  async batchPause(gids: string[]): Promise<BatchTaskResult> {
    return batchPauseTasks({ rpc: this.rpc, policy: this.policy, torrentCache: this.torrentCache }, gids);
  }

  /**
   * 批量恢复任务
   * @param gids 任务 GID 列表
   * @returns 批量结果
   */
  async batchResume(gids: string[]): Promise<BatchTaskResult> {
    return batchResumeTasks({ rpc: this.rpc, policy: this.policy, torrentCache: this.torrentCache }, gids);
  }

  /**
   * 批量删除任务
   * @param gids 任务 GID 列表
   * @returns 批量结果
   */
  async batchRemove(gids: string[]): Promise<BatchTaskResult> {
    return batchRemoveTasks(
      {
        rpc: this.rpc,
        policy: this.policy,
        torrentCache: this.torrentCache,
        removeHistory: (gid) => this.removeHistory(gid),
      },
      gids,
    );
  }

  /**
   * 批量移动等待队列任务
   * @param input 移动参数
   * @returns 移动结果
   */
  async moveTasks(input: MoveTasksInput): Promise<MoveTasksResult> {
    return moveTasks(
      { rpc: this.rpc, policy: this.policy, torrentCache: this.torrentCache },
      input,
    );
  }

  /**
   * 批量重新添加任务
   * @param input 重加参数
   * @returns 批量结果
   */
  async reAddTasks(input: ReAddTasksInput): Promise<ReAddTaskBatchResult> {
    return reAddTasks(
      {
        rpc: this.rpc,
        torrentCache: this.torrentCache,
        removeHistory: (gid) => this.removeHistory(gid),
      },
      input,
    );
  }

  /**
   * 批量停止做种
   * @param gids 任务 GID 列表
   * @returns 批量结果
   */
  async stopSeeding(gids: string[]): Promise<StopSeedingBatchResult> {
    return stopSeedingTasks(
      { rpc: this.rpc, policy: this.policy, torrentCache: this.torrentCache },
      gids,
    );
  }

  /**
   * 更新单个任务做种目标
   * @param input 更新入参
   * @returns 更新结果
   */
  async updateSeedTarget(
    input: UpdateSeedTargetInput,
  ): Promise<ApplySeedTargetResult> {
    return updateSeedTarget({ rpc: this.rpc }, input);
  }

  /**
   * 批量更新任务做种目标
   * @param input 批量更新入参
   * @returns 批量更新结果
   */
  async updateSeedTargets(
    input: UpdateSeedTargetsInput,
  ): Promise<UpdateSeedTargetBatchResult> {
    return updateSeedTargets({ rpc: this.rpc }, input);
  }

  /**
   * 批量删除任务及本地文件
   * @param input 删除入参
   * @returns 删除结果
   */
  async deleteFiles(input: DeleteFilesInput): Promise<DeleteFilesResult> {
    return deleteFiles(
      {
        rpc: this.rpc,
        policy: this.policy,
        torrentCache: this.torrentCache,
        removeHistory: (gid) => this.removeHistory(gid),
        deletion: this.fileDeletion,
      },
      input,
    );
  }

  /**
   * 取消任务
   * @param gid 任务 ID
   */
  async cancelTask(gid: string): Promise<void> {
    await this.gate.runTask(`task:${gid}`, () =>
      this.cancelTaskUnlocked(gid),
    );
  }

  /**
   * 在任务锁内取消任务
   * @param gid 任务 ID
   */
  private async cancelTaskUnlocked(gid: string): Promise<void> {
    let removed = false;
    try {
      await this.rpc.forceRemove(gid);
      removed = true;
    } catch (error) {
      if (!isTaskNotFound(error)) {
        throw toCoreError(error, 'ARIA2_CANCEL_FAILED', '取消任务失败');
      }
    }
    if (removed) {
      await this.removeHistory(gid);
      return;
    }

    try {
      await this.rpc.removeDownloadResult(gid);
    } catch (error) {
      if (isTaskNotFound(error)) {
        throw new HttpError(404, 'TASK_NOT_FOUND', `任务不存在：${gid}`);
      }
      throw toCoreError(error, 'ARIA2_CANCEL_FAILED', '删除任务记录失败');
    }
    await this.removeHistory(gid);
  }

  /**
   * 暂停任务
   * @param gid 任务 ID
   */
  async pauseTask(gid: string): Promise<void> {
    await this.gate.runTask(`task:${gid}`, () =>
      this.pauseTaskUnlocked(gid),
    );
  }

  /**
   * 在任务锁内暂停任务
   * @param gid 任务 ID
   */
  private async pauseTaskUnlocked(gid: string): Promise<void> {
    try {
      await pauseTaskIdempotently(this.rpc, gid);
    } catch (error) {
      if (isTaskNotFound(error)) {
        throw new HttpError(404, 'TASK_NOT_FOUND', `任务不存在：${gid}`);
      }
      throw toCoreError(error, 'ARIA2_PAUSE_FAILED', '暂停任务失败');
    }
  }

  /**
   * 恢复任务
   * @param gid 任务 ID
   */
  async resumeTask(gid: string): Promise<void> {
    await this.gate.runTask(`task:${gid}`, () =>
      this.resumeTaskUnlocked(gid),
    );
  }

  /**
   * 在任务锁内恢复任务
   * @param gid 任务 ID
   */
  private async resumeTaskUnlocked(gid: string): Promise<void> {
    try {
      await resumeTaskIdempotently(this.rpc, gid);
    } catch (error) {
      if (isTaskNotFound(error)) {
        throw new HttpError(404, 'TASK_NOT_FOUND', `任务不存在：${gid}`);
      }
      throw toCoreError(error, 'ARIA2_RESUME_FAILED', '恢复任务失败');
    }
  }

  /**
   * 删除任务；活动任务直接移除，已停止任务清理记录
   * @param gid 任务 ID
   */
  async removeTask(gid: string): Promise<void> {
    await this.gate.runTask(`task:${gid}`, () =>
      this.removeTaskUnlocked(gid),
    );
  }

  /**
   * 在任务锁内删除任务
   * @param gid 任务 ID
   */
  private async removeTaskUnlocked(gid: string): Promise<void> {
    let removed = false;
    try {
      await this.rpc.remove(gid);
      removed = true;
    } catch (error) {
      if (!isTaskNotFound(error)) {
        throw toCoreError(error, 'ARIA2_REMOVE_FAILED', '删除任务失败');
      }
    }
    if (removed) {
      await this.removeHistory(gid);
      return;
    }

    try {
      await this.rpc.removeDownloadResult(gid);
    } catch (error) {
      // 重复删除已不存在的任务按幂等成功处理，与批量删除语义保持一致
      if (isTaskNotFound(error)) {
        await this.removeHistory(gid);
        return;
      }
      throw toCoreError(error, 'ARIA2_REMOVE_FAILED', '删除任务记录失败');
    }
    await this.removeHistory(gid);
  }

  /**
   * 暂停全部任务
   */
  async pauseAll(): Promise<void> {
    await this.gate.runGlobal(async () => {
      try {
        await this.rpc.pauseAll();
      } catch (error) {
        throw toCoreError(error, 'ARIA2_PAUSE_ALL_FAILED', '暂停全部任务失败');
      }
    });
  }

  /**
   * 恢复全部任务
   */
  async resumeAll(): Promise<void> {
    await this.gate.runGlobal(async () => {
      try {
        await this.rpc.unpauseAll();
      } catch (error) {
        throw toCoreError(error, 'ARIA2_RESUME_ALL_FAILED', '恢复全部任务失败');
      }
    });
  }

  /**
   * 清理全部已停止记录
   */
  async clearStopped(): Promise<void> {
    await this.gate.runGlobal(async () => {
      let rpcError: unknown = null;
      try {
        await this.rpc.purgeDownloadResult();
      } catch (error) {
        rpcError = error;
      }

      if (this.historyStore) {
        await this.withHistoryLock(
          () => this.historyStore?.clear() ?? Promise.resolve(),
        );
      }

      if (rpcError) {
        throw toCoreError(rpcError, 'ARIA2_CLEAR_FAILED', '清理已停止任务失败');
      }
    });
  }

  /**
   * 查询全局统计
   * @returns 全局统计
   */
  async getStats(): Promise<GlobalStats> {
    try {
      const raw = await this.rpc.getGlobalStat();
      return {
        downloadSpeed: toStatNumber(raw.downloadSpeed),
        uploadSpeed: toStatNumber(raw.uploadSpeed),
        numActive: toStatNumber(raw.numActive),
        numWaiting: toStatNumber(raw.numWaiting),
        numStopped: toStatNumber(raw.numStopped),
        numStoppedTotal: toStatNumber(raw.numStoppedTotal),
      };
    } catch (error) {
      throw toCoreError(error, 'ARIA2_STATS_FAILED', '查询下载统计失败');
    }
  }

  /**
   * 查询引擎信息
   * @returns 引擎信息
   */
  async engineInfo(): Promise<EngineInfo> {
    try {
      const version = await this.rpc.getVersion();
      return {
        reachable: true,
        version: version.version || 'unknown',
        error: '',
      };
    } catch (error) {
      return {
        reachable: false,
        version: '',
        error: error instanceof Error ? error.message : 'aria2 不可达',
      };
    }
  }

  /**
   * 查询设置
   * @returns 当前代理与 Tracker 设置
   */
  async getSettings(): Promise<ServerSettings> {
    if (!this.cachedSettings) {
      this.cachedSettings = this.settingsStore
        ? await this.settingsStore.read()
        : createDefaultSettings();
    }
    return copySettings(this.cachedSettings);
  }

  /**
   * 更新设置：全局选项应用期间独占任务闸门
   * @param input 待更新字段
   * @param options 本次下发覆盖项
   * @returns 更新后的设置
   */
  async updateSettings(
    input: Partial<ServerSettings>,
    options: UpdateSettingsOptions = {},
  ): Promise<ServerSettings> {
    return this.gate.runGlobal(() =>
      this.updateSettingsUnlocked(input, options),
    );
  }

  /**
   * 应用设置并在成功后持久化
   * @param input 待更新字段
   * @param options 本次下发覆盖项
   * @returns 更新后的设置
   */
  private async updateSettingsUnlocked(
    input: Partial<ServerSettings>,
    options: UpdateSettingsOptions = {},
  ): Promise<ServerSettings> {
    const current = await this.getSettings();
    const next = mergeSettings(current, input);
    const proxyUrlChanged = next.proxyUrl !== current.proxyUrl;
    const proxyChanged =
      proxyUrlChanged ||
      next.proxyUsername !== current.proxyUsername ||
      next.proxyPassword !== current.proxyPassword;
    if (proxyUrlChanged) {
      assertAria2ProxyUrl(next.proxyUrl);
    }
    const engineProxyUrl = isAria2ProxySupported(next.proxyUrl)
      ? next.proxyUrl
      : '';
    const proxyParts = splitProxyCredentials(engineProxyUrl);
    const proxyUser = next.proxyUsername || proxyParts.user;
    const proxyPassword = next.proxyPassword || proxyParts.password;
    const includeProxyAuth = Boolean(
      proxyUser ||
        proxyPassword ||
        current.proxyUsername ||
        current.proxyPassword,
    );
    if (next.proxyUrl && !engineProxyUrl) {
      logWarn('已保存的代理协议不受 aria2 支持，本次按直连应用；请改为 HTTP/HTTPS 代理');
    }
    const effectiveTrackers =
      options.effectiveTrackers ?? excludeTrackers(next.trackers, next.blacklist);

    // 调优下发全局基线；限速方向生效时由限速服务即时值优先
    const tuningOptions = buildTuningOptions(next.tuning);
    const speedLimit = this.getSpeedLimitEffective?.() ?? {
      download: 0,
      upload: 0,
    };
    if (speedLimit.download > 0) {
      delete tuningOptions['max-overall-download-limit'];
    }
    if (speedLimit.upload > 0) {
      delete tuningOptions['max-overall-upload-limit'];
    }

    try {
      await this.rpc.changeGlobalOption({
        'all-proxy': proxyParts.url,
        ...(includeProxyAuth
          ? {
              'all-proxy-user': proxyUser,
              'all-proxy-passwd': proxyPassword,
            }
          : {}),
        'no-proxy': next.noProxy,
        'bt-tracker': effectiveTrackers.join(','),
        'bt-exclude-tracker': next.blacklist.join(','),
        ...tuningOptions,
      });
    } catch (error) {
      if (proxyChanged) {
        throw new HttpError(
          502,
          'PROXY_APPLY_FAILED',
          '代理应用失败，已保持原有代理设置与直连回退；请检查代理地址、端口与认证后重试',
        );
      }
      throw toCoreError(error, 'ARIA2_SETTINGS_FAILED', '应用下载设置失败');
    }

    this.cachedSettings = copySettings(next);
    if (this.settingsStore) {
      try {
        await this.settingsStore.write(next);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : '写入设置文件失败';
        throw new HttpError(500, 'SETTINGS_PERSIST_FAILED', message);
      }
    }
    this.onSettingsChange?.(copySettings(next));

    return copySettings(next);
  }

  /**
   * 从远程地址同步 Tracker 并应用
   * @param url Tracker 源地址
   * @returns 更新后的设置
   */
  async syncTrackers(url: string): Promise<ServerSettings> {
    const trackers = await fetchTrackerList(url);
    return this.updateSettings({ trackers });
  }

  /**
   * 采集并持久化已停止任务历史
   */
  async captureHistory(): Promise<void> {
    if (!this.historyStore) {
      return;
    }

    let stopped: Aria2TaskRaw[];
    try {
      stopped = await this.rpc.tellStopped(0, this.maxHistory);
    } catch {
      return;
    }
    const incoming = stopped.map(mapAria2Task);

    await this.withHistoryLock(async () => {
      const store = this.historyStore;
      if (!store) {
        return;
      }
      const stored = await store.read();
      const prepared = await this.prepareHistoryIncoming(stored, incoming);
      await this.persistHistoryWithJournal(stored, prepared, Date.now());
    });
  }

  /**
   * 查询已停止任务历史，aria2 不可用时回退到持久化记录
   * @param query 分页参数
   * @returns 历史任务列表
   */
  async listHistory(query: TaskQuery): Promise<TaskDto[]> {
    if (!this.historyStore) {
      try {
        const stopped = await this.rpc.tellStopped(query.offset, query.limit);
        return stopped.map(mapAria2Task);
      } catch (error) {
        throw toCoreError(error, 'ARIA2_UNAVAILABLE', '无法连接 aria2 引擎');
      }
    }

    const store = this.historyStore;
    let stopped: Aria2TaskRaw[] | null = null;
    let rpcError: unknown = null;
    try {
      stopped = await this.rpc.tellStopped(0, this.maxHistory);
    } catch (error) {
      rpcError = error;
    }

    return this.withHistoryLock(async () => {
      const stored = await store.read();
      if (!stopped) {
        if (stored.length === 0) {
          throw toCoreError(rpcError, 'ARIA2_UNAVAILABLE', '无法连接 aria2 引擎');
        }
        return stored
          .slice(query.offset, query.offset + query.limit)
          .map((record) => record.task);
      }

      const prepared = await this.prepareHistoryIncoming(
        stored,
        stopped.map(mapAria2Task),
      );
      const next = await this.persistHistoryWithJournal(
        stored,
        prepared,
        Date.now(),
      );
      return next
        .slice(query.offset, query.offset + query.limit)
        .map((record) => record.task);
    });
  }
}
