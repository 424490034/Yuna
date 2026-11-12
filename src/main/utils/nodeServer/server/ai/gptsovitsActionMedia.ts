// info GPT-SoVITS 训练素材与参考音频辅助能力
// info 记录上传、素材时长与参考音频识别统一在此收口

import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

import { AIAudioAgent } from '../../../aiAudio'
import { resolveVoiceSttSettings } from '../../../aiRuntime/ide/voice/voiceSettingsCore'
import {
  isLocalSttAvailable,
  LocalSttError,
  transcribeWithLocalStt,
} from '../../../aiRuntime/ide/voice/localSttRuntime'
import { resolveGptSovitsDataDir } from '../../../aiRuntime/inference/gptsovits/gptsovitsSettings'
import {
  callGptSovitsServer,
  probeGptSovitsServer,
} from '../../../aiRuntime/inference/gptsovits/gptsovitsServer'

/** 单段录音最大字节数（30MB，受 nodeServer JSON 50MB 限制） */
const MAX_RECORDING_BYTES = 30 * 1024 * 1024

/** 训练素材时长结果 */
export interface GptSovitsTrainDuration {
  /** 有效总秒数 */
  seconds: number
  /** 已识别文件数 */
  files: number
  /** 无法识别文件数 */
  unknown: number
  /** 服务不在线时未检测 */
  skipped: boolean
}

/** 参考音频识别结果 */
export interface GptSovitsTranscribeResult {
  /** 识别文本 */
  text: string
  /** 实际识别引擎 */
  engine: 'local' | 'cloud'
}

/** 录音目录 */
function recordingDir(): string {
  return path.join(resolveGptSovitsDataDir(), 'uploads')
}

/** 生成安全文件名 */
function safeRecordingName(raw: string): string {
  const base = path.basename(raw.trim() || 'record.webm').replace(/[^\w.-]+/g, '-')
  return base || 'record.webm'
}

/**
 * 保存渲染层录音到数据目录
 * @param base64 录音数据（可带 data URL 前缀）
 * @param name 原始文件名
 * @returns 实际文件路径
 */
export async function saveTrainingRecording(base64: string, name: string): Promise<string> {
  const payload = base64.startsWith('data:') ? (base64.split(',')[1] ?? '') : base64
  if (!payload) throw new Error('录音数据为空')
  const buffer = Buffer.from(payload, 'base64')
  if (buffer.length === 0) throw new Error('录音数据为空')
  if (buffer.length > MAX_RECORDING_BYTES) throw new Error('录音超过 30MB')
  const dir = recordingDir()
  await fs.promises.mkdir(dir, { recursive: true })
  const ext = path.extname(safeRecordingName(name)) || '.webm'
  const target = path.join(dir, `record-${Date.now()}-${randomUUID().slice(0, 8)}${ext}`)
  await fs.promises.writeFile(target, buffer)
  return target
}

/**
 * 查询训练素材有效时长（服务不在线时跳过）
 * @param files 素材文件/目录
 * @returns 时长结果
 */
export async function queryTrainingDuration(files: string[]): Promise<GptSovitsTrainDuration> {
  const paths = files.map((item) => item.trim()).filter(Boolean)
  if (paths.length === 0) return { seconds: 0, files: 0, unknown: 0, skipped: false }
  if (!(await probeGptSovitsServer(800))) {
    return { seconds: 0, files: 0, unknown: paths.length, skipped: true }
  }
  const result = await callGptSovitsServer<{ seconds?: unknown; files?: unknown; unknown?: unknown }>(
    '/audio/duration',
    { body: { paths }, timeoutMs: 60_000 },
  )
  return {
    seconds: typeof result.seconds === 'number' ? result.seconds : 0,
    files: typeof result.files === 'number' ? result.files : 0,
    unknown: typeof result.unknown === 'number' ? result.unknown : 0,
    skipped: false,
  }
}

/**
 * 识别参考音频台词（本地模型优先，失败回退云端）
 * @param audioPath 参考音频路径
 * @returns 识别文本与实际引擎
 */
export async function transcribeReferenceAudio(audioPath: string): Promise<GptSovitsTranscribeResult> {
  const target = audioPath.trim()
  if (!target || !fs.existsSync(target)) throw new Error('参考音频不存在')
  const settings = resolveVoiceSttSettings()
  const language = settings.sttLanguage === 'auto' ? undefined : settings.sttLanguage
  if (settings.sttEngine === 'local' && isLocalSttAvailable(settings.sttLocalModel)) {
    try {
      const text = await transcribeWithLocalStt(target, {
        tier: settings.sttLocalModel,
        ...(language ? { language } : {}),
      })
      if (text.trim()) return { text: text.trim(), engine: 'local' }
    } catch (error) {
      if (!(error instanceof LocalSttError && error.code === 'LOCAL_STT_NOT_READY')) {
        // info 本地失败继续尝试云端
      }
    }
  }
  const text = await AIAudioAgent.getInstance().speechToText(
    target,
    language ? { language } : {},
  )
  return { text: text.trim(), engine: 'cloud' }
}
