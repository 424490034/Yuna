import { aria2Logger } from '../../logger';
import { engineArchMap } from '../configs/engine';
import {
  getEnginePath,
  getAria2BinPath,
  getAria2ConfPath,
  getSessionPath,
} from '../utils';

// 获取当前系统平台和架构信息
const { platform, arch } = process;

/**
 * 上下文类型定义
 * 包含Aria2运行环境的所有路径和系统信息
 */
export type ContextType = {
  platform: string; // 系统平台(win32, darwin, linux)
  arch: string; // 系统架构(x64, arm64等)
  'log-path': string; // 日志文件路径
  'session-path': string; // 会话文件路径
  'engine-path': string; // Aria2引擎可执行文件路径
  'aria2-bin-path': string; // Aria2二进制文件路径
  'aria2-conf-path': string; // Aria2配置文件路径
};

/**
 * 上下文管理器
 * 负责管理Aria2运行环境的路径信息和系统上下文
 * 为其他模块提供统一的环境信息访问接口
 */
export default class Context {
  /** 上下文信息对象 */
  context: ContextType | undefined;

  constructor() {
    this.init();
  }

  /**
   * 获取日志文件路径
   * @returns 日志文件的完整路径
   */
  getLogPath() {
    const { path } = aria2Logger.transports.file.getFile();
    return path;
  }

  /**
   * 初始化上下文信息
   * 设置所有必要的路径和系统信息
   * 注意：Context的键名不能与userConfig和systemConfig重复
   */
  init() {
    this.context = {
      platform: platform, // 当前系统平台
      arch: arch, // 当前系统架构
      'log-path': this.getLogPath(), // 日志文件路径
      'session-path': getSessionPath(), // 会话文件路径
      'engine-path': getEnginePath( // Aria2引擎路径
        platform as keyof typeof engineArchMap,
        arch as keyof (typeof engineArchMap)[keyof typeof engineArchMap],
      ),
      'aria2-bin-path': getAria2BinPath( // Aria2二进制文件路径
        platform as keyof typeof engineArchMap,
        arch as keyof (typeof engineArchMap)[keyof typeof engineArchMap],
      ),
      'aria2-conf-path': getAria2ConfPath( // Aria2配置文件路径
        platform as keyof typeof engineArchMap,
        arch as keyof (typeof engineArchMap)[keyof typeof engineArchMap],
      ),
    };

    // 记录上下文初始化信息
    aria2Logger.info('[Yuna-Aria2] Context.init===>', this.context);
  }

  /**
   * 获取上下文信息
   * @param key 上下文键名，不传则返回所有上下文信息
   * @returns 指定的上下文值或完整的上下文对象
   */
  get(key?: keyof ContextType) {
    if (typeof key === 'undefined') {
      return this.context;
    }

    return this.context?.[key];
  }
}
