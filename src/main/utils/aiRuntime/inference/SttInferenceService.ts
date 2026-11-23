/**
 * SttInferenceService — 本地语音转写推理宿主（worker_threads）。
 *
 * 口径：
 * - 复用推理 worker 基类：懒启动、串行、空闲回收，音频与模型加载均不在主进程；
 * - 模型已由下载服务落到本地缓存，worker 内禁止远程下载，缺失时直接失败由调用方回退；
 * - 仅返回文本，调用方负责预览滑窗与最终优先调度。
 */

import { InferenceServiceBase } from './InferenceServiceBase';

/** 本地转写入参 */
export interface SttTranscribeInput {
  /** 16kHz 单声道采样（已按需截取窗口） */
  audio: Float32Array;
  /** 模型仓库名 */
  modelRepo: string;
  /** 模型缓存目录 */
  modelsDir: string;
  /** 识别语言（缺省自动） */
  language?: string;
}

/** 本地语音转写 worker 宿主 */
class SttInferenceService extends InferenceServiceBase {
  constructor() {
    super('stt');
  }

  /**
   * 在 worker 中执行一次本地转写。
   * @param input 采样与模型定位
   * @returns 转写文本
   */
  async transcribe(input: SttTranscribeInput): Promise<string> {
    const result = await this.send({
      type: 'stt.transcribe',
      modelRepo: input.modelRepo,
      modelsDir: input.modelsDir,
      audio: input.audio,
      ...(input.language ? { language: input.language } : {}),
    });
    return result.text ?? '';
  }
}

/** 进程级本地转写宿主（所有会话共享一个温 worker） */
export const sttInferenceService = new SttInferenceService();
