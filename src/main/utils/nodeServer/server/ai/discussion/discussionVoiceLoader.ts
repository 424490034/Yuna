// info 语音讨论语音配置读取器：主进程 settings 存储 discussionVoice 域 → 归一化生效配置
// info 读写双方共用 shared 契约归一化函数，坏数据回落默认值不进引擎
import { StoreStorageKey } from '../../../../../consts';
import { getIdeYunaSettingsStore } from '../../../../aiRuntime/ide/chat/ideYunaSettingsStore';
import {
  normalizeDiscussionVoiceSettings,
  type DiscussionVoiceSettings,
} from '../../../../../../shared/ide/discussionVoiceSettings';

/**
 * 读取语音讨论语音生效配置（discussionVoice 域；读取失败回落默认值）
 */
export function loadDiscussionVoiceSettings(): DiscussionVoiceSettings {
  try {
    const stored = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore) as
      | Record<string, unknown>
      | undefined;
    return normalizeDiscussionVoiceSettings(stored?.discussionVoice);
  } catch {
    return normalizeDiscussionVoiceSettings(undefined);
  }
}
