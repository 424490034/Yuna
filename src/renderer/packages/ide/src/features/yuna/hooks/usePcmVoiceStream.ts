/**
 * 本地 TTS 连续 PCM 流订阅
 *
 * 口径：
 * - 应用挂载后保持一条 SSE 连接，主进程有本地合成时按帧推送；
 * - 分片交给 AudioContext 队列连续播放，停止/避让即时生效；
 * - 连接失败不影响其他语音链路（系统/Edge 仍走原播放）。
 */

import { useEffect } from 'react';
import type { PcmStreamFrame } from '../../../../../../../shared/ide/pcmStream';
import { NodeIPCServerUrl } from '../../../consts/request';
import { getServePort } from '../../../config/setupAxios';
import { createPcmStreamPlayer } from '../utils/pcmStreamPlayer';

/** 本地 PCM 流订阅 hook */
export function usePcmVoiceStream(): void {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
      return undefined;
    }
    const player = createPcmStreamPlayer();
    const url = `http://127.0.0.1:${getServePort()}/api${NodeIPCServerUrl.IdeVoicePcmStream}`;
    const source = new EventSource(url);
    source.onmessage = (event: MessageEvent<string>) => {
      try {
        player.handle(JSON.parse(event.data) as PcmStreamFrame);
      } catch {
        // info 非法帧直接丢弃，避免单帧异常中断整条流
      }
    };
    return () => {
      source.close();
      player.close();
    };
  }, []);
}
