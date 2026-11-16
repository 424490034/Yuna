import path from 'node:path';
import type { HeadlessServerConfig } from '../config';
import { resolveHistoryDbPath } from '../history/historyStore';
import type { BackupPaths } from './types';

/**
 * 从服务配置解析备份路径
 * @param config 服务配置
 * @param env 环境变量
 * @returns 备份路径映射
 */
export const resolveBackupPaths = (
  config: HeadlessServerConfig,
  env: NodeJS.ProcessEnv = process.env,
): BackupPaths => ({
  dataDir: path.resolve(config.dataDir),
  settingsFile: path.resolve(config.settingsFile),
  historyFile: path.resolve(config.historyFile),
  historyDbFile: resolveHistoryDbPath(config.historyFile, env),
  mediaTasksFile: path.join(config.dataDir, 'media-tasks.json'),
  pluginsDir: path.join(config.dataDir, 'plugins'),
  natDiagnosticsFile: path.resolve(config.natDiagnosticsFile),
  geoipDbFile: path.resolve(config.geoipDbFile),
  nasConfigFile: path.resolve(config.nas.configFile),
  operatorTokenFile: path.resolve(config.operatorTokenFile),
  deviceTokensFile: path.resolve(config.deviceTokensFile),
  sessionFile: path.resolve(config.auth.sessionFile),
  userFile: path.resolve(config.auth.userFile),
  ownershipFile: path.resolve(config.auth.ownershipFile),
  auditFile: path.resolve(config.auth.auditFile),
  bridgeDataDir: path.resolve(config.bridgeDataDir),
});
