import type { NasPlatformRuntime, NasServerConfig } from './nas/types';
import { createFnosRuntime } from './fnos/runtime';
import { createSynologyRuntime } from './synology/runtime';

/** NAS 运行时装配覆盖 */
export interface CreateNasRuntimeOptions {
  /** Synology 装配覆盖 */
  synology?: Parameters<typeof createSynologyRuntime>[1];
  /** fnOS 装配覆盖 */
  fnos?: Parameters<typeof createFnosRuntime>[1];
}

/**
 * 按配置创建 NAS 平台运行时
 * @param config NAS 配置
 * @param options 覆盖选项
 * @returns 平台运行时
 */
export const createNasRuntime = (
  config: NasServerConfig,
  options: CreateNasRuntimeOptions = {},
): NasPlatformRuntime => {
  if (config.mode === 'synology') {
    return createSynologyRuntime(config, options.synology ?? {});
  }
  if (config.mode === 'fnos') {
    return createFnosRuntime(config, options.fnos ?? {});
  }
  throw new Error('operator 模式不需要 NAS 运行时');
};

export { createFnosRuntime } from './fnos/runtime';
export { createSynologyRuntime } from './synology/runtime';
export { NasFiles } from './nas/files';
export { NasTaskAccess } from './nas/task-access';
export { createNasAuthMiddleware, readNasIdentity } from './nas/middleware';
export { createNasDirectoryGuard } from './nas/directory-guard';
export { createNasRouter } from './nas/routes';
export { loadNasServerConfig } from './nas/config';
export { isTrustedNasListener, prepareNasSocket, secureNasSocket } from './nas/listener';
export { toNasPrincipal, normalizeNasIdentity, sameNasAccount } from './nas/identity';
export type {
  NasAuthMode,
  NasDirectoryEntry,
  NasFileAccess,
  NasFilePermission,
  NasFilesLike,
  NasGateway,
  NasIdentity,
  NasPlatform,
  NasPlatformRuntime,
  NasRequestContext,
  NasServerConfig,
  NasTaskOutputReport,
  NasTaskPaths,
} from './nas/types';
