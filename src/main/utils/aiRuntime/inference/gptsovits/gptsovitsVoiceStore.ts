// info GPT-SoVITS 音色存储底层
// info 负责 voices.json 读写、字段归一与文件校验

import fs from 'node:fs'
import path from 'node:path'

import type { GptSovitsVoice } from '../../../../../shared/ide/gptsovits'
import { resolveGptSovitsDataDir } from './gptsovitsSettings'

/** voices.json 文件形状 */
export interface VoicesFile {
  default: string
  idle_unload_sec: number
  voices: Record<string, Record<string, unknown>>
}

/** voices.json 路径 */
export function gptSovitsVoicesPath(): string {
  return path.join(resolveGptSovitsDataDir(), 'voices.json')
}

/** 参考音频目录 */
export function gptSovitsRefsDir(): string {
  return path.join(resolveGptSovitsDataDir(), 'refs')
}

/** 读取 voices.json（缺失时返回空结构） */
export async function readVoicesFile(): Promise<VoicesFile> {
  try {
    const raw = await fs.promises.readFile(gptSovitsVoicesPath(), 'utf8')
    const parsed = JSON.parse(raw) as Partial<VoicesFile>
    return {
      default: typeof parsed.default === 'string' ? parsed.default : '',
      idle_unload_sec: typeof parsed.idle_unload_sec === 'number' ? parsed.idle_unload_sec : 600,
      voices:
        parsed.voices && typeof parsed.voices === 'object' && !Array.isArray(parsed.voices)
          ? parsed.voices
          : {},
    }
  } catch {
    return { default: '', idle_unload_sec: 600, voices: {} }
  }
}

/** 原子写入 voices.json */
export async function writeVoicesFile(file: VoicesFile): Promise<void> {
  const target = gptSovitsVoicesPath()
  await fs.promises.mkdir(path.dirname(target), { recursive: true })
  const tmp = `${target}.tmp`
  await fs.promises.writeFile(tmp, JSON.stringify(file, null, 2), 'utf8')
  await fs.promises.rename(tmp, target)
}

/** 将存储形状转换为列表项 */
export function toVoice(id: string, raw: Record<string, unknown>): GptSovitsVoice {
  return {
    id,
    label: typeof raw.label === 'string' ? raw.label : id,
    gpt: typeof raw.gpt === 'string' ? raw.gpt : '',
    sovits: typeof raw.sovits === 'string' ? raw.sovits : '',
    refAudio: typeof raw.ref_audio === 'string' ? raw.ref_audio : '',
    promptText: typeof raw.prompt_text === 'string' ? raw.prompt_text : '',
    promptLang: typeof raw.prompt_lang === 'string' ? raw.prompt_lang : 'zh',
    textLang: typeof raw.text_lang === 'string' ? raw.text_lang : 'zh',
    ...(typeof raw.speed === 'number' ? { speed: raw.speed } : {}),
  }
}

/** 判断音色配置是否完整且文件存在 */
export function isVoiceUsable(voice: GptSovitsVoice): boolean {
  if (!voice.gpt || !voice.sovits || !voice.refAudio || !voice.promptText.trim()) {
    return false
  }
  return fs.existsSync(voice.gpt) && fs.existsSync(voice.sovits) && fs.existsSync(voice.refAudio)
}

/** 校验权重与参考音频文件 */
export function assertUsableFiles(input: {
  gpt: string
  sovits: string
  refAudio: string
  promptText: string
}): void {
  if (!input.gpt.trim() || !input.gpt.toLowerCase().endsWith('.ckpt')) {
    throw new Error('请选择 GPT 权重文件（.ckpt）')
  }
  if (!input.sovits.trim() || !input.sovits.toLowerCase().endsWith('.pth')) {
    throw new Error('请选择 SoVITS 权重文件（.pth）')
  }
  if (!input.refAudio.trim() || !fs.existsSync(input.refAudio)) {
    throw new Error('参考音频不存在')
  }
  if (!input.promptText.trim()) {
    throw new Error('参考台词不能为空')
  }
  if (!fs.existsSync(input.gpt) || !fs.existsSync(input.sovits)) {
    throw new Error('权重文件不存在')
  }
}

/** 生成唯一音色 id */
export function makeVoiceId(label: string, voices: Record<string, unknown>): string {
  const base =
    label
      .trim()
      .replace(/[\\/:*?"<>|\s]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'voice'
  if (!Object.prototype.hasOwnProperty.call(voices, base)) return base
  let index = 2
  while (Object.prototype.hasOwnProperty.call(voices, `${base}-${index}`)) {
    index += 1
  }
  return `${base}-${index}`
}
