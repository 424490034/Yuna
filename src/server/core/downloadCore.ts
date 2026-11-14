import { HttpError } from './errors';
import { Aria2RpcClient, Aria2RpcError } from './aria2RpcClient';
import { ensureDirectory } from './directoryPolicy';
import { normalizeFileIndexes } from './fileSelection';
import { sanitizeOptions } from './optionPolicy';
import { mapAria2Task } from './taskMapper';
import { fetchTrackerList } from './trackerSync';
import { normalizeUris } from './uriPolicy';
import {
  copySettings,
  createDefaultSettings,
  mergeSettings,
  type ServerSettings,
  type SettingsPersistence,
} from './settings';
import type {
  AddTaskInput,
  DirectoryPolicy,
  DownloadCore,
  EngineInfo,
  GlobalStats,
  TaskDto,
  TaskQuery,
} from './types';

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
}

/**
 * 判断错误是否为任务不存在
 * @param error 原始异常
 * @returns 是否不存在
 */
const isTaskNotFound = (error: unknown): boolean => {
  if (!(error instanceof Aria2RpcError)) {
    return false;
  }
  return /not found|not exist|不存在/i.test(error.message);
};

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
  /** 设置缓存 */
  private cachedSettings: ServerSettings | null = null;

  constructor(options: Aria2DownloadCoreOptions) {
    this.rpc = options.rpc;
    this.policy = options.policy;
    this.allowedSchemes = options.allowedSchemes;
    this.maxTasksPerAdd = options.maxTasksPerAdd;
    this.settingsStore = options.settingsStore;
  }

  /**
   * 查询任务列表
   * @param query 查询参数
   * @returns 任务 DTO 列表
   */
  async listTasks(query: TaskQuery): Promise<TaskDto[]> {
    try {
      if (query.status === 'active') {
        const active = await this.rpc.tellActive();
        return active.map(mapAria2Task);
      }
      if (query.status === 'waiting') {
        const waiting = await this.rpc.tellWaiting(query.offset, query.limit);
        return waiting.map(mapAria2Task);
      }
      if (query.status === 'stopped') {
        const stopped = await this.rpc.tellStopped(query.offset, query.limit);
        return stopped.map(mapAria2Task);
      }

      const [active, waiting, stopped] = await Promise.all([
        this.rpc.tellActive(),
        this.rpc.tellWaiting(query.offset, query.limit),
        this.rpc.tellStopped(query.offset, query.limit),
      ]);
      const tasks = [...active, ...waiting, ...stopped];
      const deduped = new Map<string, TaskDto>();
      for (const task of tasks) {
        const dto = mapAria2Task(task);
        if (dto.gid && !deduped.has(dto.gid)) {
          deduped.set(dto.gid, dto);
        }
      }
      return Array.from(deduped.values());
    } catch (error) {
      throw toCoreError(error, 'ARIA2_UNAVAILABLE', '无法连接 aria2 引擎');
    }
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
   * 设置 BT 任务选中的文件
   * @param gid 任务 ID
   * @param indexes 文件序号列表（1-based）
   */
  async setTaskFiles(gid: string, indexes: number[]): Promise<void> {
    const normalized = normalizeFileIndexes(indexes);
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
    if (out && uris.length > 1) {
      throw new HttpError(
        400,
        'OUT_REQUIRES_SINGLE_URI',
        '指定输出文件名时只能添加一个任务',
      );
    }

    const options = sanitizeOptions(input.options);
    const dir = await ensureDirectory(this.policy, input.dir);
    const engineOptions: Record<string, string> = { ...options, dir };
    if (out) {
      engineOptions.out = out;
    }

    const gids: string[] = [];
    for (let index = 0; index < uris.length; index += 1) {
      try {
        const gid = await this.rpc.addUri([uris[index]], engineOptions);
        if (!gid) {
          throw new Aria2RpcError('aria2 未返回 GID');
        }
        gids.push(gid);
      } catch (error) {
        const message = error instanceof Error ? error.message : '添加任务失败';
        throw new HttpError(
          502,
          'ARIA2_ADD_FAILED',
          `第 ${index + 1} 个任务添加失败：${message}`,
        );
      }
    }
    return gids;
  }

  /**
   * 取消任务
   * @param gid 任务 ID
   */
  async cancelTask(gid: string): Promise<void> {
    try {
      await this.rpc.forceRemove(gid);
      return;
    } catch (error) {
      if (!isTaskNotFound(error)) {
        throw toCoreError(error, 'ARIA2_CANCEL_FAILED', '取消任务失败');
      }
    }

    try {
      await this.rpc.removeDownloadResult(gid);
    } catch (error) {
      if (isTaskNotFound(error)) {
        throw new HttpError(404, 'TASK_NOT_FOUND', `任务不存在：${gid}`);
      }
      throw toCoreError(error, 'ARIA2_CANCEL_FAILED', '删除任务记录失败');
    }
  }

  /**
   * 暂停任务
   * @param gid 任务 ID
   */
  async pauseTask(gid: string): Promise<void> {
    try {
      await this.rpc.forcePause(gid);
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
    try {
      await this.rpc.unpause(gid);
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
    try {
      await this.rpc.remove(gid);
      return;
    } catch (error) {
      if (!isTaskNotFound(error)) {
        throw toCoreError(error, 'ARIA2_REMOVE_FAILED', '删除任务失败');
      }
    }

    try {
      await this.rpc.removeDownloadResult(gid);
    } catch (error) {
      if (isTaskNotFound(error)) {
        throw new HttpError(404, 'TASK_NOT_FOUND', `任务不存在：${gid}`);
      }
      throw toCoreError(error, 'ARIA2_REMOVE_FAILED', '删除任务记录失败');
    }
  }

  /**
   * 暂停全部任务
   */
  async pauseAll(): Promise<void> {
    try {
      await this.rpc.pauseAll();
    } catch (error) {
      throw toCoreError(error, 'ARIA2_PAUSE_ALL_FAILED', '暂停全部任务失败');
    }
  }

  /**
   * 恢复全部任务
   */
  async resumeAll(): Promise<void> {
    try {
      await this.rpc.unpauseAll();
    } catch (error) {
      throw toCoreError(error, 'ARIA2_RESUME_ALL_FAILED', '恢复全部任务失败');
    }
  }

  /**
   * 清理全部已停止记录
   */
  async clearStopped(): Promise<void> {
    try {
      await this.rpc.purgeDownloadResult();
    } catch (error) {
      throw toCoreError(error, 'ARIA2_CLEAR_FAILED', '清理已停止任务失败');
    }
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
   * 更新设置：先应用 aria2 全局选项，成功后再持久化
   * @param input 待更新字段
   * @returns 更新后的设置
   */
  async updateSettings(
    input: Partial<ServerSettings>,
  ): Promise<ServerSettings> {
    const current = await this.getSettings();
    const next = mergeSettings(current, input);

    try {
      await this.rpc.changeGlobalOption({
        'all-proxy': next.proxyUrl,
        'bt-tracker': next.trackers.join(','),
      });
    } catch (error) {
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
   * 查询已停止任务历史
   * @param query 分页参数
   * @returns 历史任务列表
   */
  async listHistory(query: TaskQuery): Promise<TaskDto[]> {
    try {
      const stopped = await this.rpc.tellStopped(query.offset, query.limit);
      return stopped.map(mapAria2Task);
    } catch (error) {
      throw toCoreError(error, 'ARIA2_UNAVAILABLE', '无法连接 aria2 引擎');
    }
  }
}
