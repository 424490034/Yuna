/**
 * 本地模型窗口翻译 hook：优先使用宿主 I18nProvider，缺少 Provider 时回落到中文默认翻译。
 */
import { defaultT, useI18nOptional, type TFunction } from '../../../../../agent-chat/src/i18n';

// 读取本地模型窗口翻译函数（订阅宿主语言上下文，语言切换后自动刷新）
export function useLocalLlmT(): TFunction {
  const context = useI18nOptional();
  return context?.t ?? defaultT;
}
