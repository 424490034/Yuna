/**
 * TTS WAV 编解码工具
 *
 * 口径：
 * - 统一把 Float32 音频样本编码为 16-bit PCM WAV；
 * - 统一解析各推理后端返回的音频结果，错误分类为 LOCAL_TTS_FAILED；
 * - 供原生 transformers 引擎与 Kokoro 引擎共用。
 */

import { TtsEngineError } from './types';

/** 默认采样率（模型未返回时兜底） */
export const DEFAULT_TTS_SAMPLE_RATE = 24_000;

/** 判断未知值是否为普通对象 */
export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** 写入 WAV 的 44 字节 RIFF 头 */
function writeWavHeader(buffer: Buffer, dataLength: number, sampleRate: number): void {
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataLength, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataLength, 40);
}

/**
 * 将 Float32 样本编码为 16-bit PCM WAV
 * @param samples 归一化音频样本
 * @param sampleRate 采样率
 * @param volume 音量（0-100；缺省 100）
 * @returns WAV 字节
 */
export function encodeWav(
  samples: Float32Array,
  sampleRate: number,
  volume = 100,
): Buffer {
  const dataLength = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataLength);
  writeWavHeader(buffer, dataLength, sampleRate);
  /** 音量缩放系数 */
  const scale = Math.max(0, Math.min(100, volume)) / 100;
  for (let index = 0; index < samples.length; index += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[index] * scale));
    const value = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    buffer.writeInt16LE(Math.round(value), 44 + index * 2);
  }
  return buffer;
}

/**
 * 合并多段音频样本
 * @param parts 待合并的样本片段
 * @returns 按顺序拼接后的样本
 */
export function concatAudioSamples(parts: Float32Array[]): Float32Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const merged = new Float32Array(total);
  let offset = 0;
  for (const part of parts) {
    merged.set(part, offset);
    offset += part.length;
  }
  return merged;
}

/**
 * 解析 16-bit PCM WAV 字节为浮点样本（连续 PCM 通道复用已合成的 wav）
 * @param buffer WAV 文件字节
 * @returns 归一化样本与采样率
 */
export function decodePcmWav(buffer: Buffer): {
  samples: Float32Array;
  sampleRate: number;
} {
  if (buffer.length < 44 || buffer.subarray(0, 4).toString('ascii') !== 'RIFF') {
    throw new TtsEngineError('LOCAL_TTS_FAILED', '非法 WAV：缺少 RIFF 头');
  }
  /** fmt 块声明的采样率 */
  let sampleRate = DEFAULT_TTS_SAMPLE_RATE;
  /** fmt 块声明的位深 */
  let bitsPerSample = 16;
  /** data 块样本字节 */
  let data: Buffer | null = null;
  /** 当前块偏移（从 RIFF 头之后开始） */
  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;
    if (chunkId === 'fmt ') {
      sampleRate = buffer.readUInt32LE(bodyStart + 4);
      bitsPerSample = buffer.readUInt16LE(bodyStart + 14);
    } else if (chunkId === 'data') {
      data = buffer.subarray(bodyStart, Math.min(bodyStart + chunkSize, buffer.length));
    }
    // info RIFF 块按偶数字节推进，块长为奇数时补齐一个填充字节
    offset = bodyStart + chunkSize + (chunkSize % 2);
  }
  if (!data) {
    throw new TtsEngineError('LOCAL_TTS_FAILED', '非法 WAV：缺少 data 块');
  }
  if (bitsPerSample !== 16) {
    throw new TtsEngineError('LOCAL_TTS_FAILED', `不支持 ${bitsPerSample} 位 WAV`);
  }
  /** 样本数（每样本 2 字节） */
  const total = Math.floor(data.length / 2);
  const samples = new Float32Array(total);
  for (let index = 0; index < total; index += 1) {
    const value = data.readInt16LE(index * 2);
    samples[index] = value < 0 ? value / 0x8000 : value / 0x7fff;
  }
  return { samples, sampleRate };
}

/**
 * 从推理结果提取音频样本与采样率
 * @param result 推理服务返回值
 * @returns 音频样本与采样率
 */
export function extractRawAudio(result: unknown): {
  samples: Float32Array;
  sampleRate: number;
} {
  if (Array.isArray(result)) {
    if (result.length === 0) {
      throw new TtsEngineError('LOCAL_TTS_FAILED', '本地模型未返回音频');
    }
    return extractRawAudio(result[0]);
  }
  if (!isPlainRecord(result)) {
    throw new TtsEngineError('LOCAL_TTS_FAILED', '本地模型返回格式无法识别');
  }
  const sampleRate =
    typeof result.sampling_rate === 'number' && result.sampling_rate > 0
      ? result.sampling_rate
      : DEFAULT_TTS_SAMPLE_RATE;
  const audio = result.audio;
  if (audio instanceof Float32Array) {
    return { samples: audio, sampleRate };
  }
  if (isPlainRecord(audio) && audio.data instanceof Float32Array) {
    return { samples: audio.data, sampleRate };
  }
  throw new TtsEngineError('LOCAL_TTS_FAILED', '本地模型未返回音频样本');
}
