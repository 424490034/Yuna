/* eslint-disable @typescript-eslint/no-explicit-any */
import { ipcMain, IpcMainEvent, IpcMainInvokeEvent } from 'electron';
import { IpcMainKey } from '../consts';

/**
 * 添加 ipc 调用的处理事件
 * @param eventName - ipc 事件名
 * @param listener - 回调事件
 */
export const ipcMainHandle = <T>(
  eventName: IpcMainKey,
  listener: (event: IpcMainInvokeEvent, ...args: any[]) => Promise<T> | void | T
): void => {
  ipcMain.handle(eventName, async (event, ...args: any[]) => {
    return listener(event, ...args);
  });
};

/**
 * 添加 ipc 调用的处理事件
 * @param eventName - ipc 事件名
 * @param listener - 回调事件
 */
export const ipcMainOn = <T>(
  eventName: IpcMainKey | string,
  listener: (event: IpcMainEvent, ...args: any[]) => Promise<T> | void | T
): void => {
  ipcMain.on(eventName, async (event, ...args: any[]) => {
    return listener(event, ...args);
  });
};
