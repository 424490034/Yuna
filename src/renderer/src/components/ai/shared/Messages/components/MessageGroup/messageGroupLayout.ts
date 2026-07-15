// info 多模型组布局工具函数
// info 参照 cherry-studio 的 messageGroupLayout.ts
// info 判断多模型组状态、获取有效布局样式

import type { YuanUIMessage } from '../../../types/message';

// info 多模型组布局类型
export type MultiModelMessageStyle = 'fold' | 'vertical' | 'horizontal' | 'grid';

/** 使用宽布局的布局集合（horizontal/grid 需要更多空间） */
const WIDE_MULTI_MODEL_LAYOUTS = new Set<MultiModelMessageStyle>(['horizontal', 'grid']);

/**
 * 判断是否为多模型助手组。
 * 当同 siblingsGroupId 的消息 > 1 条且全部为 assistant 角色时返回 true。
 */
export function isAssistantMultiModelGroup(messages: YuanUIMessage[]): boolean {
  return messages.length > 1 && messages.every((m) => m.role === 'assistant');
}

/**
 * 获取有效的多模型布局样式。
 * 单条消息强制返回 'fold'，多条消息时返回用户配置或默认样式。
 */
export function getEffectiveMultiModelMessageStyle(
  messages: YuanUIMessage[],
  defaultStyle: MultiModelMessageStyle = 'fold',
): MultiModelMessageStyle {
  if (messages.length < 2) return 'fold';
  return defaultStyle;
}

/**
 * 是否使用宽布局。
 * 仅在多模型助手组且布局为 horizontal 或 grid 时返回 true。
 */
export function shouldUseWideLayout(
  messages: YuanUIMessage[],
  style: MultiModelMessageStyle,
): boolean {
  return isAssistantMultiModelGroup(messages) && WIDE_MULTI_MODEL_LAYOUTS.has(style);
}