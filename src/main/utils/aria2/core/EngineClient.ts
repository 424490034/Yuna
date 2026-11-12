import { Aria2 } from '../aria2/Aria2';
import {
  changeKeysToCamelCase,
  changeKeysToKebabCase,
  compactUndefined,
  formatOptionsForEngine,
  mergeTaskResult,
  separateConfig,
} from '../utils';
import {
  ENGINE_RPC_HOST,
  ENGINE_RPC_PORT,
  EMPTY_STRING,
} from '../shared/constants';
import { aria2Logger } from '../../logger';
import { clone, isEmpty } from 'lodash';
import { Aria2Application } from '../Aria2Application';
import { SystemConfig, UserConfig } from './ConfigManager';
import { ContextType } from './Context';

// 默认连接配置
const defaults = {
  host: ENGINE_RPC_HOST, // RPC服务器主机
  port: ENGINE_RPC_PORT, // RPC服务器端口
  secret: EMPTY_STRING, // RPC访问密钥
};

/** 包含GID的参数接口 */
interface ParamsWithGid {
  gid: string; // 任务全局唯一标识符
}

/** 修改选项参数接口 */
interface ChangeOptionParams {
  gid: string; // 任务GID
  options?: Record<string, unknown>; // 要修改的选项
}

/** 添加URI任务参数接口 */
interface AddUriParams {
  uris: string[]; // URI列表
  outs?: string[]; // 输出文件名列表
  options?: Record<string, unknown>; // 下载选项
}

/** 添加种子任务参数接口 */
interface AddTorrentParams {
  torrent: string | Buffer; // 种子文件内容或路径
  uris?: string[]; // 额外下载链接列表
  options?: Record<string, unknown>; // 下载选项
}

/** 添加Metalink任务参数接口 */
interface AddMetalinkParams {
  metalink: string | Buffer; // Metalink文件内容或路径
  options?: Record<string, unknown>; // 下载选项
}

/** 任务列表查询参数接口 */
interface TaskListParams {
  type?: 'active' | 'waiting' | 'stopped'; // 任务类型
  offset?: number; // 偏移量
  num?: number; // 返回数量
  keys?: string[]; // 返回的字段列表
}

/** 单个任务查询参数接口 */
interface TaskItemParams {
  gid: string; // 任务GID
  keys?: string[]; // 返回的字段列表
}

/** 批量操作参数接口 */
interface BatchParams {
  gids: string[]; // 任务GID列表
  options?: Record<string, unknown>; // 操作选项
}

/** Aria2 system.multicall返回的添加任务结果 */
type AddUriMulticallResult = Array<[string]>;

/** 分页参数接口 */
interface PaginationParams {
  offset?: number; // 偏移量
  num?: number; // 返回数量
  keys?: string[]; // 返回的字段列表
}

/** 保存偏好设置配置类型 */
export type SavePreferenceConfig = {
  system: SystemConfig; // 系统配置
  user: UserConfig; // 用户配置
};

/** Aria2应用完整配置类型 */
export type Aria2AppConfig = ContextType & SystemConfig & UserConfig;

/**
 * Aria2引擎客户端
 * 负责与Aria2 RPC服务器通信，提供下载任务管理和配置操作的接口
 * 封装了所有Aria2 RPC方法，提供类型安全的API调用
 */
export default class EngineClient {
  /** 客户端实例 */
  instance = null;
  /** Aria2 RPC客户端 */
  client: Aria2 | null = null;
  /** 连接选项 */
  options: { host: string; port: number; secret: string };
  /** 应用配置 */
  config: Aria2AppConfig | null = null;

  /**
   * 构造函数
   * @param options 连接选项，包含host、port、secret等配置
   */
  constructor(options = {}) {
    // 合并默认选项和用户提供的选项
    this.options = {
      ...defaults,
      ...options,
    };

    this.init();
  }

  /**
   * 初始化客户端
   * 建立与Aria2 RPC服务器的连接
   */
  init() {
    this.connect();
  }

  /**
   * 连接到Aria2 RPC服务器
   * 使用配置的host、port、secret创建客户端连接
   */
  async connect() {
    aria2Logger.info('[Yuna-Aria2] main engine client connect', {
      host: this.options.host,
      port: this.options.port,
      secret: this.options.secret ? '***' : '',
    });
    const { host, port, secret } = this.options;
    // 创建Aria2 RPC客户端实例
    this.client = new Aria2({
      host,
      port,
      secret,
    });
  }

  /**
   * 调用Aria2 RPC方法
   * @param method RPC方法名
   * @param args 方法参数
   * @returns RPC调用结果的Promise
   */
  async call(method: string, ...args: unknown[]) {
    if (!this.client) {
      throw new Error('Aria2 RPC客户端未初始化');
    }

    return this.client.call(method, ...args).catch((err: unknown) => {
      aria2Logger.warn(
        '[Yuna-Aria2] call client fail:',
        (err as { message?: string }).message,
      );
      throw err;
    });
  }

  // async changeGlobalOption(
  //   options: Record<string, string | boolean | unknown>,
  // ) {
  //   aria2Logger.info('[Yuna-Aria2] change engine global option:', options);
  //   const args = formatOptionsForEngine(options);

  //   return this.call('changeGlobalOption', args);
  // }

  /**
   * 关闭Aria2引擎
   * @param options 关闭选项，包含force强制关闭标志
   * @returns 关闭操作结果
   */
  async shutdown(options: Record<string, string | boolean | unknown> = {}) {
    const { force = false } = options;
    const { secret } = this.options;

    // 根据force参数选择关闭方法
    const method = force ? 'forceShutdown' : 'shutdown';
    const args = compactUndefined([secret]);
    return this.call(method, ...args);
  }

  /**
   * 从本地存储加载配置
   * @returns Aria2应用配置
   */
  loadConfigFromNativeStore() {
    const result =
      Aria2Application.loadConfigFromNativeStore() as Aria2AppConfig;
    return result;
  }

  /**
   * 加载配置并转换为驼峰命名
   * @returns 转换后的Aria2应用配置
   */
  loadConfig() {
    let result = this.loadConfigFromNativeStore();

    // 将配置键名转换为驼峰命名格式
    result = changeKeysToCamelCase(result) as Aria2AppConfig;
    return result;
  }

  /**
   * 获取偏好设置
   * @returns 包含配置的Promise
   */
  async fetchPreference(): Promise<Aria2AppConfig | null> {
    this.config = this.loadConfig();
    return this.config;
  }

  /**
   * 保存偏好设置
   * @param params 要保存的配置参数
   * @returns 保存操作结果
   */
  savePreference(params = {}) {
    // 将参数键名转换为kebab-case格式
    const kebabParams = changeKeysToKebabCase(params);
    return this.savePreferenceToNativeStore(kebabParams);
  }

  /**
   * 获取Aria2版本信息
   * @returns 版本信息
   */
  getVersion() {
    return this.client?.call('getVersion');
  }

  /**
   * 保存偏好设置到本地存储
   * @param params 要保存的配置参数
   */
  savePreferenceToNativeStore(params = {}) {
    // 分离用户配置、系统配置和其他配置
    const { user, system, others } = separateConfig(params);
    const config: SavePreferenceConfig = {} as SavePreferenceConfig;

    // 保存用户配置
    if (!isEmpty(user)) {
      aria2Logger.info('[Yuna-Aria2] save user config keys:', {
        keys: Object.keys(user),
      });
      config.user = user as UserConfig;
    }

    // 保存系统配置并更新活动任务选项
    if (!isEmpty(system)) {
      aria2Logger.info('[Yuna-Aria2] save system config keys:', {
        keys: Object.keys(system),
      });
      config.system = system as SystemConfig;
      this.updateActiveTaskOption(system);
    }

    // 记录非法配置键
    if (!isEmpty(others)) {
      aria2Logger.info('[Yuna-Aria2] save config found illegal key: ', others);
    }

    // 保存配置到应用程序
    Aria2Application.savePreference(config);
  }

  /**
   * 修改全局选项
   * @param options 要修改的全局选项
   * @returns 修改操作结果
   */
  changeGlobalOption(options: Record<string, string | boolean | unknown>) {
    // 格式化选项为引擎可接受的格式
    const args = formatOptionsForEngine(options);

    return this.client?.call('changeGlobalOption', args);
  }

  /**
   * 获取全局选项
   * @returns 全局选项的Promise
   */
  async getGlobalOption(): Promise<Record<string, unknown>> {
    if (!this.client) {
      throw new Error('Aria2 RPC客户端未初始化');
    }
    const data = await this.client.call<Record<string, unknown>>('getGlobalOption');
    return changeKeysToCamelCase(data) as Record<string, unknown>;
  }

  /**
   * 获取指定任务的选项
   * @param params 包含任务GID的参数
   * @returns 任务选项的Promise
   */
  async getOption(
    params: ParamsWithGid = {} as ParamsWithGid,
  ): Promise<unknown> {
    const { gid } = params;
    const args = compactUndefined([gid]);

    if (!this.client) {
      throw new Error('Aria2 RPC客户端未初始化');
    }
    const data = await this.client.call<Record<string, unknown>>('getOption', ...args);
    return changeKeysToCamelCase(data);
  }

  /**
   * 更新活动任务的选项
   * @param options 要更新的选项
   */
  updateActiveTaskOption(options: Record<string, unknown>) {
    // 获取活动任务列表并批量更新选项
    this.fetchTaskList?.({ type: 'active' })
      ?.then((data: unknown) => {
        if (!Array.isArray(data) || data.length === 0) {
          return;
        }

        const gids = data
          .map((task) => {
            const maybeTask = task as { gid?: unknown };
            return typeof maybeTask.gid === 'string' ? maybeTask.gid : '';
          })
          .filter((gid) => gid.length > 0);

        if (gids.length === 0) {
          return;
        }

        const result = this.batchChangeOption({ gids, options });
        if (result) {
          void (result as Promise<unknown>).catch((err: unknown) => {
            aria2Logger.warn(
              '[Yuna-Aria2] update active task option failed:',
              (err as { message?: string }).message,
            );
          });
        }
      })
      .catch((err: unknown) => {
        aria2Logger.warn(
          '[Yuna-Aria2] fetch active task list for option update failed:',
          (err as { message?: string }).message,
        );
      });
  }

  /**
   * 修改指定任务的选项
   * @param params 包含任务GID和要修改选项的参数
   * @returns 修改操作结果
   */
  changeOption(params: ChangeOptionParams = {} as ChangeOptionParams) {
    const { gid, options = {} } = params;

    // 格式化选项为引擎可接受的格式
    const engineOptions = formatOptionsForEngine(options);
    const args = compactUndefined([gid, engineOptions]);

    return this.client?.call('changeOption', ...args);
  }

  /**
   * 获取全局统计信息
   * @returns 全局统计信息
   */
  getGlobalStat() {
    return this.client?.call('getGlobalStat');
  }

  /**
   * 解析批量添加URI任务返回的GID列表
   * @param result Aria2 system.multicall原始返回结果
   * @returns 任务GID列表
   */
  normalizeAddUriResult(result: unknown): string[] {
    if (!Array.isArray(result)) {
      return [];
    }

    return (result as AddUriMulticallResult)
      .map((item) => item[0])
      .filter((gid): gid is string => typeof gid === 'string' && gid.length > 0);
  }

  /**
   * 添加URI下载任务
   * @param params 包含URI列表、输出文件名和选项的参数
   * @returns 添加成功的任务GID列表
   */
  async addUri(params: AddUriParams): Promise<string[]> {
    const { uris, outs, options } = params;
    if (!this.client) {
      throw new Error('Aria2 RPC客户端未初始化');
    }

    // 为每个URI创建下载任务
    const tasks = uris.map((uri: string, index: number) => {
      const engineOptions = formatOptionsForEngine(options);
      // 如果指定了输出文件名，则设置out选项
      if (outs && outs[index]) {
        engineOptions.out = outs[index];
      }
      const args = compactUndefined([[uri], engineOptions]);
      return ['aria2.addUri', ...args];
    });
    // 批量调用添加URI任务
    const result = await this.client.multicall(tasks);
    return this.normalizeAddUriResult(result);
  }

  /**
   * 添加种子下载任务
   * @param params 包含种子文件和选项的参数
   * @returns 添加任务操作结果
   */
  async addTorrent(params: AddTorrentParams): Promise<string> {
    const { torrent, uris = [], options } = params;
    if (!this.client) {
      throw new Error('Aria2 RPC客户端未初始化');
    }

    const engineOptions = formatOptionsForEngine(options);
    const args = compactUndefined([torrent, uris, engineOptions]);
    const gid = await this.client.call('addTorrent', ...args);
    if (typeof gid !== 'string' || gid.length === 0) {
      throw new Error('种子任务添加未返回有效GID');
    }
    return gid;
  }

  /**
   * 添加Metalink下载任务
   * @param params 包含Metalink文件和选项的参数
   * @returns 添加任务操作结果
   */
  async addMetalink(params: AddMetalinkParams): Promise<string[]> {
    const { metalink, options } = params;
    if (!this.client) {
      throw new Error('Aria2 RPC客户端未初始化');
    }

    const engineOptions = formatOptionsForEngine(options);
    const args = compactUndefined([metalink, engineOptions]);
    const gids = await this.client.call('addMetalink', ...args);
    if (!Array.isArray(gids)) {
      return [];
    }
    return gids.filter(
      (gid): gid is string => typeof gid === 'string' && gid.length > 0,
    );
  }

  /**
   * 获取正在下载的任务列表（包含活动和等待任务）
   * @param params 分页参数
   * @returns 下载任务列表的Promise
   */
  fetchDownloadingTaskList(params: PaginationParams = {}): Promise<unknown> {
    const { offset = 0, num = 20, keys } = params;
    // 准备活动任务和等待任务的查询参数
    const activeArgs = compactUndefined([keys]);
    const waitingArgs = compactUndefined([offset, num, keys]);
    if (!this.client) {
      return Promise.reject(new Error('Aria2 RPC客户端未初始化'));
    }

    return this.client
      .multicall([
        ['aria2.tellActive', ...activeArgs],
        ['aria2.tellWaiting', ...waitingArgs],
      ])
      .then((data: unknown) => {
        aria2Logger.log('[Yuna-Aria2] fetch downloading task list data:', data);
        return Array.isArray(data) ? mergeTaskResult(data) : [];
      })
      .catch((err: unknown) => {
        aria2Logger.log('[Yuna-Aria2] fetch downloading task list fail:', err);
        return Promise.reject(err);
      });
  }

  /**
   * 获取等待任务列表
   * @param params 分页参数
   * @returns 等待任务列表
   */
  fetchWaitingTaskList(params: PaginationParams = {}) {
    const { offset = 0, num = 20, keys } = params;
    const args = compactUndefined([offset, num, keys]);
    return this.client?.call('tellWaiting', ...args);
  }

  /**
   * 获取已停止任务列表
   * @param params 分页参数
   * @returns 已停止任务列表
   */
  fetchStoppedTaskList(params: PaginationParams = {}) {
    const { offset = 0, num = 20, keys } = params;
    const args = compactUndefined([offset, num, keys]);
    return this.client?.call('tellStopped', ...args);
  }

  /**
   * 获取活动任务列表
   * @param params 查询参数，只包含keys字段
   * @returns 活动任务列表
   */
  fetchActiveTaskList(params: Pick<PaginationParams, 'keys'> = {}) {
    const { keys } = params;
    const args = compactUndefined([keys]);
    return this.client?.call('tellActive', ...args);
  }

  /**
   * 根据类型获取任务列表
   * @param params 任务列表查询参数
   * @returns 对应类型的任务列表
   */
  fetchTaskList(params: TaskListParams = {}) {
    const { type } = params;
    // 根据任务类型调用相应的获取方法
    switch (type) {
      case 'active':
        return this.fetchDownloadingTaskList(params);
      case 'waiting':
        return this.fetchWaitingTaskList(params);
      case 'stopped':
        return this.fetchStoppedTaskList(params);
      default:
        return this.fetchDownloadingTaskList(params);
    }
  }

  /**
   * 获取单个任务详情
   * @param params 包含任务GID和返回字段的参数
   * @returns 任务详情
   */
  fetchTaskItem(params: TaskItemParams) {
    const { gid, keys } = params;
    const args = compactUndefined([gid, keys]);
    return this.client?.call('tellStatus', ...args);
  }

  /**
   * 获取任务详情及其对等节点信息
   * @param params 包含任务GID和返回字段的参数
   * @returns 包含对等节点信息的任务详情Promise
   */
  fetchTaskItemWithPeers(params: TaskItemParams = {} as TaskItemParams) {
    const { gid, keys } = params;
    // 准备任务状态和对等节点查询参数
    const statusArgs = compactUndefined([gid, keys]);
    const peersArgs = compactUndefined([gid]);
    if (!this.client) {
      return Promise.reject(new Error('Aria2 RPC客户端未初始化'));
    }

    return this.client
      .multicall([
        ['aria2.tellStatus', ...statusArgs],
        ['aria2.getPeers', ...peersArgs],
      ])
      .then((data: unknown) => {
        aria2Logger.log('[Yuna-Aria2] fetchTaskItemWithPeers:', data);
        const response = data as unknown[];
        const result = response[0] && (response[0] as unknown[])[0];
        const peers = response[1] && (response[1] as unknown[])[0];

        if (typeof result === 'object' && result !== null) {
          (result as { peers?: unknown }).peers = Array.isArray(peers)
            ? peers
            : [];
        }

        aria2Logger.log('[Yuna-Aria2] fetchTaskItemWithPeers.result:', result);
        aria2Logger.log('[Yuna-Aria2] fetchTaskItemWithPeers.peers:', peers);
        return result;
      })
      .catch((err: unknown) => {
        aria2Logger.log('[Yuna-Aria2] fetchTaskItemWithPeers fail:', err);
        return Promise.reject(err);
      });
  }

  /**
   * 获取任务的对等节点信息
   * @param params 包含任务GID的参数
   * @returns 对等节点信息
   */
  fetchTaskItemPeers(params: TaskItemParams = {} as TaskItemParams) {
    const { gid, keys } = params;
    const args = compactUndefined([gid, keys]);
    return this.client?.call('getPeers', ...args);
  }

  /**
   * 获取任务文件列表
   * @param params 包含任务GID的参数
   * @returns 任务文件列表
   */
  getTaskFiles(params: ParamsWithGid) {
    const { gid } = params;
    const args = compactUndefined([gid]);
    return this.client?.call('getFiles', ...args);
  }

  /**
   * 获取任务URI列表
   * @param params 包含任务GID的参数
   * @returns 任务URI列表
   */
  getTaskUris(params: ParamsWithGid) {
    const { gid } = params;
    const args = compactUndefined([gid]);
    return this.client?.call('getUris', ...args);
  }

  /**
   * 获取任务服务器信息
   * @param params 包含任务GID的参数
   * @returns 任务服务器信息
   */
  getTaskServers(params: ParamsWithGid) {
    const { gid } = params;
    const args = compactUndefined([gid]);
    return this.client?.call('getServers', ...args);
  }

  /**
   * 更改任务在队列中的位置
   * @param params 包含任务GID、位置和移动方式的参数
   * @returns 更改位置操作结果
   */
  changeTaskPosition(params: { gid: string; pos: number; how: string }) {
    const { gid, pos, how } = params;
    const args = compactUndefined([gid, pos, how]);
    return this.client?.call('changePosition', ...args);
  }

  /**
   * 更改任务的URI
   * @param params 包含任务GID、文件索引、删除URI和添加URI的参数
   * @returns 更改URI操作结果
   */
  changeTaskUri(params: {
    gid: string;
    fileIndex: number;
    delUris: string[];
    addUris: string[];
    position?: number;
  }) {
    const { gid, fileIndex, delUris, addUris, position } = params;
    const args = compactUndefined([gid, fileIndex, delUris, addUris, position]);
    return this.client?.call('changeUri', ...args);
  }

  /**
   * 暂停指定任务
   * @param params 包含任务GID的参数
   * @returns 暂停操作结果
   */
  pauseTask(params: ParamsWithGid = {} as ParamsWithGid) {
    const { gid } = params;
    const args = compactUndefined([gid]);
    return this.client?.call('pause', ...args);
  }

  /**
   * 暂停所有任务
   * @returns 暂停操作结果
   */
  pauseAllTask() {
    return this.client?.call('pauseAll');
  }

  /**
   * 强制暂停指定任务
   * @param params 包含任务GID的参数
   * @returns 强制暂停操作结果
   */
  forcePauseTask(params: ParamsWithGid) {
    const { gid } = params;
    const args = compactUndefined([gid]);
    return this.client?.call('forcePause', ...args);
  }

  /**
   * 强制暂停所有任务
   * @returns 强制暂停操作结果
   */
  forcePauseAllTask() {
    return this.client?.call('forcePauseAll');
  }

  /**
   * 恢复指定任务
   * @param params 包含任务GID的参数
   * @returns 恢复操作结果
   */
  resumeTask(params: ParamsWithGid) {
    const { gid } = params;
    const args = compactUndefined([gid]);
    return this.client?.call('unpause', ...args);
  }

  /**
   * 恢复所有任务
   * @returns 恢复操作结果
   */
  resumeAllTask() {
    return this.client?.call('unpauseAll');
  }

  /**
   * 移除指定任务
   * @param params 包含任务GID的参数
   * @returns 移除操作结果
   */
  removeTask(params: ParamsWithGid) {
    const { gid } = params;
    const args = compactUndefined([gid]);
    return this.client?.call('remove', ...args);
  }

  /**
   * 强制移除指定任务
   * @param params 包含任务GID的参数
   * @returns 强制移除操作结果
   */
  forceRemoveTask(params: ParamsWithGid) {
    const { gid } = params;
    const args = compactUndefined([gid]);
    return this.client?.call('forceRemove', ...args);
  }

  /**
   * 保存会话
   * @returns 保存会话操作结果
   */
  saveSession() {
    return this.client?.call('saveSession');
  }

  /**
   * 清除所有任务记录
   * @returns 清除操作结果
   */
  purgeTaskRecord() {
    return this.client?.call('purgeDownloadResult');
  }

  /**
   * 移除指定任务记录
   * @param params 包含任务GID的参数
   * @returns 移除记录操作结果
   */
  removeTaskRecord(params: ParamsWithGid) {
    const { gid } = params;
    const args = compactUndefined([gid]);
    return this.client?.call('removeDownloadResult', ...args);
  }

  /**
   * 批量调用RPC方法
   * @param method RPC方法名
   * @param params 批量操作参数
   * @returns 批量操作结果
   */
  multicall(method: string, params: BatchParams) {
    const { gids } = params;
    let { options = {} } = params;
    // 格式化选项为引擎格式
    options = formatOptionsForEngine(options);

    // 为每个GID构建方法调用参数
    const data = gids.map((gid: string) => {
      const _options = clone(options);
      const args = compactUndefined([gid, _options]);
      return [method, ...args];
    });
    return this.client?.multicall(data);
  }

  /**
   * 批量修改任务选项
   * @param params 批量操作参数
   * @returns 批量修改结果
   */
  batchChangeOption(params: BatchParams) {
    return this.multicall('aria2.changeOption', params);
  }

  /**
   * 批量移除任务
   * @param params 批量操作参数
   * @returns 批量移除结果
   */
  batchRemoveTask(params: BatchParams) {
    return this.multicall('aria2.remove', params);
  }

  /**
   * 批量恢复任务
   * @param params 批量操作参数
   * @returns 批量恢复结果
   */
  batchResumeTask(params: BatchParams) {
    return this.multicall('aria2.unpause', params);
  }

  /**
   * 批量暂停任务
   * @param params 批量操作参数
   * @returns 批量暂停结果
   */
  batchPauseTask(params: BatchParams) {
    return this.multicall('aria2.pause', params);
  }

  /**
   * 批量强制暂停任务
   * @param params 批量操作参数
   * @returns 批量强制暂停结果
   */
  batchForcePauseTask(params: BatchParams) {
    return this.multicall('aria2.forcePause', params);
  }

  /**
   * 获取会话信息
   * @returns 会话信息
   */
  getSessionInfo() {
    return this.client?.call('getSessionInfo');
  }

  /**
   * 强制关闭Aria2
   * @returns 强制关闭操作结果
   */
  forceShutdown() {
    return this.client?.call('forceShutdown');
  }

  /**
   * 清除任务结果
   * @returns 清除任务结果操作结果
   */
  purgeTaskResult() {
    return this.client?.call('purgeDownloadResult');
  }

  /**
   * 移除任务结果
   * @param gid 任务GID
   * @returns 移除任务结果操作结果
   */
  removeTaskResult(gid: string) {
    const args = compactUndefined([gid]);
    return this.client?.call('removeDownloadResult', ...args);
  }
}
