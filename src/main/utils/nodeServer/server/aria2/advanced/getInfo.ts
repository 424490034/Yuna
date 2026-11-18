import { resolve } from 'node:path';
import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';
import {
  hasRpcSecret,
  maskRpcSecret,
} from '../../../../aria2/advanced/rpcSecret';
import { resolveSqliteDbPath } from '../../../../aria2/engine/persistence';
import { getUserDataPath } from '../../../../aria2/utils';
import { resolveAppPaths, type AppPaths } from '../app/appPaths';

/** 高级设置路径信息 */
export interface AdvancedPaths extends AppPaths {
  /** 引擎配置文件，未知时为空字符串 */
  engineConfigFile: string;
}

/** 高级设置响应 */
export interface AdvancedInfoResponse {
  /** RPC 密钥状态 */
  rpcSecret: {
    /** 是否已配置 */
    configured: boolean;
    /** 掩码文本 */
    masked: string;
  };
  /** 引擎持久化设置 */
  persistence: {
    /** 是否启用 sqlite3 持久化 */
    enabled: boolean;
    /** 历史记录上限 */
    historyLimit: number;
    /** 当前引擎是否支持 sqlite3 持久化 */
    supported: boolean;
    /** 实际数据库路径 */
    dbPath: string;
  };
  /** 文件路径 */
  paths: AdvancedPaths;
}

type GetAdvancedInfoProps = LogicFuncProps<
  Record<string, never>,
  AdvancedInfoResponse
>;

/**
 * 读取高级设置信息
 * 密钥只返回掩码，明文必须通过独立操作获取
 */
export default async function getAdvancedInfo(
  _props: GetAdvancedInfoProps,
): Promise<AdvancedInfoResponse> {
  const configManager = Aria2Application.configManager;
  if (!configManager) {
    throw new Error('Aria2配置管理器未初始化');
  }

  const secret = configManager.getSystemConfig('rpc-secret');
  const settings = Aria2Application.getEnginePersistenceSettings();
  const capabilities = Aria2Application.engine?.getCapabilities();
  const supported = Boolean(capabilities?.hasSqlitePersistence);
  const dbPath =
    Aria2Application.engine?.getSqliteDbPath() ??
    resolveSqliteDbPath(settings, resolve(getUserDataPath(), './aria2'));
  const logPath = Aria2Application.context?.get('log-path');
  const engineConfigPath = Aria2Application.context?.get('aria2-conf-path');
  const appPaths = resolveAppPaths(
    typeof logPath === 'string' ? logPath : undefined,
  );

  aria2Logger.info('[Aria2-Server] 读取高级设置信息');

  return {
    rpcSecret: {
      configured: hasRpcSecret(secret),
      masked: maskRpcSecret(secret),
    },
    persistence: {
      enabled: settings.sqlite3Persistence,
      historyLimit: settings.sqlite3HistoryLimit,
      supported,
      dbPath,
    },
    paths: {
      ...appPaths,
      engineConfigFile:
        typeof engineConfigPath === 'string' ? engineConfigPath : '',
    },
  };
}
