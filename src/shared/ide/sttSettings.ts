// info IDE 语音输入设置契约（通用面板持久化域：stt）
// info 主进程与渲染层共用本文件，避免两侧形状漂移

import {
  DEFAULT_STT_SUBMIT_TRIGGER,
  normalizeSttSubmitTrigger,
  type SttSubmitTrigger,
} from './sttSubmitTrigger';

/** 语音识别语言：auto=自动检测，zh=中文，en=英文 */
export type SttLanguage = 'auto' | 'zh' | 'en';

/** 语音输入设置 */
export interface SttSettings {
  /** 是否启用语音输入 */
  enabled: boolean;
  /** 识别语言 */
  language: SttLanguage;
  /** 转写提交策略 */
  submitTrigger: SttSubmitTrigger;
}

/** 语音输入设置默认值（默认关闭，不影响既有使用） */
export const DEFAULT_STT_SETTINGS: SttSettings = {
  enabled: false,
  language: 'auto',
  submitTrigger: DEFAULT_STT_SUBMIT_TRIGGER,
};

/** 可选的识别语言 */
export const STT_LANGUAGES: readonly SttLanguage[] = ['auto', 'zh', 'en'];

/** 归一化识别语言：非法值回落自动检测 */
export function normalizeSttLanguage(raw: unknown): SttLanguage {
  return raw === 'zh' || raw === 'en' ? raw : 'auto';
}

/** 归一化语音输入设置：非法字段回落默认值 */
export function normalizeSttSettings(raw?: unknown): SttSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_STT_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    enabled: obj.enabled === true,
    language: normalizeSttLanguage(obj.language),
    submitTrigger: normalizeSttSubmitTrigger(obj.submitTrigger),
  };
}

/** 解析转写接口的 language 字段：自动检测不传，其余返回 ISO-639-1 语言码 */
export function resolveSttLanguageCode(language: SttLanguage): string | undefined {
  return language === 'auto' ? undefined : language;
}

export {
  STT_SUBMIT_TRIGGER_VALUES,
  type SttSubmitTrigger,
} from './sttSubmitTrigger';
