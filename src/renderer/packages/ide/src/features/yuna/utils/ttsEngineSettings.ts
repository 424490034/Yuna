/**
 * 本地语音模型选择读写：只读写 voice 域的本地模型字段，不切换运行时引擎。
 * 运行时引擎（system/edge/local、local/cloud）统一在「外部调用」页选择。
 */

import { normalizeVoiceTtsSettings } from '../../../../../../../shared/ide/voiceTtsSettings';
import { normalizeVoiceSttSettings } from '../../../../../../../shared/ide/voiceSttSettings';
import type {
  LocalSttTier,
  LocalTtsModelId,
} from '../../../../../../../shared/ide/localVoiceModels';

/** 本地语音模型选择 */
export interface LocalVoiceModelSelection {
  /** 本地识别档位 */
  sttLocalModel: LocalSttTier;
  /** 本地合成模型 */
  localTtsModel: LocalTtsModelId;
}

/** 设置快照中与 voice 域相关的形状 */
type SettingsSnapshot = {
  voice?: unknown;
} & Record<string, unknown>;

/**
 * 读取本地语音模型选择（只读 voice 域，非法值规范化回落默认）
 * @param shell 渲染进程 shell
 * @returns 本地识别档位与合成模型
 */
export async function readLocalVoiceModelSelection(
  shell: NonNullable<Window['yunaShell']>,
): Promise<LocalVoiceModelSelection> {
  const snapshot = (await shell.invoke('settings:get')) as SettingsSnapshot | null;
  const tts = normalizeVoiceTtsSettings(snapshot?.voice);
  const stt = normalizeVoiceSttSettings(snapshot?.voice);
  return { sttLocalModel: stt.sttLocalModel, localTtsModel: tts.localTtsModel };
}

/**
 * 保存本地识别档位（仅写 voice.sttLocalModel）
 * @param shell 渲染进程 shell
 * @param tier 识别档位
 */
export async function persistLocalSttModel(
  shell: NonNullable<Window['yunaShell']>,
  tier: LocalSttTier,
): Promise<void> {
  await shell.invoke('settings:set', { voice: { sttLocalModel: tier } });
}

/**
 * 保存本地合成模型（仅写 voice.localTtsModel，不改 ttsEngine）
 * @param shell 渲染进程 shell
 * @param model 合成模型
 */
export async function persistLocalTtsModel(
  shell: NonNullable<Window['yunaShell']>,
  model: LocalTtsModelId,
): Promise<void> {
  await shell.invoke('settings:set', { voice: { localTtsModel: model } });
}
