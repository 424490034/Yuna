/**
 * TTS 语速后处理
 *
 * 口径：
 * - 朗读语速 -10~10 对称映射为 0.5~2.0 倍；
 * - 变速使用 ffmpeg atempo，保持音高不变。
 */

import fs from 'node:fs/promises';
import ffmpeg from 'fluent-ffmpeg';

/**
 * 语速映射为 atempo 倍数（-10~10 → 0.5~2.0 对称；0 或缺省不变速）
 * @param rate 朗读语速
 * @returns atempo 倍数；null 表示不变速
 */
export function rateToTempo(rate: number | null | undefined): number | null {
  if (rate === null || rate === undefined || !Number.isFinite(rate) || rate === 0) {
    return null;
  }
  const clamped = Math.min(10, Math.max(-10, rate));
  const tempo = clamped > 0 ? 1 + clamped / 10 : 1 / (1 - clamped / 10);
  return Math.min(2, Math.max(0.5, tempo));
}

/**
 * 将语速应用为 wav 变速（atempo 保持音高）
 * @param inputPath 原始 wav
 * @param outputPath 变速后 wav
 * @param rate 语速（-10~10）
 * @returns 无需变速时直接完成
 */
export function applyWavRate(
  inputPath: string,
  outputPath: string,
  rate: number | null | undefined,
): Promise<void> {
  const tempo = rateToTempo(rate);
  if (tempo === null) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    ffmpeg(inputPath)
      .audioFilters(`atempo=${tempo.toFixed(3)}`)
      .on('end', () => resolve())
      .on('error', (error) => reject(error))
      .save(outputPath);
  });
}

/**
 * 应用播放音量（0-100；100 时直接复制源文件）
 * @param inputPath 原始 wav
 * @param outputPath 输出 wav
 * @param volume 音量
 * @returns 写入完成
 */
export function applyWavVolume(
  inputPath: string,
  outputPath: string,
  volume: number,
): Promise<void> {
  const clamped = Math.min(100, Math.max(0, volume));
  if (clamped >= 100) {
    return fs.copyFile(inputPath, outputPath);
  }
  return new Promise((resolve, reject) => {
    ffmpeg(inputPath)
      .audioFilters(`volume=${clamped / 100}`)
      .on('end', () => resolve())
      .on('error', (error) => reject(error))
      .save(outputPath);
  });
}
