// info 快捷语音生成编排：切句 → 逐段合成 → 拼接落盘用户指定目录 → 打开目录

import fs from 'node:fs';
import path from 'node:path';

import { shell } from 'electron';

import { ensureGptSovitsServer, gptSovitsNotReadyError, synthesizeGptSovitsWav } from './gptsovitsServer';
import { getGptSovitsSettings } from './gptsovitsSettings';
import { getDefaultGptSovitsVoice, listGptSovitsVoices } from './gptsovitsVoices';
import { playWavFile } from '../../ide/voice/ttsEngines/playAudio';
import { decodeTextFileBuffer, validateQuickTextFile, QUICK_TEXT_MAX_BYTES, concatWavBuffers, splitQuickSynthSentences } from './quickSynthCore';

/** 快捷语音生成结果 */
export interface QuickSynthOutcome {
  /** 生成文件绝对路径 */
  path: string;
  /** 实际合成的句段数 */
  sentences: number;
  /** 文件字节数 */
  bytes: number;
  /** 音频总时长秒数（按 PCM 估算） */
  durationSec: number;
}

/** 读取字符串负载（空串返回空） */
const str = (payload: Record<string, unknown>, key: string): string =>
  typeof payload?.[key] === 'string' ? (payload[key] as string).trim() : ''

/**
 * 执行快捷语音生成：切句逐段合成后拼接为单个 WAV 写入用户指定目录。
 * @param payload 动作负载（text/voiceId/speed/outputDir）
 * @returns 生成结果（文件路径与统计）
 */
export async function runQuickSynthesis(payload: Record<string, unknown>): Promise<QuickSynthOutcome> {
  const text = str(payload, 'text');
  if (!text) {
    throw new Error('请先输入要合成的文本')
  }
  const outputDir = str(payload, 'outputDir')
  if (!outputDir) {
    throw new Error('请先选择生成目录')
  }
  const voiceId = str(payload, 'voiceId')
  const speedRaw = typeof payload.speed === 'number' && Number.isFinite(payload.speed) ? payload.speed : undefined
  const sentences = splitQuickSynthSentences(text)
  if (sentences.length === 0) {
    throw new Error('没有可合成的文本内容')
  }
  // info 目标音色：缺省走默认音色；指定 id 时校验存在并取其语言配置
  const voiceList = await listGptSovitsVoices()
  const targetVoice = voiceId
    ? voiceList.voices.find((item) => item.id === voiceId)
    : (await getDefaultGptSovitsVoice()) ?? voiceList.voices[0] ?? null
  if (!targetVoice) {
    throw new Error(voiceId ? `音色不存在：${voiceId}` : '尚未配置可用音色，请先在音色列表添加')
  }
  if (!(await ensureGptSovitsServer())) {
    throw gptSovitsNotReadyError()
  }
  const settings = getGptSovitsSettings()
  const speed = speedRaw === undefined ? settings.speed : Math.max(0.5, Math.min(2, speedRaw))
  const textLang = targetVoice.textLang || 'zh'
  const wavs: Buffer[] = []
  for (const sentence of sentences) {
    // info 逐段合成；单段超时 120s（长句合成上限）
    wavs.push(
      await synthesizeGptSovitsWav(
        { text: sentence, voice: targetVoice.id, speed, text_lang: textLang },
        120_000,
      ),
    )
  }
  const merged = concatWavBuffers(wavs)
  await fs.promises.mkdir(outputDir, { recursive: true })
  const stamp = new Date()
    .toISOString()
    .replace(/[-:T]/g, '')
    .slice(0, 14)
  const fileName = `quick-${stamp}.wav`
  const filePath = path.join(outputDir, fileName)
  await fs.promises.writeFile(filePath, merged)
  // info 时长估算：32000Hz×16bit×单声道（与 /synthesize 服务输出一致）≈ 64000 B/s
  return {
    path: filePath,
    sentences: sentences.length,
    bytes: merged.length,
    durationSec: Math.round((merged.length / 64_000) * 10) / 10,
  }
}

/**
 * 打开快捷生成的输出目录（资源管理器定位）
 * @param payload 动作负载（dir 缺省用设置里保存的输出目录）
 */
export async function openQuickOutputDir(payload: Record<string, unknown>): Promise<void> {
  const dir = str(payload, 'dir') || getGptSovitsSettings().quickOutputDir
  if (!dir || !fs.existsSync(dir)) {
    throw new Error('生成目录不存在，请先选择目录')
  }
  await shell.openPath(dir)
}

/**
 * 试听已生成的 WAV 文件（主进程扬声器播放，阻塞至播放结束）
 * @param payload 动作负载（path：quick-synthesize 返回的文件路径）
 */
export async function playQuickSynthFile(payload: Record<string, unknown>): Promise<void> {
  const filePath = str(payload, 'path')
  if (!filePath || !filePath.toLowerCase().endsWith('.wav')) {
    throw new Error('仅支持试听 .wav 音频文件')
  }
  if (!fs.existsSync(filePath)) {
    throw new Error('音频文件不存在，可能已被移动或删除')
  }
  await playWavFile(filePath)
}

/**
 * 读取用户选择的文本文件为合成源文本（.txt/.md；编码自动识别；2MB 上限）
 * @param payload 动作负载（path：文件绝对路径）
 * @returns 解码后的文本
 */
export async function readQuickTextFile(payload: Record<string, unknown>): Promise<{ text: string }> {
  const filePath = str(payload, 'path')
  if (!filePath) {
    throw new Error('请先选择文本文件')
  }
  if (!validateQuickTextFile(filePath)) {
    throw new Error('仅支持 .txt / .md 文本文件')
  }
  if (!fs.existsSync(filePath)) {
    throw new Error('文件不存在，可能已被移动或删除')
  }
  const stat = await fs.promises.stat(filePath)
  if (stat.size > QUICK_TEXT_MAX_BYTES) {
    throw new Error('文件超过 2MB 上限，请拆分后再导入')
  }
  const text = await decodeTextFileBuffer(await fs.promises.readFile(filePath))
  if (!text.trim()) {
    throw new Error('文件内容为空')
  }
  return { text }
}
