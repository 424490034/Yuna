import { resolve } from 'node:path';
import {
  getConfigBasePath,
  getSystemLogPath,
  getUserDataPath,
} from '../../../../aria2/utils';

/** 应用路径信息 */
export interface AppPaths {
  /** 用户数据目录 */
  userDataPath: string;
  /** 设置目录 */
  settingsFolder: string;
  /** 系统配置文件 */
  systemConfigFile: string;
  /** 用户配置文件 */
  userConfigFile: string;
  /** 日志目录 */
  logFolder: string;
  /** 日志文件，未知时为空字符串 */
  logFile: string;
}

/**
 * 解析应用实际路径
 * @param logFilePath 引擎上下文中的日志文件路径
 * @returns 路径信息
 */
export const resolveAppPaths = (logFilePath?: string): AppPaths => {
  const settingsFolder = getConfigBasePath();
  const logFile = typeof logFilePath === 'string' ? logFilePath.trim() : '';
  return {
    userDataPath: getUserDataPath(),
    settingsFolder,
    systemConfigFile: resolve(settingsFolder, 'yuan-system.json'),
    userConfigFile: resolve(settingsFolder, 'yuan-user.json'),
    logFolder: getSystemLogPath(),
    logFile,
  };
};
