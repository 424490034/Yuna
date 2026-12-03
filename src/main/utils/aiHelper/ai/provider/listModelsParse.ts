// info Provider 模型列表响应解析

import {
  hasDiscoveredModelMetadata,
  parseDiscoveredModelMetadata,
} from './discoveredModelMetadataCore';
import {
  extractDiscoveredReasoningLadder,
  type DiscoveredReasoningLadder,
} from './reasoningLadderCore';
import type { ApiProtocol, ModelListItem } from './listModelsTypes';

// info 解析单条模型的 reasoning 梯度（无梯度时不产生键）
function parseReasoningLadder(record: Record<string, unknown>): {
  reasoningLadder?: DiscoveredReasoningLadder;
} {
  const ladder = extractDiscoveredReasoningLadder({ record });
  return ladder !== undefined ? { reasoningLadder: ladder } : {};
}

// info 解析不同协议的原始响应，统一为 ModelListItem[]
// info rawResponse 为已解析的 JSON 对象
export function parseModelList(
  rawResponse: unknown,
  protocol: ApiProtocol,
): ModelListItem[] {
  // info 非对象输入直接返回空列表
  if (!rawResponse || typeof rawResponse !== 'object') {
    return [];
  }

  const response = rawResponse as Record<string, unknown>;

  switch (protocol) {
    case 'google-gemini': {
      // info Gemini 格式：{ models: [{ name, displayName, ... }] }
      const models = response.models;
      if (!Array.isArray(models)) {
        return [];
      }

      return models
        .map((item: unknown): ModelListItem | null => {
          if (!item || typeof item !== 'object') {
            return null;
          }

          const model = item as Record<string, unknown>;
          const rawName = typeof model.name === 'string' ? model.name : '';
          if (!rawName) {
            return null;
          }

          // info 去掉 "models/" 前缀作为 id
          const id = rawName.startsWith('models/')
            ? rawName.slice(7)
            : rawName;
          const displayName =
            typeof model.displayName === 'string' ? model.displayName : undefined;
          const metadata = parseDiscoveredModelMetadata(model);

          return {
            id,
            name: displayName || id,
            ...(hasDiscoveredModelMetadata(metadata) ? { metadata } : {}),
            ...parseReasoningLadder(model),
          };
        })
        .filter((m): m is ModelListItem => m !== null);
    }

    case 'anthropic-messages': {
      // info Anthropic 格式：{ data: [{ id, display_name, ... }] }
      const data = response.data;
      if (!Array.isArray(data)) {
        return [];
      }

      return data
        .map((item: unknown): ModelListItem | null => {
          if (!item || typeof item !== 'object') {
            return null;
          }

          const model = item as Record<string, unknown>;
          const id = typeof model.id === 'string' ? model.id : '';
          if (!id) {
            return null;
          }

          const displayName =
            typeof model.display_name === 'string'
              ? model.display_name
              : undefined;
          const metadata = parseDiscoveredModelMetadata(model);

          return {
            id,
            name: displayName || id,
            ...(hasDiscoveredModelMetadata(metadata) ? { metadata } : {}),
            ...parseReasoningLadder(model),
          };
        })
        .filter((m): m is ModelListItem => m !== null);
    }

    case 'openai-completions':
    case 'openai-responses':
    default: {
      // info OpenAI 格式：{ data: [{ id, name?, owned_by?, ... }] }
      const data = response.data;
      if (!Array.isArray(data)) {
        return [];
      }

      return data
        .map((item: unknown): ModelListItem | null => {
          if (!item || typeof item !== 'object') {
            return null;
          }

          const model = item as Record<string, unknown>;
          const id = typeof model.id === 'string' ? model.id : '';
          if (!id) {
            return null;
          }

          const name =
            typeof model.name === 'string' ? model.name : undefined;
          const metadata = parseDiscoveredModelMetadata(model);

          return {
            id,
            name,
            ...(hasDiscoveredModelMetadata(metadata) ? { metadata } : {}),
            ...parseReasoningLadder(model),
          };
        })
        .filter((m): m is ModelListItem => m !== null);
    }
  }
}
