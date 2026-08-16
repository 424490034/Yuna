import type { ModelCatalogItem } from '../../../../../../../features/openclaw/apis/model';

export interface AdapterModel {
  id: string;
  name: string;
  providerId: string;
  // info 模型类型（text/embedding/rerank/image 等，网关目录透传）
  modelType?: string;
  supportsVision?: boolean;
  supportsAudio?: boolean;
  supportsVideo?: boolean;
  supportsFastMode?: boolean;
  supportsWebSearch?: boolean;
  reasoning?: {
    effortOptions?: readonly string[];
    defaultEffort?: string;
  };
}

export interface AdapterProvider {
  id: string;
  name: string;
}

export interface AdapterKnowledgeBase {
  id: string;
  name: string;
}

export type ReasoningEffortOption = 'default' | 'none' | 'auto' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface AssistantSettings {
  name?: string;
  modelId?: string;
  [key: string]: unknown;
}

export function toModel(item: ModelCatalogItem): AdapterModel {
  return {
    id: item.id,
    name: item.name ?? item.id,
    providerId: item.provider ?? '',
    modelType: item.type,
    supportsVision: item.supportsImage ?? false,
    // info 支持推理时声明默认推理强度档位（供推理强度控件/归并使用）
    ...(item.supportsReasoning
      ? {
          reasoning: {
            effortOptions: [
              'none',
              'minimal',
              'low',
              'medium',
              'high',
            ] as const,
          },
        }
      : {}),
  };
}

export function toProvider(item: { id: string; name: string }): AdapterProvider {
  return {
    id: item.id,
    name: item.name,
  };
}

export function toKnowledgeBase(item: { id: number; name: string }): AdapterKnowledgeBase {
  return {
    id: String(item.id),
    name: item.name,
  };
}