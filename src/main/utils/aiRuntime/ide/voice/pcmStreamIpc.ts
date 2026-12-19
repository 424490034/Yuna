/**
 * 本地 TTS PCM 流 IPC 订阅注册
 *
 * 渲染窗口按需声明订阅（播放前 attach、停止后 detach），主进程按 webContents
 * 推送帧；替代每个窗口常驻一条 HTTP SSE 长连接，避免占满 Chromium 同口径连接池。
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { IpcMainKey } from '../../../../consts';
import {
  attachPcmStreamSender,
  detachPcmStreamSender,
} from './pcmStreamHub';

/** 是否已注册（幂等） */
let registered = false;

/** 注册 PCM 流订阅 IPC（attach / detach） */
export function registerPcmStreamIpc(): void {
  if (registered) {
    return;
  }
  registered = true;

  // info 订阅：登记本窗口为 PCM 帧接收方，返回当前是否立即生效
  ipcMain.handle(IpcMainKey.IdeVoicePcmAttach, (event: IpcMainInvokeEvent) => {
    const contents = event.sender;
    if (!contents || contents.isDestroyed()) {
      return false;
    }
    const contentsId = contents.id;
    const send = (frame: unknown): void => {
      // info 窗口可能在订阅后被销毁，发送前再校验一次
      if (!contents.isDestroyed()) {
        contents.send(IpcMainKey.IdeVoicePcmFrame, frame);
      }
    };
    attachPcmStreamSender(contentsId, send);
    // info 发送方销毁时自动解除订阅，避免僵尸订阅残留
    contents.once('destroyed', () => detachPcmStreamSender(contentsId));
    return true;
  });

  // info 退订：窗口停止播放后解除订阅，释放推送资源
  ipcMain.handle(IpcMainKey.IdeVoicePcmDetach, (event: IpcMainInvokeEvent) => {
    const contents = event.sender;
    if (!contents) {
      return false;
    }
    detachPcmStreamSender(contents.id);
    return true;
  });
}
