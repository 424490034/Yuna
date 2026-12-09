import { IpcRendererEvent } from 'electron';
import { IpcMainKey } from '../../consts/ipcRenderer';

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
  // info 不再阻塞等待后端就绪：就绪门控会拖慢请求，改为即时 invoke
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
