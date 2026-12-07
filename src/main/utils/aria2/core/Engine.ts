/* eslint-disable no-console */
import { spawn } from 'child_process';
import { existsSync, writeFile, unlink } from 'node:fs';
import is from 'electron-is';

import { resolve } from 'node:path';
import {
  getEnginePidPath,
  getAria2BinPath,
  getAria2ConfPath,
  getAria2CaCertPath,
  getSessionPath,
  getUserDataPath,
  transformConfig,
} from '../utils/index';
import {
  buildOwnershipRecord,
  cleanupStaleEngineProcessFile,
} from '../utils/engineProcess';
import { aria2Logger } from '../../logger';
import { SystemConfig, UserConfig } from './ConfigManager';
import { ChildProcess } from 'node:child_process';
import { engineArchMap } from '../configs/engine';
import {
  buildEnginePersistenceArgs,
  DEFAULT_ENGINE_PERSISTENCE_SETTINGS,
  normalizePersistenceSettings,
  probeEngineCapabilities,
  recoverSqliteSessionIdentity,
  recoverTextSessionIdentity,
  resolveSqliteDbPath,
  shouldUseSqlitePersistence,
  UNSUPPORTED_ENGINE_CAPABILITIES,
} from '../engine';
import type {
  EngineCapabilities,
  EnginePersistenceSettings,
  PreparedEngineStartup,
} from '../engine';

// 获取当前系统平台和架构信息
const { platform, arch } = process;

/**
 * 引擎选项类型定义
 */
type OptionsType = {
  systemConfig: SystemConfig; // 系统配置
  userConfig: UserConfig; // 用户配置
  persistenceSettings?: EnginePersistenceSettings; // 持久化设置
  startupGuard?: {
    prepare: (args: readonly string[]) => Promise<PreparedEngineStartup | null>;
  }; // 启动恢复守卫
};

/**
 * Aria2引擎管理器
 * 负责启动、停止和管理Aria2下载引擎进程
 * 处理引擎的生命周期管理和进程通信
 */
export default class Engine {
  /** Aria2引擎子进程实例 */
  instance: ChildProcess | null = null;
  /** 引擎配置选项 */
  options: OptionsType;
  /** 系统配置 */
  systemConfig: SystemConfig;
  /** 用户配置 */
  userConfig: UserConfig;
  /** 非主动停止时的退出回调 */
  onUnexpectedExit?: () => void;
  /** 是否正在主动停止 */
  private stopping = false;
  /** 引擎能力报告 */
  private capabilities: EngineCapabilities = {
    ...UNSUPPORTED_ENGINE_CAPABILITIES,
  };
  /** 持久化设置 */
  private persistenceSettings: EnginePersistenceSettings;
  /** 启动恢复守卫 */
  private startupGuard?: OptionsType['startupGuard'];
  /** 待执行的启动恢复动作 */
  private pendingReconcile?: (isStopping: () => boolean) => Promise<void>;
  /** 最近一次启动错误 */
  private lastStartError = '';
  /** 最近的标准错误输出 */
  private recentStderr = '';

  /**
   * 构造函数
   * @param options 引擎配置选项
   */
  constructor(options = {} as OptionsType) {
    this.options = options;

    this.systemConfig = options.systemConfig;
    this.userConfig = options.userConfig;
    this.persistenceSettings = normalizePersistenceSettings(
      options.persistenceSettings ?? DEFAULT_ENGINE_PERSISTENCE_SETTINGS,
    );
    this.startupGuard = options.startupGuard;
  }

  /**
   * 获取引擎能力
   * @returns 能力报告
   */
  getCapabilities(): EngineCapabilities {
    return this.capabilities;
  }

  /**
   * 获取当前持久化模式
   * @returns sqlite 或 text
   */
  getPersistenceMode(): 'sqlite' | 'text' {
    return shouldUseSqlitePersistence(
      this.capabilities,
      this.persistenceSettings,
    )
      ? 'sqlite'
      : 'text';
  }

  /**
   * 获取解析后的 sqlite 数据库路径
   * @returns 数据库绝对路径
   */
  getSqliteDbPath(): string {
    return resolveSqliteDbPath(
      this.persistenceSettings,
      resolve(getUserDataPath(), './aria2'),
    );
  }

  /**
   * 获取最近一次启动错误
   * @returns 错误文本
   */
  getLastStartError(): string {
    return this.lastStartError;
  }

  /**
   * 获取最近标准错误输出
   * @returns 尾部日志
   */
  getRecentStderr(): string {
    return this.recentStderr;
  }

  /**
   * 更新持久化设置
   * @param settings 新设置
   */
  setPersistenceSettings(settings: EnginePersistenceSettings) {
    this.persistenceSettings = normalizePersistenceSettings(settings);
  }

  /**
   * 设置启动恢复守卫
   * @param guard 守卫
   */
  setStartupGuard(guard: OptionsType['startupGuard']) {
    this.startupGuard = guard;
  }

  /**
   * 执行启动恢复动作
   * @returns 恢复结果
   */
  async reconcileStartup(): Promise<void> {
    const reconcile = this.pendingReconcile;
    this.pendingReconcile = undefined;
    if (!reconcile) {
      return;
    }
    await reconcile(() => this.stopping);
  }

  /**
   * 恢复会话身份
   * sqlite3 模式修复任务行 GID，文本模式修复会话条目 GID
   */
  private async recoverSessionIdentity(): Promise<void> {
    try {
      if (this.getPersistenceMode() === 'sqlite') {
        const result = await recoverSqliteSessionIdentity(this.getSqliteDbPath());
        if (result?.changed) {
          aria2Logger.warn(
            '[Yuna-Aria2] recovered sqlite session identities:',
            result,
          );
        }
        return;
      }
      const result = await recoverTextSessionIdentity(getSessionPath());
      if (result?.changed) {
        aria2Logger.warn(
          '[Yuna-Aria2] recovered text session identities:',
          result,
        );
      }
    } catch (error) {
      // 身份恢复失败不阻断启动，保留原始会话供后续排查
      aria2Logger.warn(
        '[Yuna-Aria2] recover session identity failed:',
        (error as { message?: string }).message,
      );
    }
  }

  /**
   * 清理上次遗留的引擎进程
   * 在端口检查前调用，避免旧进程继续占用配置端口
   */
  async cleanupStaleProcess(): Promise<void> {
    const pidPath = getEnginePidPath();
    if (!existsSync(pidPath)) {
      return;
    }
    await cleanupStaleEngineProcessFile({
      pidPath,
      expected: {
        binaryPath: this.getEngineBinPath(),
        args: this.getStartArgs(),
      },
    });
  }

  /**
   * 启动Aria2引擎
   * 创建子进程启动Aria2，设置进程监听和日志记录
   */
  async start(): Promise<void> {
    // 获取进程ID文件路径
    const pidPath = getEnginePidPath();
    aria2Logger.info('[Yuna-Aria2] Engie pid path:', pidPath);

    // 如果引擎已经在运行，直接返回
    if (this.instance) {
      return;
    }

    // 获取引擎二进制文件路径
    const binPath = this.getEngineBinPath();

    // 启动前清理上次遗留的引擎进程，避免直接覆盖 PID 文件
    await this.cleanupStaleProcess();

    this.stopping = false;
    this.lastStartError = '';
    this.recentStderr = '';

    // 启动前探测能力，探测失败按文本会话回退
    this.capabilities = await probeEngineCapabilities(binPath);

    // 在读取会话前修复 GID 身份，避免磁力任务丢失或重复
    await this.recoverSessionIdentity();

    // 根据能力与持久化设置构建启动参数
    const baseArgs = this.getStartArgs();
    let args = baseArgs;
    this.pendingReconcile = undefined;
    if (this.startupGuard) {
      try {
        const prepared = await this.startupGuard.prepare(baseArgs);
        if (prepared) {
          args = prepared.args;
          this.pendingReconcile = prepared.reconcile;
        }
      } catch (error) {
        // 恢复守卫失败不能阻断引擎启动
        aria2Logger.warn(
          '[Yuna-Aria2] prepare startup guard failed:',
          (error as { message?: string }).message,
        );
      }
    }

    // 创建Aria2子进程
    const instance = spawn(binPath, args, {
      windowsHide: true, // 避免 Windows 下弹出控制台窗口
      stdio: ['ignore', is.dev() ? 'pipe' : 'ignore', 'pipe'], // 仅保留诊断所需输出
    });
    this.instance = instance;

    // 持续采集标准错误，供 sqlite3 损坏诊断与恢复使用
    instance.stderr?.on('data', (data) => {
      const text = data.toString();
      this.recentStderr = `${this.recentStderr}${text}`.slice(-16384);
      if (is.dev()) {
        aria2Logger.log('[Yuna-Aria2] engine stderr===>', text);
      }
    });
    // 开发环境下监听标准输出
    if (is.dev()) {
      instance.stdout?.on('data', (data) => {
        aria2Logger.log('[Yuna-Aria2] engine stdout===>', data.toString());
      });
    }

    // 等待进程真正创建，失败时向调用方抛出
    await new Promise<void>((resolveSpawn, rejectSpawn) => {
      const onSpawn = () => {
        instance.removeListener('error', onError);
        resolveSpawn();
      };
      const onError = (error: Error) => {
        instance.removeListener('spawn', onSpawn);
        this.lastStartError = error.message;
        this.instance = null;
        rejectSpawn(error);
      };
      instance.once('spawn', onSpawn);
      instance.once('error', onError);
    });

    // 写入带归属信息的 PID 记录
    const pid = instance.pid;
    if (pid) {
      this.writePidFile(
        pidPath,
        JSON.stringify(
          buildOwnershipRecord({ pid, binaryPath: binPath, args }),
        ),
      );
    }

    // 监听进程关闭事件，清理PID文件
    instance.once('close', (code, signal) => {
      if (this.instance === instance) {
        this.instance = null;
      }
      try {
        unlink(pidPath, (err) => {
          if (err) {
            aria2Logger.warn(
              `[Yuna-Aria2] Unlink engine process pid file failed: ${err}`,
            );
          }
        });
      } catch (err) {
        aria2Logger.warn(
          `[Yuna-Aria2] Unlink engine process pid file failed: ${err}`,
        );
      }
      // 非主动停止时通知上层恢复
      if (!this.stopping) {
        aria2Logger.warn('[Yuna-Aria2] engine exited unexpectedly:', {
          code,
          signal,
        });
        this.onUnexpectedExit?.();
      }
    });
  }

  /**
   * 停止Aria2引擎
   * 终止引擎子进程并清理实例引用
   */
  stop() {
    aria2Logger.info('[Yuna-Aria2] engine.stop.instance');
    this.stopping = true;
    if (this.instance) {
      this.instance.kill(); // 终止子进程
      this.instance = null; // 清理实例引用
    }
  }

  /**
   * 写入进程归属记录
   * @param pidPath PID文件路径
   * @param content 归属记录内容
   */
  writePidFile(pidPath: string, content: string) {
    writeFile(pidPath, content, (err) => {
      if (err) {
        aria2Logger.error(
          `[Yuna-Aria2] Write engine process pid failed: ${err}`,
        );
      }
    });
  }

  /**
   * 获取引擎二进制文件路径
   * @returns Aria2可执行文件的完整路径
   * @throws 如果引擎文件不存在则抛出错误
   */
  getEngineBinPath() {
    // 根据平台和架构获取二进制文件路径
    const result = getAria2BinPath(
      platform as keyof typeof engineArchMap,
      arch as keyof (typeof engineArchMap)[keyof typeof engineArchMap],
    );

    // 检查文件是否存在
    const binIsExist = existsSync(result);
    if (!binIsExist) {
      aria2Logger.error('[Yuna-Aria2] engine bin is not exist:', result);
      throw new Error('引擎缺失，请重新安装 : (');
    }

    return result;
  }

  /**
   * 获取Aria2启动参数
   * 构建包含配置文件路径、会话文件和额外配置的启动参数数组
   * @returns 启动参数数组
   */
  getStartArgs() {
    // 获取配置文件路径
    const confPath = getAria2ConfPath(
      platform as keyof typeof engineArchMap,
      arch as keyof (typeof engineArchMap)[keyof typeof engineArchMap],
    );

    // 获取会话文件路径并检查是否存在
    const sessionPath = getSessionPath();
    const sessionIsExist = existsSync(sessionPath);

    // 做种任务需要保留控制文件，普通任务完成后交给 aria2 自动清理
    const keepSeeding = this.userConfig['keep-seeding'];
    const seedRatio = this.systemConfig['seed-ratio'];
    const preserveControlFile = keepSeeding || seedRatio === 0;

    // 基础启动参数：配置、会话与进程生命周期
    let result = [
      `--conf-path=${confPath}`,
      `--save-session=${sessionPath}`,
      `--stop-with-process=${process.pid}`,
      '--rpc-max-request-size=50M',
      `--force-save=${preserveControlFile ? 'true' : 'false'}`,
    ];

    // 按引擎能力构建持久化参数，不支持 sqlite3 时回退文本会话
    result = [
      ...result,
      ...buildEnginePersistenceArgs({
        capabilities: this.capabilities,
        settings: this.persistenceSettings,
        defaultDir: resolve(getUserDataPath(), './aria2'),
        sessionPath,
        sessionExists: sessionIsExist,
      }),
    ];

    // 复制系统配置作为额外配置
    const extraConfig: Partial<SystemConfig> = {
      ...this.systemConfig,
    };

    // 处理种子相关配置
    if (keepSeeding || seedRatio === 0) {
      extraConfig['seed-ratio'] = 0; // 设置无限制分享率
      if ('seed-time' in extraConfig) {
        delete extraConfig['seed-time']; // 移除分享时间限制
      }
    }

    // 转换配置对象为命令行参数格式
    const extra = transformConfig(extraConfig);
    result = [...result, ...extra];

    // 注入随包 CA 证书链，缺失时直接失败避免静默关闭 HTTPS 校验
    const caCertPath = getAria2CaCertPath(
      platform as keyof typeof engineArchMap,
      arch as keyof (typeof engineArchMap)[keyof typeof engineArchMap],
    );
    if (!existsSync(caCertPath)) {
      aria2Logger.error('[Yuna-Aria2] CA certificate is not exist:', caCertPath);
      throw new Error(`Aria2 CA 证书缺失：${caCertPath}`);
    }
    result = [...result, `--ca-certificate=${caCertPath}`];

    return result;
  }

  /**
   * 检查进程是否正在运行
   * @param pid 进程ID
   * @returns 进程是否正在运行
   */
  isRunning(pid: number) {
    try {
      return process.kill(pid, 0); // 发送信号0检查进程状态
    } catch (e) {
      return (e as { code: string }).code === 'EPERM'; // EPERM表示进程存在但无权限
    }
  }

  /**
   * 重启Aria2引擎
   * 先停止当前引擎，然后重新启动
   */
  async restart(): Promise<void> {
    this.stop();
    await this.start();
  }
}
