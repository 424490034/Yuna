import type { NasFileAccess, NasPlatformRuntime, NasServerConfig } from '../nas/types';
import { NasFiles } from '../nas/files';
import { createSynologyAccounts, type SynologyAccounts } from './accounts';
import { createDsmApi, type DsmApi } from './api';
import { createSynologyFileAccess } from './files';
import { createSynologyGateway } from './gateway';

/** Synology 运行时装配选项 */
export interface SynologyRuntimeOptions {
  /** DSM API 覆盖，用于测试注入 */
  api?: DsmApi;
  /** 账号权威覆盖 */
  accounts?: SynologyAccounts;
  /** 文件访问覆盖 */
  access?: NasFileAccess;
}

/**
 * 创建 Synology 平台运行时
 * @param config NAS 配置
 * @param options 选项
 * @returns 平台运行时
 */
export const createSynologyRuntime = (
  config: NasServerConfig,
  options: SynologyRuntimeOptions = {},
): NasPlatformRuntime => {
  const api =
    options.api ??
    createDsmApi({
      socketPath: config.gatewaySocket,
      timeoutMs: config.timeoutMs,
    });
  const accounts =
    options.accounts ??
    createSynologyAccounts({
      api,
    });
  const access =
    options.access ??
    createSynologyFileAccess({
      configFile: config.configFile,
      fallbackRoots: config.roots,
      accounts,
    });
  return {
    platform: 'synology',
    gateway: createSynologyGateway({
      accounts,
      timeoutMs: config.timeoutMs,
    }),
    files: new NasFiles(access),
  };
};
