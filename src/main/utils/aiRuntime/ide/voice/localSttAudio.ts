/** 本地 STT 音频解码与结果提取工具 */

import fs from 'node:fs';
import ffmpeg from 'fluent-ffmpeg';

/** 解码输入为 16kHz 单声道 f32le PCM 临时文件 */
export function decodeToPcm(inputPath: string, outputPath: string): Promise<void> {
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
