/**
 * agentCapabilityToolReadiness — Agent 能力工具就绪判定
 *
 * 口径：只做设置与本地文件检查，不发网络探测；单项异常视为未就绪。
 */

import { isLocalPaddleocrModelDownloaded } from '../../../../inference/ocrModelPaths';
import { localEmbeddingDownloadService } from '../../../../inference/LocalEmbeddingDownloadService';
import { isLocalSttAvailable } from '../../../voice/localSttRuntime';
import { isLocalTtsModelReady } from '../../../voice/localTtsReadiness';
import { isCloudSttAvailable } from '../../../voice/voiceCloudTranscription';
import {
  resolveVoiceSttSettings,
  resolveVoiceTtsSettings,
} from '../../../voice/voiceSettingsCore';
import type { VoiceSttSettings } from '../../../../../../../shared/ide/voiceSttSettings';
import type { VoiceTtsSettings } from '../../../../../../../shared/ide/voiceTtsSettings';

/** 就绪判定所需的最小 STT 设置 */
type SttReadinessSettings = Pick<VoiceSttSettings, 'sttEngine' | 'sttLocalModel'>;
/** 就绪判定所需的最小 TTS 设置 */
type TtsReadinessSettings = Pick<VoiceTtsSettings, 'ttsEngine' | 'localTtsModel'>;

/** 就绪判定依赖（测试可注入） */
export interface AgentCapabilityReadinessDeps {
  /** 读取 STT 设置 */
  readSttSettings: () => SttReadinessSettings;
  /** 本地 STT 档位就绪 */
  isLocalSttAvailable: (tier: SttReadinessSettings['sttLocalModel']) => boolean;
  /** 云端 STT 凭据就绪 */
  isCloudSttAvailable: () => boolean;
  /** 读取 TTS 设置 */
  readTtsSettings: () => TtsReadinessSettings;
  /** 本地 TTS 模型就绪 */
  isLocalTtsModelReady: (model: TtsReadinessSettings['localTtsModel']) => Promise<boolean>;
  /** 本地 OCR 模型就绪 */
  isOcrModelReady: () => boolean;
  /** 本地 Embedding 权重就绪 */
  isEmbeddingModelReady: () => boolean;
}

/** 编码就绪状态 */
export interface AgentCapabilityReadinessState {
  /** STT 转写可用 */
  transcribe: boolean;
  /** TTS 合成可用 */
  speak: boolean;
  /** 本地 OCR 可用 */
  ocr: boolean;
  /** 本地 Embedding 可用 */
  semanticSearch: boolean;
}

const defaultDeps: AgentCapabilityReadinessDeps = {
  readSttSettings: resolveVoiceSttSettings,
  isLocalSttAvailable,
  isCloudSttAvailable,
  readTtsSettings: resolveVoiceTtsSettings,
  isLocalTtsModelReady,
  isOcrModelReady: isLocalPaddleocrModelDownloaded,
  isEmbeddingModelReady: () => localEmbeddingDownloadService.hasWeights(),
};

/** 安全执行就绪检查：单项异常视为未就绪，不阻断工具装配 */
async function safeCheck(check: () => boolean | Promise<boolean>): Promise<boolean> {
  try {
    return await check();
  } catch {
    return false;
  }
}

/** 收集四项能力就绪状态 */
export async function collectAgentCapabilityReadiness(
  overrides: Partial<AgentCapabilityReadinessDeps> = {},
): Promise<AgentCapabilityReadinessState> {
  const deps = { ...defaultDeps, ...overrides };
  const stt = deps.readSttSettings();
  const tts = deps.readTtsSettings();
  const transcribe = await safeCheck(() =>
    stt.sttEngine === 'local'
      ? deps.isLocalSttAvailable(stt.sttLocalModel)
      : deps.isCloudSttAvailable(),
  );
  const speak = await safeCheck(() =>
    tts.ttsEngine === 'local'
      ? deps.isLocalTtsModelReady(tts.localTtsModel)
      : true,
  );
  return {
    transcribe,
    speak,
    ocr: await safeCheck(() => deps.isOcrModelReady()),
    semanticSearch: await safeCheck(() => deps.isEmbeddingModelReady()),
  };
}
