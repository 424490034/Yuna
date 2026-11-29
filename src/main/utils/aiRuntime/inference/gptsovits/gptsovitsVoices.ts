// info GPT-SoVITS 音色数据管理
// info 读写 voices.json 并维护默认朗读音色

import fs from 'node:fs'
import path from 'node:path'

import ffmpeg from 'fluent-ffmpeg'

import type {
  GptSovitsVoice,
  GptSovitsVoiceList,
  GptSovitsWeightsScan,
} from '../../../../../shared/ide/gptsovits'
import {
  assertUsableFiles,
  gptSovitsRefsDir,
  isVoiceUsable,
  makeVoiceId,
  readVoicesFile,
  toVoice,
  writeVoicesFile,
} from './gptsovitsVoiceStore'

/** 读取音色列表 */
/** 读取音频时长（探测失败返回 null，不阻断旧环境） */
function probeAudioSeconds(file: string): Promise<number | null> {
  return new Promise((resolve) => {
    ffmpeg.ffprobe(file, (error, metadata) => {
      if (error) {
        resolve(null)
        return
      }
      const duration = metadata.format?.duration
      resolve(typeof duration === 'number' && Number.isFinite(duration) ? duration : null)
    })
  })
}

/** 校验参考音频时长（3~10 秒） */
async function assertReferenceDuration(refAudio: string): Promise<void> {
  const seconds = await probeAudioSeconds(refAudio)
  if (seconds === null) return
  if (seconds < 3 || seconds > 10) {
    throw new Error(`参考音频时长需在 3~10 秒之间（当前 ${seconds.toFixed(2)} 秒）`)
  }
}

export async function listGptSovitsVoices(): Promise<GptSovitsVoiceList> {
  const file = await readVoicesFile()
  const voices = Object.entries(file.voices).map(([id, raw]) => toVoice(id, raw))
  const active = voices.find((voice) => voice.id === file.default)
  return {
    default: file.default,
    voices,
    ready: Boolean(active && isVoiceUsable(active)),
  }
}

/** 读取默认音色（无可用音色返回 null） */
export async function getDefaultGptSovitsVoice(): Promise<GptSovitsVoice | null> {
  const file = await readVoicesFile()
  const raw = file.voices[file.default]
  if (!raw) return null
  const voice = toVoice(file.default, raw)
  return isVoiceUsable(voice) ? voice : null
}

/** 按 id 读取已注册音色（不存在或不可用返回 null，供音色档案解析） */
export async function getGptSovitsVoiceById(id: string): Promise<GptSovitsVoice | null> {
  if (!id) return null
  const file = await readVoicesFile()
  const raw = file.voices[id]
  if (!raw) return null
  const voice = toVoice(id, raw)
  return isVoiceUsable(voice) ? voice : null
}

/** 新增音色（复制参考音频到数据目录，默认设为当前音色） */
export async function addGptSovitsVoice(input: {
  label: string
  gpt: string
  sovits: string
  refAudio: string
  promptText: string
  promptLang: string
  textLang: string
  speed?: number
}): Promise<GptSovitsVoiceList> {
  assertUsableFiles(input)
  await assertReferenceDuration(input.refAudio)
  const file = await readVoicesFile()
  const id = makeVoiceId(input.label, file.voices)
  await fs.promises.mkdir(gptSovitsRefsDir(), { recursive: true })
  const ext = path.extname(input.refAudio) || '.wav'
  const refTarget = path.join(gptSovitsRefsDir(), `${id}${ext}`)
  await fs.promises.copyFile(input.refAudio, refTarget)
  file.voices[id] = {
    label: input.label.trim() || id,
    gpt: path.resolve(input.gpt),
    sovits: path.resolve(input.sovits),
    ref_audio: refTarget,
    prompt_text: input.promptText.trim(),
    prompt_lang: input.promptLang || 'zh',
    text_lang: input.textLang || 'zh',
    ...(input.speed !== undefined ? { speed: input.speed } : {}),
  }
  file.default = id
  await writeVoicesFile(file)
  return listGptSovitsVoices()
}

/** 更新音色（参考音频变化时重新复制） */
export async function updateGptSovitsVoice(
  id: string,
  patch: Partial<Omit<GptSovitsVoice, 'id'>>,
): Promise<GptSovitsVoiceList> {
  const file = await readVoicesFile()
  const raw = file.voices[id]
  if (!raw) throw new Error('音色不存在')
  const current = toVoice(id, raw)
  const next = { ...current, ...patch }
  assertUsableFiles({
    gpt: next.gpt,
    sovits: next.sovits,
    refAudio: next.refAudio,
    promptText: next.promptText,
  })
  if (next.refAudio !== current.refAudio) {
    await assertReferenceDuration(next.refAudio)
    await fs.promises.mkdir(gptSovitsRefsDir(), { recursive: true })
    const ext = path.extname(next.refAudio) || '.wav'
    const refTarget = path.join(gptSovitsRefsDir(), `${id}${ext}`)
    await fs.promises.copyFile(next.refAudio, refTarget)
    next.refAudio = refTarget
  }
  file.voices[id] = {
    label: next.label,
    gpt: path.resolve(next.gpt),
    sovits: path.resolve(next.sovits),
    ref_audio: next.refAudio,
    prompt_text: next.promptText.trim(),
    prompt_lang: next.promptLang,
    text_lang: next.textLang,
    ...(next.speed !== undefined ? { speed: next.speed } : {}),
  }
  await writeVoicesFile(file)
  return listGptSovitsVoices()
}

/** 删除音色（文件保留） */
export async function removeGptSovitsVoice(id: string): Promise<GptSovitsVoiceList> {
  const file = await readVoicesFile()
  delete file.voices[id]
  if (file.default === id) {
    file.default = Object.keys(file.voices)[0] ?? ''
  }
  await writeVoicesFile(file)
  return listGptSovitsVoices()
}

/** 设为默认音色 */
export async function setDefaultGptSovitsVoice(id: string): Promise<GptSovitsVoiceList> {
  const file = await readVoicesFile()
  if (!file.voices[id]) throw new Error('音色不存在')
  file.default = id
  await writeVoicesFile(file)
  return listGptSovitsVoices()
}

/** 保存空闲卸载秒数 */
export async function saveIdleUnloadSec(seconds: number): Promise<void> {
  const file = await readVoicesFile()
  file.idle_unload_sec = Math.max(0, Math.min(86_400, Math.round(seconds)))
  await writeVoicesFile(file)
}

/** 递归扫描权重文件 */
export async function scanGptSovitsWeights(dir: string): Promise<GptSovitsWeightsScan> {
  const result: GptSovitsWeightsScan = { ckpt: [], pth: [] }
  const walk = async (current: string): Promise<void> => {
    let entries: fs.Dirent[]
    try {
      entries = await fs.promises.readdir(current, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name)
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        await walk(full)
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase()
        if (ext === '.ckpt') result.ckpt.push(full)
        else if (ext === '.pth') result.pth.push(full)
      }
    }
  }
  await walk(dir)
  return result
}
