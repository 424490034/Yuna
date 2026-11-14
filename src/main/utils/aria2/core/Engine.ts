/* eslint-disable no-console */
import { spawn } from 'child_process';
import { existsSync, writeFile, unlink } from 'node:fs';
import is from 'electron-is';

import {
  getEnginePidPath,
  getAria2BinPath,
  getAria2ConfPath,
  getSessionPath,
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

// 获取当前系统平台和架构信息
const { platform, arch } = process;

/**
 * 引擎选项类型定义
 */
type OptionsType = {
  systemConfig: SystemConfig; // 系统配置
  userConfig: UserConfig; // 用户配置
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

  /**
   * 构造函数
   * @param options 引擎配置选项
   */
  constructor(options = {} as OptionsType) {
    this.options = options;

    this.systemConfig = options.systemConfig;
    this.userConfig = options.userConfig;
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

    // 获取引擎二进制文件路径和启动参数
    const binPath = this.getEngineBinPath();
    const args = this.getStartArgs();

    // 启动前清理上次遗留的引擎进程，避免直接覆盖 PID 文件
    await this.cleanupStaleProcess();

    this.stopping = false;

    // 创建Aria2子进程
    this.instance = spawn(binPath, args, {
      windowsHide: true, // 避免 Windows 下弹出控制台窗口
      stdio: is.dev() ? 'pipe' : 'ignore', // 开发环境下管道输出，生产环境忽略
    });

    // 写入带归属信息的 PID 记录
    const pid = this.instance.pid;
    if (pid) {
      this.writePidFile(
        pidPath,
        JSON.stringify(
          buildOwnershipRecord({ pid, binaryPath: binPath, args }),
        ),
      );
    }

    // 监听进程关闭事件，清理PID文件
    this.instance.once('close', (code, signal) => {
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

    // 开发环境下监听进程输出
    if (is.dev()) {
      this.instance.stdout?.on('data', (data) => {
        aria2Logger.log('[Yuna-Aria2] engine stdout===>', data.toString());
      });

      this.instance.stderr?.on('data', (data) => {
        aria2Logger.log('[Yuna-Aria2] engine stderr===>', data.toString());
      });
    }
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

    // 基础启动参数：配置、会话与进程生命周期
    let result = [
      `--conf-path=${confPath}`,
      `--save-session=${sessionPath}`,
      `--stop-with-process=${process.pid}`,
      '--rpc-max-request-size=50M',
      '--force-save=true',
    ];

    // 如果会话文件存在，添加输入文件参数以恢复之前的下载任务
    if (sessionIsExist) {
      result = [...result, `--input-file=${sessionPath}`];
    }

    // 复制系统配置作为额外配置
    const extraConfig: Partial<SystemConfig> = {
      ...this.systemConfig,
    };

    // 处理种子相关配置
    const keepSeeding = this.userConfig['keep-seeding'];
    const seedRatio = this.systemConfig['seed-ratio'];
    if (keepSeeding || seedRatio === 0) {
      extraConfig['seed-ratio'] = 0; // 设置无限制分享率
      if ('seed-time' in extraConfig) {
        delete extraConfig['seed-time']; // 移除分享时间限制
      }
    }

    // 转换配置对象为命令行参数格式
    const extra = transformConfig(extraConfig);
    result = [...result, ...extra];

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
