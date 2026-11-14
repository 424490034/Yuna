import { IpcMainKey } from '../../../consts';
import { broadcastToAllWindows } from '../../nodeServer/utils/ipcBroadcast';
import { aria2Logger } from '../../logger';
import { Aria2Application } from '../Aria2Application';
import { Aria2Monitor } from '../monitor/Aria2Monitor';
import type { Aria2MonitorTask } from '../types/monitor';
import { CompletionShutdownController } from './controller';
import {
  createSystemShutdown,
  detectShutdownSupport,
  PlatformShutdownError,
} from './platform';
import { createFileCompletionShutdownStore } from './store';
import { setCompletionShutdownTaskListener } from './taskSnapshot';
import { hasActiveOrFailedTask } from './taskState';
import type {
  CompletionShutdownState,
  CompletionShutdownStore,
  ShutdownPreparation,
} from './types';

/** 状态机单例 */
let controller: CompletionShutdownController | null = null;

/** 开关意图存储 */
let store: CompletionShutdownStore | null = null;

/** 最近任务快照 */
let latestTasks: Aria2MonitorTask[] = [];

/** 监控基线是否就绪 */
let latestReady = false;

/**
 * 广播完成后关机状态
 * @param state 状态快照
 */
const broadcastState = (state: CompletionShutdownState): void => {
  broadcastToAllWindows(null, IpcMainKey.Aria2MonitorEvent, {
    type: 'completion-shutdown-updated',
    data: state,
  });
};

/**
 * 创建关机准备租约
 * @returns 准备租约
 */
const createPreparation = (): ShutdownPreparation => ({
  drain: async () => {
    Aria2Monitor.flushTransferStats();
  },
  hasIncomingWork: () => hasActiveOrFailedTask(latestTasks),
  release: () => undefined,
});

/**
 * 保存会话并停止下载引擎
 */
const saveSessionAndStopEngine = async (): Promise<void> => {
  try {
    await Aria2Application.engineClient?.saveSession();
  } catch (error) {
    aria2Logger.warn(
      '[Yuna-Aria2] save session before shutdown failed:',
      (error as Error).message,
    );
    throw error;
  }
  await Aria2Application.stopAllSettled();
};

/**
 * 初始化完成后关机运行时
 * 恢复持久化开关意图，并接入监控任务快照
 * @returns 状态机实例
 */
export const initCompletionShutdownRuntime =
  (): CompletionShutdownController => {
    if (controller) {
      return controller;
    }

    const support = detectShutdownSupport();
    const systemShutdown = createSystemShutdown();
    store = createFileCompletionShutdownStore();
    latestTasks = Aria2Monitor.getTasks();
    latestReady = Aria2Monitor.isBootstrapped();

    controller = new CompletionShutdownController({
      supported: support.supported,
      getTasks: () => latestTasks,
      isReady: () => latestReady,
      probe: async () => {
        const current = detectShutdownSupport();
        if (!current.supported) {
          throw new PlatformShutdownError(
            current.reason || '当前平台不支持系统关机',
            'unavailable',
          );
        }
      },
      prepare: createPreparation,
      save: saveSessionAndStopEngine,
      requestShutdown: systemShutdown,
      onState: (state) => {
        if (state.phase === 'off' || state.phase === 'failed') {
          store?.saveEnabled(false);
        }
        broadcastState(state);
      },
      onError: (error) => {
        aria2Logger.warn(
          '[Yuna-Aria2] completion shutdown failed:',
          (error as Error).message,
        );
      },
    });

    setCompletionShutdownTaskListener((tasks, ready) => {
      latestTasks = tasks;
      latestReady = ready;
      controller?.evaluate();
    });

    controller.evaluate();

    if (store.loadEnabled()) {
      void controller.setEnabled(true);
    }

    return controller;
  };

/**
 * 读取完成后关机状态
 * @returns 状态快照
 */
export const getCompletionShutdownState = (): CompletionShutdownState =>
  initCompletionShutdownRuntime().getState();

/**
 * 启用或关闭完成后关机
 * @param enabled 是否启用
 * @returns 状态快照
 */
export const setCompletionShutdownEnabled = async (
  enabled: boolean,
): Promise<CompletionShutdownState> => {
  const instance = initCompletionShutdownRuntime();
  const state = await instance.setEnabled(enabled);
  store?.saveEnabled(enabled && state.phase !== 'failed');
  return state;
};

/**
 * 取消完成后关机
 * @returns 状态快照
 */
export const cancelCompletionShutdown = (): CompletionShutdownState => {
  const instance = initCompletionShutdownRuntime();
  instance.cancel();
  store?.saveEnabled(false);
  return instance.getState();
};

/**
 * 测试辅助：释放运行时
 */
export const disposeCompletionShutdownRuntime = (): void => {
  controller?.dispose();
  controller = null;
  store = null;
  latestTasks = [];
  latestReady = false;
  setCompletionShutdownTaskListener(null);
};
