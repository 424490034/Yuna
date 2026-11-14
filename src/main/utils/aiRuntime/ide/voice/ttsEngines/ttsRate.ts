/**
 * TTS 语速后处理
 *
 * 口径：
 * - 朗读语速 -10~10 对称映射为 0.5~2.0 倍；
 * - 变速使用 ffmpeg atempo，保持音高不变。
 */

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
 * 按语速对 wav 做变速（atempo 保持音高）
 * @param inputPath 原始 wav
 * @param outputPath 变速后 wav
 * @param rate 语速（-10~10）
 * @returns 无变速时不写文件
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
