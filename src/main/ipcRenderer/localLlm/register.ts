/**
 * 本地 LLM 管理窗口的 IPC 注册。
 *
 * 订阅与快照拉取走主进程服务；模块选择沿用原生对话框适配并直接返回 selection 或 null。
 */

import { BrowserWindow } from 'electron';
import { IpcMainKey } from '../../consts';
import { ipcMainHandle } from '../ipcMain';
import {
  pickLocalLlmDatasetInputFile,
  pickLocalLlmModuleFile,
  pickLocalLlmModuleFolder,
} from './index';

// 是否已经完成注册，避免多个窗口入口重复绑定
let registered = false;

/**
 * 按需加载本地 LLM 运行时：启动期不静态引入约 200KB 的服务模块，首次 IPC 调用再加载。
 * @returns 本地 LLM 运行时模块
 */
async function loadLocalLlmRuntime(): Promise<typeof import('../../utils/localLlm/LocalLlmServiceRuntime')> {
  return import('../../utils/localLlm/LocalLlmServiceRuntime');
}

// 注册本地 LLM IPC 通道
export function registerLocalLlmIpc(): void {
  if (registered) {
    return;
  }
  registered = true;
  ipcMainHandle(IpcMainKey.LocalLlmSubscribe, async (event) => {
    try {
      const { getOrCreateLocalLlmService } = await loadLocalLlmRuntime();
      getOrCreateLocalLlmService().subscribeSubscriber(event.sender);
    } catch {
      // 订阅失败不得影响渲染层其他能力
    }
  });
  ipcMainHandle(IpcMainKey.LocalLlmUnsubscribe, async (event) => {
    try {
      const { getOrCreateLocalLlmService } = await loadLocalLlmRuntime();
      getOrCreateLocalLlmService().unsubscribeSubscriber(event.sender.id);
    } catch {
      // 退订失败不得影响渲染层其他能力
    }
  });
  ipcMainHandle(IpcMainKey.LocalLlmSnapshotRequest, async () => {
    try {
      const { getOrCreateLocalLlmService } = await loadLocalLlmRuntime();
      return getOrCreateLocalLlmService().getSnapshot();
    } catch {
      return null;
    }
  });
  ipcMainHandle(IpcMainKey.LocalLlmPickModuleFolder, async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    return pickLocalLlmModuleFolder({ window: win });
  });
  ipcMainHandle(IpcMainKey.LocalLlmPickModuleFile, async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    return pickLocalLlmModuleFile({ window: win });
  });
  ipcMainHandle(IpcMainKey.LocalLlmPickDatasetInput, async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    return pickLocalLlmDatasetInputFile({ window: win });
  });
}
