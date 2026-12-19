/**
 * 本地 TTS 连续 PCM 流订阅
 *
 * 口径：
 * - 窗口挂载后经 IPC 声明订阅（attach），主进程有本地合成时按帧推送；
 * - 分片交给 AudioContext 队列连续播放，停止/避让即时生效；
 * - 连接失败不影响其他语音链路（系统/Edge 仍走原播放）。
 * - 使用 IPC 推送而非 HTTP SSE：避免每个窗口常驻长连接占满 Chromium
 *   同域 6 连接上限，导致同域其他接口请求排队饿死。
 */

import { useEffect } from 'react';
import type { PcmStreamFrame } from '../../../../../../../shared/ide/pcmStream';
import { IpcMainKey } from '../../../../../../../main/consts';
import { createPcmStreamPlayer } from '../utils/pcmStreamPlayer';

/** 本地 PCM 流订阅 hook */
export function usePcmVoiceStream(): void {
  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }
    const ipc = window.electron?.ipcRenderer;
    if (!ipc) {
      return undefined;
    }
    const player = createPcmStreamPlayer();
    // info 订阅主进程成帧推送
    const unsubscribe = ipc.on(IpcMainKey.IdeVoicePcmFrame, (payload: unknown) => {
      try {
        player.handle(payload as PcmStreamFrame);
      } catch {
        // info 非法帧直接丢弃，避免单帧异常中断整条流
      }
    });
    // info 声明本窗口为 PCM 接收方（不占用 HTTP 连接）
    void ipc.invokeMessage(IpcMainKey.IdeVoicePcmAttach).catch(() => undefined);
    return () => {
      unsubscribe?.();
      player.close();
      // info 解除订阅，主进程据此回退到 WAV 播放或停止推送
      void ipc.invokeMessage(IpcMainKey.IdeVoicePcmDetach).catch(() => undefined);
    };
  }, []);
}
