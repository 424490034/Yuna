/**
 * TTS 落文件写入器（按引擎把文本写为 wav）
 *
 * 口径：
 * - system 走平台落文件能力（Windows SetOutputToWaveFile / macOS say -o）；
 * - Edge 合成 mp3 后经 ffmpeg 转 wav（语速走 SSML，音量走增益）；
 * - 本地 transformers 模型直接编码 wav，语速用 ffmpeg atempo 后处理；
 * - GPT-SoVITS 服务仅支持播放，文件场景抛不支持由调度层回退 Edge。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import ffmpeg from 'fluent-ffmpeg';
import { LOCAL_TTS_MODELS } from '../../../../../shared/ide/localVoiceModels';
import type { TtsVoiceParams } from '../../../../../shared/ide/voiceTtsSettings';
import { synthesizeEdgeAudio } from './ttsEngines/edgeProtocol';
import {
  applyWavRate,
  encodeWav,
  extractRawAudio,
  type LocalTtsPipelineCallable,
} from './ttsEngines/localTtsEngine';
import { splitKokoroChunks } from './ttsEngines/kokoroChunks';
import {
  DEFAULT_TTS_SAMPLE_RATE,
  concatAudioSamples,
} from './ttsEngines/ttsWav';
import { isLocalTtsModelReady } from './localTtsReadiness';
import { loadTtsPipeline } from '../../inference/localVoicePipeline';
import { TTS_MODELS_DIR } from '../../inference/localModelPaths';
import { TtsEngineError } from './ttsEngines/types';

/** Windows 系统语音落 wav 脚本（文本经 base64 环境变量传入） */
const WINDOWS_WAV_SCRIPT = [
  'Add-Type -AssemblyName System.Speech;',
  'if (-not $env:TTS_TEXT_B64) { exit 2 };',
  'if (-not $env:TTS_WAV_FILE) { exit 2 };',
  'try { $text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:TTS_TEXT_B64)) } catch { exit 3 };',
  '$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer;',
  'if ($env:TTS_VOICE) { $synth.SelectVoice($env:TTS_VOICE) };',
  'if ($env:TTS_RATE) { $synth.Rate = [int]$env:TTS_RATE };',
  'if ($env:TTS_VOLUME) { $synth.Volume = [int]$env:TTS_VOLUME };',
  '$synth.SetOutputToWaveFile($env:TTS_WAV_FILE);',
  '$synth.Speak($text);',
  '$synth.SetOutputToNull();',
  '$synth.Dispose();',
].join(' ');

/** 等待子进程结束（非 0 退出码视为失败） */
function waitForExit(command: string, args: string[], env?: NodeJS.ProcessEnv): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: 'ignore',
      windowsHide: true,
      ...(env ? { env } : {}),
    });
    child.once('error', reject);
    child.once('close', (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(
        new TtsEngineError('TTS_FILE_UNSUPPORTED', `TTS 落文件进程退出码 ${code ?? 'unknown'}`),
      );
    });
  });
}

/** 语速换算为系统语音速率（-10~10 整数；0/未设置返回 null） */
function toSystemRate(rate: number | null): number | null {
  return rate === null || rate === 0 ? null : Math.round(rate);
}

/** 系统语音落 wav：Windows PowerShell / macOS say；其他平台抛不支持 */
export async function synthesizeSystemWavFile(
  text: string,
  profile: TtsVoiceParams,
  outPath: string,
): Promise<void> {
  const rate = toSystemRate(profile.rate);
  if (process.platform === 'win32') {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      TTS_TEXT_B64: Buffer.from(text, 'utf8').toString('base64'),
      TTS_WAV_FILE: outPath,
      TTS_VOLUME: String(profile.volume),
    };
    if (profile.systemVoice) {
      env.TTS_VOICE = profile.systemVoice;
    }
    if (rate !== null) {
      env.TTS_RATE = String(rate);
    }
    await waitForExit(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_WAV_SCRIPT],
      env,
    );
    return;
  }
  if (process.platform === 'darwin') {
    const args = ['-o', outPath, '--file-format=WAVE', '--data-format=LEI16@22050'];
    if (profile.systemVoice) {
      args.push('-v', profile.systemVoice);
    }
    if (rate !== null) {
      args.push('-r', String(180 + rate * 20));
    }
    args.push(text);
    await waitForExit('say', args);
    return;
  }
  throw new TtsEngineError('TTS_FILE_UNSUPPORTED', '当前平台系统语音不支持导出音频文件');
}

/** mp3 转 wav（音量小于 100 时应用 volume 滤镜） */
function convertMp3ToWav(inputPath: string, outputPath: string, volume: number): Promise<void> {
  const command = ffmpeg(inputPath)
    .audioFrequency(16000)
    .audioChannels(1)
    .audioCodec('pcm_s16le')
    .format('wav');
  if (volume < 100) {
    command.audioFilters(`volume=${Math.max(0, volume) / 100}`);
  }
  return new Promise((resolve, reject) => {
    command
      .on('end', () => resolve())
      .on('error', (error) => reject(error))
      .save(outputPath);
  });
}

/** Edge 合成落 wav（语速走 SSML prosody，音量走 ffmpeg 增益） */
export async function synthesizeEdgeWavFile(
  text: string,
  profile: TtsVoiceParams,
  outPath: string,
  tempDir: () => string = () => os.tmpdir(),
): Promise<void> {
  const mp3Path = path.join(tempDir(), `edge-file-${randomUUID()}.mp3`);
  try {
    const audio = await synthesizeEdgeAudio(
      text,
      profile.edgeVoice,
      { timeoutMs: 60_000 },
      profile.rate,
    );
    await fs.promises.writeFile(mp3Path, audio);
    await convertMp3ToWav(mp3Path, outPath, profile.volume);
  } finally {
    try {
      await fs.promises.unlink(mp3Path);
    } catch {
      // info 文件未创建或已清理
    }
  }
}

/** 本地 transformers 模型落 wav（语速用 ffmpeg atempo 后处理） */
export async function synthesizeLocalWavFile(
  text: string,
  profile: TtsVoiceParams,
  outPath: string,
  tempDir: () => string = () => os.tmpdir(),
): Promise<void> {
  const model = profile.localTtsModel;
  if (model === 'gptsovits') {
    throw new TtsEngineError('TTS_FILE_UNSUPPORTED', 'GPT-SoVITS 服务不支持导出音频文件');
  }
  if (!(await isLocalTtsModelReady(model))) {
    throw new TtsEngineError('LOCAL_TTS_NOT_READY', `本地语音模型 ${model} 未下载`);
  }
  const pipeline = (await loadTtsPipeline({
    id: model,
    cacheDir: TTS_MODELS_DIR,
    progress: () => undefined,
    signal: new AbortController().signal,
  })) as unknown as LocalTtsPipelineCallable;
  const options: Record<string, unknown> = {};
  // info 与播放路径一致：仅声明支持音色的模型传入 voice
  if (LOCAL_TTS_MODELS[model].supportsVoice && profile.localTtsVoice) {
    options.voice = profile.localTtsVoice;
  }
  /** 合成结果样本（Kokoro 分片合并，其余模型整段返回） */
  let samples: Float32Array;
  /** 合成结果采样率 */
  let sampleRate = DEFAULT_TTS_SAMPLE_RATE;
  if (model === 'kokoro') {
    /** 分片样本 */
    const parts: Float32Array[] = [];
    for (const chunk of splitKokoroChunks(text)) {
      const result = await pipeline(chunk, options);
      const audio = extractRawAudio(result);
      sampleRate = audio.sampleRate;
      parts.push(audio.samples);
    }
    samples = concatAudioSamples(parts);
  } else {
    const result = await pipeline(text, options);
    const audio = extractRawAudio(result);
    samples = audio.samples;
    sampleRate = audio.sampleRate;
  }
  const rawPath = path.join(tempDir(), `local-file-${randomUUID()}-raw.wav`);
  try {
    await fs.promises.writeFile(rawPath, encodeWav(samples, sampleRate, profile.volume));
    if (profile.rate !== null && profile.rate !== 0) {
      await applyWavRate(rawPath, outPath, profile.rate);
    } else {
      await fs.promises.copyFile(rawPath, outPath);
    }
  } finally {
    try {
      await fs.promises.unlink(rawPath);
    } catch {
      // info 文件未创建或已清理
    }
  }
}
