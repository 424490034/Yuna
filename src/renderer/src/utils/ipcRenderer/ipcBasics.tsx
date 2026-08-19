import { IpcRendererEvent } from 'electron';
import { IpcMainKey } from '../../consts/ipcRenderer';
import { waitBackendReady } from '../backendReady';

/**
 * 添加 ipc 调用监听事件
 * @param eventName - ipc 事件名
 * @param callback - 回调函数
 */
export function ipcRendererListener<T>(
  eventName: IpcMainKey,
  callback: (event: IpcRendererEvent, ...args: T[]) => void,
): void {
  window.electron?.ipcRenderer.on(eventName, (event, ...args) => {
    callback(event as IpcRendererEvent, ...(args as T[]));
  });
}

/**
 * 调用 ipc 的处理事件
 * @param eventName - ipc 事件名
 * @param args - 参数
 * @returns `Promise<any>`
 */
export async function ipcRendererInvoke<T, D>(
  eventName: IpcMainKey,
  ...rest: D[]
): Promise<T> {
  // info 冷启动门控：等待后端就绪后再 invoke，避免 handler 未注册时返回空值
  await waitBackendReady();
  return window.electron!.ipcRenderer.invokeMessage(eventName, rest);
}

/**
 * 调用 ipc 的处理事件
 * @param eventName - ipc 事件名
 * @param args - 参数
 */
export function ipcRendererSend<D>(eventName: IpcMainKey, ...rest: D[]): void {
  return window.electron!.ipcRenderer.sendMessage(eventName, rest);
}
