/** 本地 STT 音频解码与结果提取工具 */

import fs from 'node:fs';
import ffmpeg from 'fluent-ffmpeg';
import { getFfmpegPath } from '../../../node/ffmpeg';

/** 解码输入为 16kHz 单声道 f32le PCM 临时文件 */
export function decodeToPcm(inputPath: string, outputPath: string): Promise<void> {
  // info 优先使用本地模型包 ffmpeg，未命中时保持 fluent-ffmpeg 默认解析
  const { ffmpegPath } = getFfmpegPath();
  if (ffmpegPath) {
    ffmpeg.setFfmpegPath(ffmpegPath);
  }
  return new Promise((resolve, reject) => {
    ffmpeg(inputPath)
      .audioChannels(1)
      .audioFrequency(16000)
      .audioCodec('pcm_f32le')
      .format('f32le')
      .output(outputPath)
      .on('end', () => resolve())
      .on('error', (error) => reject(error))
      .run();
  });
}

/** 读取 f32le 文件为 Float32Array */
export async function readPcm(filePath: string): Promise<Float32Array> {
  const buffer = await fs.promises.readFile(filePath);
  const count = Math.floor(buffer.byteLength / 4);
  const pcm = new Float32Array(count);
  for (let index = 0; index < count; index += 1) {
    pcm[index] = buffer.readFloatLE(index * 4);
  }
  return pcm;
}

/**
 * 截取 PCM 尾部窗口（预览只解码最近一段，控制单次推理成本）。
 * @param pcm 完整 PCM 采样
 * @param windowMs 窗口时长（毫秒；非正数表示不截取）
 * @param sampleRate 采样率（缺省 16000）
 * @returns 尾部窗口采样（原数组长度不足时原样返回）
 */
export function trimPcmWindowTail(
  pcm: Float32Array,
  windowMs: number | undefined,
  sampleRate = 16_000,
): Float32Array {
  if (!windowMs || windowMs <= 0 || sampleRate <= 0) {
    return pcm;
  }
  const windowSamples = Math.max(1, Math.floor((windowMs / 1000) * sampleRate));
  if (pcm.length <= windowSamples) {
    return pcm;
  }
  return pcm.subarray(pcm.length - windowSamples);
}

/** 解析推理语言：auto/空返回 undefined */
export function resolveLanguage(language?: string): string | undefined {
  const value = (language ?? '').trim().toLowerCase();
  return !value || value === 'auto' ? undefined : value;
}

/** 判断未知值是否为普通对象 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** 从 pipeline 结果提取文本 */
export function extractText(result: unknown): string {
  if (Array.isArray(result)) {
    return result.map((item) => extractText(item)).join(' ').trim();
  }
  if (isRecord(result) && typeof result.text === 'string') {
    return result.text;
  }
  return '';
}
