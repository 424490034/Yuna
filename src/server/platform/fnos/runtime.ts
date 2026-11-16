import type { NasFileAccess, NasPlatformRuntime, NasServerConfig } from '../nas/types';
import { NasFiles } from '../nas/files';
import { createFnosApi, type FnosApi } from './api';
import { createFnosFileAccess } from './files';
import { createFnosGateway } from './gateway';

/** fnOS 运行时装配选项 */
export interface FnosRuntimeOptions {
  /** 平台 API 覆盖，用于测试注入 */
  api?: FnosApi;
  /** 文件访问覆盖 */
  access?: NasFileAccess;
  /** 环境变量覆盖 */
  env?: NodeJS.ProcessEnv;
}

/**
 * 创建 fnOS 平台运行时
 * @param config NAS 配置
 * @param options 选项
 * @returns 平台运行时
 */
export const createFnosRuntime = (
  config: NasServerConfig,
  options: FnosRuntimeOptions = {},
): NasPlatformRuntime => {
  const env = options.env ?? process.env;
  const api =
    options.api ??
    createFnosApi({
      socketPath: config.gatewaySocket,
      token: () => env.TRIM_API_TOKEN ?? '',
      timeoutMs: config.timeoutMs,
    });
  const access =
    options.access ??
    createFnosFileAccess({
      api,
      env,
    });
  return {
    platform: 'fnos',
    gateway: createFnosGateway(),
    files: new NasFiles(access),
  };
};
