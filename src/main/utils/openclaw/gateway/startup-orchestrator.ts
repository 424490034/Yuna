import { logger } from '../utils/logger';
import { LifecycleSupersededError } from './lifecycle-controller';
import {
  connectGatewayWithStartupRetry,
  getGatewayStartupRecoveryAction,
} from './startup-recovery';

export interface ExistingGatewayInfo {
  port: number;
  externalToken?: string;
}

type StartupHooks = {
  port: number;
  ownedPid?: never; // removed: pid 现由 findExistingGateway 动态读取，避免快照过期问题
  shouldWaitForPortFree: boolean;
  maxStartAttempts?: number;
  /** 当管理器仍持有活的 Gateway 进程时返回 true（例如 code-1012 进程内重启后） */
  hasOwnedProcess: () => boolean;
  resetStartupStderrLines: () => void;
  getStartupStderrLines: () => string[];
  assertLifecycle: (phase: string) => void;
  findExistingGateway: (port: number) => Promise<ExistingGatewayInfo | null>;
  connect: (port: number, externalToken?: string) => Promise<void>;
  onConnectedToExistingGateway: () => void;
  waitForPortFree: (port: number) => Promise<void>;
  startProcess: () => Promise<void>;
  waitForReady: (port: number) => Promise<void>;
  /** info 1012 恢复失败时终止僵死的自有进程（owned process 存活但不再服务 WS） */
  terminateStaleOwnedProcess: () => Promise<void>;
  onConnectedToManagedGateway: () => void;
  runDoctorRepair: () => Promise<boolean>;
  onDoctorRepairSuccess: () => void;
  delay: (ms: number) => Promise<void>;
};

/**
 * 带重试的连接包装器
 * 将 connectGatewayWithStartupRetry 适配到 hooks 接口
 */
async function connectWithStartupRetry(
  hooks: StartupHooks,
  port: number,
  externalToken?: string,
): Promise<void> {
  await connectGatewayWithStartupRetry({
    connect: hooks.connect,
    port,
    externalToken,
    delay: hooks.delay,
    beforeAttempt: () => hooks.assertLifecycle('start/connect-retry'),
    logWarn: (message) => logger.warn(message),
    logInfo: (message) => logger.info(message),
  });
}

export async function runGatewayStartupSequence(hooks: StartupHooks): Promise<void> {
  let configRepairAttempted = false;
  let startAttempts = 0;
  const maxStartAttempts = hooks.maxStartAttempts ?? 3;

  // eslint-disable-next-line no-constant-condition
  while (true) {
    startAttempts++;
    hooks.assertLifecycle('start');
    hooks.resetStartupStderrLines();

    try {
      logger.debug('Checking for existing Gateway...');
      const existing = await hooks.findExistingGateway(hooks.port);
      hooks.assertLifecycle('start/find-existing');
      if (existing) {
        logger.debug(`Found existing Gateway on port ${existing.port}`);
        await connectWithStartupRetry(hooks, existing.port, existing.externalToken);
        hooks.assertLifecycle('start/connect-existing');
        hooks.onConnectedToExistingGateway();
        return;
      }

      /**
       * 当 Gateway 执行进程内重启（WS close 1012）时，UtilityProcess 仍存活但
       * WS 服务端可能正重建中，导致 findExistingGateway 的快速探测返回 null。
       * 此时不应等待端口释放（进程仍持有端口），也不应再启动重复进程，
       * 而是等待现有进程重新就绪后重连。
       */
      if (hooks.hasOwnedProcess()) {
        logger.info('Owned Gateway process still alive (likely in-process restart); waiting for it to become ready');
        try {
          await hooks.waitForReady(hooks.port);
        } catch (error) {
          // info 1012 进程内重启后进程未恢复：终止僵死进程，避免持有生命周期锁挂到冷启动预算上限
          logger.warn('Owned Gateway process did not recover after an in-process restart; terminating the stale process');
          await hooks.terminateStaleOwnedProcess();
          throw new Error('Gateway process exited before becoming ready after an in-process restart', { cause: error });
        }
        hooks.assertLifecycle('start/wait-ready-owned');
        await connectWithStartupRetry(hooks, hooks.port);
        hooks.assertLifecycle('start/connect-owned');
        hooks.onConnectedToExistingGateway();
        return;
      }

      logger.debug('No existing Gateway found, starting new process...');

      if (hooks.shouldWaitForPortFree) {
        await hooks.waitForPortFree(hooks.port);
        hooks.assertLifecycle('start/wait-port');
      }

      await hooks.startProcess();
      hooks.assertLifecycle('start/start-process');

      await hooks.waitForReady(hooks.port);
      hooks.assertLifecycle('start/wait-ready');

      await connectWithStartupRetry(hooks, hooks.port);
      hooks.assertLifecycle('start/connect');

      hooks.onConnectedToManagedGateway();
      return;
    } catch (error) {
      if (error instanceof LifecycleSupersededError) {
        throw error;
      }

      const recoveryAction = getGatewayStartupRecoveryAction({
        startupError: error,
        startupStderrLines: hooks.getStartupStderrLines(),
        configRepairAttempted,
        attempt: startAttempts,
        maxAttempts: maxStartAttempts,
      });

      if (recoveryAction === 'repair') {
        configRepairAttempted = true;
        logger.warn(
          'Detected invalid OpenClaw config during Gateway startup; running doctor repair before retry',
        );
        const repaired = await hooks.runDoctorRepair();
        if (repaired) {
          logger.info('OpenClaw doctor repair completed; retrying Gateway startup');
          hooks.onDoctorRepairSuccess();
          continue;
        }
        logger.error('OpenClaw doctor repair failed; not retrying Gateway startup');
      }

      if (recoveryAction === 'retry') {
        logger.warn(`Transient start error: ${String(error)}. Retrying... (${startAttempts}/${maxStartAttempts})`);
        await hooks.delay(1000);
        continue;
      }

      throw error;
    }
  }
}
