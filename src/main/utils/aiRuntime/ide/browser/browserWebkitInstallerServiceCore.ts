// info WebKit 安装服务门面：串接真实探测、离线安装、更新与上一版本回滚
// info 同一时刻只允许一个安装/更新/回滚操作，重复调用显式拒绝；不下载、不联网

import { installWebkitFromSource } from './browserWebkitInstallCore';
import {
  readWebkitLifecycle,
  resolveWebkitInstallTarget,
} from './browserWebkitInstallSourceCore';
import {
  busyFailure,
  minimalMetadata,
  operationFailureReason,
  toInstallResult,
  toRollbackResult,
  toStatus,
  toUpdateResult,
} from './browserWebkitInstallerServiceResults';
import type {
  WebkitInstallerInstallRequest,
  WebkitInstallerOperation,
  WebkitInstallerProgress,
  WebkitInstallerProgressListener,
  WebkitInstallerResult,
  WebkitInstallerRollbackRequest,
  WebkitInstallerService,
  WebkitInstallerServiceOptions,
  WebkitInstallerStatus,
  WebkitInstallerUpdateRequest,
} from './browserWebkitInstallerServiceTypes';
import { updateWebkitFromSource } from './browserWebkitUpdateCore';

export type {
  WebkitInstallerCompleted,
  WebkitInstallerFailure,
  WebkitInstallerFailureReason,
  WebkitInstallerInstallRequest,
  WebkitInstallerNeedsInstall,
  WebkitInstallerOperation,
  WebkitInstallerPhase,
  WebkitInstallerProgress,
  WebkitInstallerProgressListener,
  WebkitInstallerReason,
  WebkitInstallerResult,
  WebkitInstallerRollbackRequest,
  WebkitInstallerService,
  WebkitInstallerServiceOptions,
  WebkitInstallerStatus,
  WebkitInstallerUpdateRequest,
} from './browserWebkitInstallerServiceTypes';

/** 创建 WebKit 安装服务 */
export function createWebkitInstallerService(
  options: WebkitInstallerServiceOptions = {},
): WebkitInstallerService {
  /** 安装目标 */
  const target = resolveWebkitInstallTarget({
    ...(options.installDir ? { installDir: options.installDir } : {}),
    ...(options.homeDir ? { homeDir: options.homeDir } : {}),
    ...(options.platform ? { platform: options.platform } : {}),
  });
  /** 进行中的操作 */
  let activeOperation: WebkitInstallerOperation | null = null;
  /** 最近进度快照 */
  let snapshot: WebkitInstallerProgress = { operation: null, phase: 'idle' };
  /** 进度监听器集合 */
  const listeners = new Set<WebkitInstallerProgressListener>();

  /** 发布进度并通知监听器 */
  const emit = (next: WebkitInstallerProgress): void => {
    snapshot = next;
    for (const listener of listeners) {
      try {
        listener(next);
      } catch {
        continue;
      }
    }
  };

  /** 执行单个操作并保证互斥 */
  const execute = async (
    operation: WebkitInstallerOperation,
    task: () => Promise<WebkitInstallerResult>,
  ): Promise<WebkitInstallerResult> => {
    if (activeOperation) {
      return busyFailure(target, activeOperation);
    }
    activeOperation = operation;
    emit({ operation, phase: 'validating' });
    try {
      /** 操作结果 */
      const result = await task();
      emit({
        operation,
        phase: result.status === 'failed' ? 'failed' : 'completed',
        ...(result.detail ? { detail: result.detail } : {}),
      });
      return result;
    } catch (error) {
      /** 未预期错误细节 */
      const detail = error instanceof Error ? error.message : String(error);
      emit({ operation, phase: 'failed', detail });
      return {
        status: 'failed',
        reason: operationFailureReason(operation),
        installDir: target.installDir,
        metadata: minimalMetadata(target),
        detail,
      };
    } finally {
      activeOperation = null;
    }
  };

  return {
    async status(): Promise<WebkitInstallerStatus> {
      /** 生命周期结果 */
      const lifecycle = await readWebkitLifecycle(target, options.versionTimeoutMs);
      return toStatus({
        lifecycle,
        busy: activeOperation !== null,
        operation: activeOperation,
        progress: snapshot,
      });
    },

    progress(): WebkitInstallerProgress {
      return { ...snapshot };
    },

    async install(request: WebkitInstallerInstallRequest): Promise<WebkitInstallerResult> {
      return execute('install', async () => {
        /** 安装结果 */
        const result = await installWebkitFromSource({
          sourceDir: request.sourceDir,
          installDir: target.installDir,
          platform: target.platform,
          ...(request.expectedVersion ? { expectedVersion: request.expectedVersion } : {}),
          ...(request.force !== undefined ? { force: request.force } : {}),
          ...(options.versionTimeoutMs ? { versionTimeoutMs: options.versionTimeoutMs } : {}),
        });
        return toInstallResult(result);
      });
    },

    async update(request: WebkitInstallerUpdateRequest): Promise<WebkitInstallerResult> {
      return execute('update', async () => {
        /** 更新结果 */
        const result = await updateWebkitFromSource({
          sourceDir: request.sourceDir,
          installDir: target.installDir,
          platform: target.platform,
          ...(request.expectedVersion ? { expectedVersion: request.expectedVersion } : {}),
          ...(request.allowDowngrade !== undefined
            ? { allowDowngrade: request.allowDowngrade }
            : {}),
          ...(options.versionTimeoutMs ? { versionTimeoutMs: options.versionTimeoutMs } : {}),
        });
        return toUpdateResult(result);
      });
    },

    async rollback(request: WebkitInstallerRollbackRequest): Promise<WebkitInstallerResult> {
      return execute('rollback', async () => {
        /** 当前生命周期 */
        const lifecycle = await readWebkitLifecycle(target, options.versionTimeoutMs);
        /** 回滚指针 */
        const pointer = lifecycle.metadata.rollback;
        if (!pointer) {
          return {
            status: 'failed',
            reason: 'rollback-unavailable',
            installDir: target.installDir,
            metadata: lifecycle.metadata,
            ...(lifecycle.version ? { version: lifecycle.version } : {}),
            detail: '未记录可回滚的上一版本',
          };
        }
        /** 回滚安装结果 */
        const result = await installWebkitFromSource({
          sourceDir: request.sourceDir,
          installDir: target.installDir,
          platform: target.platform,
          expectedVersion: pointer.version,
          force: true,
          ...(options.versionTimeoutMs ? { versionTimeoutMs: options.versionTimeoutMs } : {}),
        });
        return toRollbackResult(result);
      });
    },

    onProgress(listener: WebkitInstallerProgressListener): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
