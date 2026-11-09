/**
 * 语音合成引擎设置读写（本地模块 TTS 卡片 ↔ settings voice 域）
 *
 * 口径：选择 Edge 时写 ttsEngine='edge'；选择本地模型时写 ttsEngine='local' 并同步 localTtsModel。
 * 写入保留 voice 域其他字段（如 STT 设置），只覆盖 TTS 相关键。
 */

import { normalizeVoiceTtsSettings } from '../../../../../../../shared/ide/voiceTtsSettings';
import type { LocalTtsModelId } from '../../../../../../../shared/ide/localVoiceModels';

/** TTS 模型选择（本地模型或 Edge 在线） */
export type TtsModelChoice = LocalTtsModelId | 'edge';

/** 设置快照中与 voice 域相关的形状 */
type SettingsSnapshot = {
  voice?: unknown;
} & Record<string, unknown>;

/**
 * 读取当前 TTS 选择（Edge 优先，其次本地模型）
 * @param shell 渲染进程 shell
 * @returns TTS 模型选择
 */
export async function readTtsModelChoice(
  shell: NonNullable<Window['yunaShell']>,
): Promise<TtsModelChoice> {
  const snapshot = (await shell.invoke('settings:get')) as SettingsSnapshot | null;
  const voice = normalizeVoiceTtsSettings(snapshot?.voice);
  return voice.ttsEngine === 'edge' ? 'edge' : voice.localTtsModel;
}

/**
 * 持久化 TTS 选择并同步引擎
 * @param shell 渲染进程 shell
 * @param choice TTS 模型选择
 */
export async function persistTtsModelChoice(
  shell: NonNullable<Window['yunaShell']>,
  choice: TtsModelChoice,
): Promise<void> {
  const snapshot = (await shell.invoke('settings:get')) as SettingsSnapshot | null;
  /** 原始 voice 域（保留 STT 等非 TTS 字段） */
  const rawVoice =
    snapshot?.voice && typeof snapshot.voice === 'object' && !Array.isArray(snapshot.voice)
      ? (snapshot.voice as Record<string, unknown>)
      : {};
  /** 下一份 voice 域 */
  const nextVoice =
    choice === 'edge'
      ? { ...rawVoice, ttsEngine: 'edge' }
      : { ...rawVoice, ttsEngine: 'local', localTtsModel: choice };
  // info 只提交 voice 域补丁：settingsRpc 按域浅合并，避免把工作区覆盖层回写全局
  await shell.invoke('settings:set', { voice: nextVoice });
}
