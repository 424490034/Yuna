/**
 * 语音设置存储：`<配置目录>/voice.json`。
 */
import path from 'node:path';
import type { VoiceSettings } from '../../../shared/localLlm/voice';
import { DEFAULT_VOICE_SETTINGS } from '../../../shared/localLlm/voice';
import { readJson, writeJsonAtomic } from './adventureJsonFile';

// 规范化语音设置
export function normalizeVoiceSettings(raw: unknown): VoiceSettings {
  const r = (raw ?? {}) as Record<string, unknown>;
  const str = (v: unknown, fallback: string): string => (typeof v === 'string' ? v.trim() : fallback);
  const layers =
    typeof r.ttsGpuLayers === 'number' && Number.isFinite(r.ttsGpuLayers)
      ? Math.max(0, Math.min(999, Math.floor(r.ttsGpuLayers)))
      : DEFAULT_VOICE_SETTINGS.ttsGpuLayers;
  return {
    whisperServer: str(r.whisperServer, ''),
    whisperModel: str(r.whisperModel, ''),
    language: str(r.language, 'auto') || 'auto',
    whisperGpu: r.whisperGpu === true,
    ttsModel: str(r.ttsModel, ''),
    ttsVocoder: str(r.ttsVocoder, ''),
    ttsGpuLayers: layers,
    autoRead: r.autoRead === true,
  };
}

// 读取语音设置
export async function readVoiceSettings(dir: string): Promise<VoiceSettings> {
  const raw = await readJson<unknown>(path.join(dir, 'voice.json'), null);
  return normalizeVoiceSettings(raw);
}

// 保存语音设置
export async function writeVoiceSettings(dir: string, settings: VoiceSettings): Promise<VoiceSettings> {
  const next = normalizeVoiceSettings(settings);
  await writeJsonAtomic(path.join(dir, 'voice.json'), next);
  return next;
}
