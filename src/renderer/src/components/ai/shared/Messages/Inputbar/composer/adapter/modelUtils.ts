// info 模型能力判断与推理强度归并工具

import { type AdapterModel, type ReasoningEffortOption } from './types';

// info 推理强度档位顺序（就近取档使用）
const EFFORT_ORDER: readonly ReasoningEffortOption[] = [
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
  'auto',
];

// info 助手网络搜索能力判断（OpenAI 提供方模型默认支持，其余提供方不支持）
export function canModelUseAssistantWebSearch(
  model: AdapterModel | undefined,
): boolean {
  return model?.providerId === 'openai';
}

// info GPT-5 基础系列（非 5.1/5.2 子版本）推理模型判断
export function isGPT5SeriesReasoningModel(
  model: AdapterModel | undefined,
): boolean {
  if (!model) return false;
  return (
    /gpt-5(?!\.\d)/.test(model.id.toLowerCase()) && model.reasoning != null
  );
}

// info OpenAI 网络搜索模型判断（openai 提供方 + 支持搜索能力的模型）
export function isOpenAIWebSearchModel(
  model: AdapterModel | undefined,
): boolean {
  if (!model) return false;
  if (model.providerId !== 'openai') return false;
  if (model.supportsWebSearch === true) return true;
  const id = model.id.toLowerCase();
  return (
    id.includes('gpt-4o-search-preview') ||
    id.includes('gpt-4o-mini-search-preview')
  );
}

// info 将持久化的推理选择投影到模型支持的档位（无档位声明时透传原选择）
export function resolveReasoningEffortForModel(
  model: AdapterModel | undefined,
  effort: string,
): ReasoningEffortOption | undefined {
  const options = model?.reasoning?.effortOptions;
  if (!options?.length) return effort as ReasoningEffortOption;

  const target = effort as ReasoningEffortOption;
  if (options.includes(target)) return target;

  // info 就近取档：与 nearestThinkingOption 一致，取距离最近的档位（并列时取更高级档）
  const selectable = options.filter(
    (option) => option !== 'default',
  ) as ReasoningEffortOption[];
  if (selectable.length === 0) return undefined;

  const targetIndex = EFFORT_ORDER.indexOf(target);
  if (targetIndex === -1) return selectable[0];

  let best: ReasoningEffortOption | undefined;
  let bestIndex = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const option of selectable) {
    const index = EFFORT_ORDER.indexOf(option);
    if (index === -1) continue;
    const distance = Math.abs(index - targetIndex);
    if (
      distance < bestDistance ||
      (distance === bestDistance && index > bestIndex)
    ) {
      best = option;
      bestIndex = index;
      bestDistance = distance;
    }
  }
  return best ?? selectable[0];
}

// info 判断 assistant 消息部件是否可编辑
export function canEditAssistantMessageParts(parts: unknown[]): boolean {
  let hasText = false;
  let hasEditablePart = false;
  let hasFile = false;
  let editableRunEnded = false;

  for (const part of parts as Array<{ type?: string; text?: string }>) {
    // info 隐藏数据部件不参与可编辑性判断
    if (
      part?.type === 'data-translation' ||
      part?.type === 'data-knowledge-scope'
    ) {
      continue;
    }

    if (part?.type === 'text') {
      // info 文本出现在文件/不可编辑部件之后 → 无法完整回放编辑，判定不可编辑
      if (editableRunEnded || hasFile) return false;
      hasText ||= (part.text ?? '').trim().length > 0;
      hasEditablePart = true;
      continue;
    }

    if (part?.type === 'file' || part?.type === 'image') {
      if (editableRunEnded) return false;
      hasEditablePart = true;
      hasFile = true;
      continue;
    }

    // info 遇到工具调用等其他部件，标记可编辑区间结束
    if (hasEditablePart) editableRunEnded = true;
  }

  return hasText;
}

// info 从消息部件中提取最近一次有效的知识库作用域 ID（无作用域部件时返回 undefined）
export function getKnowledgeBaseIdsFromParts(
  parts: unknown[],
): string[] | undefined {
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    const part = parts[index] as
      { type?: string; data?: { baseIds?: unknown } } | null | undefined;
    if (!part || part.type !== 'data-knowledge-scope') continue;

    const baseIds = part.data?.baseIds;
    if (!Array.isArray(baseIds)) continue;

    const normalized = baseIds.filter(Boolean).map(String);
    if (normalized.length === 0) continue;
    return Array.from(new Set(normalized));
  }
  return undefined;
}
