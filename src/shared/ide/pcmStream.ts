/** 本地 TTS 连续 PCM 流协议（主进程 SSE 推送，渲染层 AudioContext 播放） */

/** 采样率（Kokoro 原生 24kHz） */
export const PCM_STREAM_SAMPLE_RATE = 24_000;

/** 流帧类型 */
export type PcmStreamFrame =
  | {
      /** 开始一段连续流 */
      type: 'start';
      /** 采样率 */
      sampleRate: number;
    }
  | {
      /** 连续 PCM 分片（Int16 小端单声道 base64） */
      type: 'chunk';
      /** PCM 数据 */
      data: string;
    }
  | {
      /** 本段输入结束 */
      type: 'end';
    }
  | {
      /** 立即停止并清空队列 */
      type: 'stop';
    }
  | {
      /** 调整播放增益（0-1） */
      type: 'gain';
      /** 目标增益 */
      gain: number;
    };
