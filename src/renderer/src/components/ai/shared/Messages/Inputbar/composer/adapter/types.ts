import type { ModelCatalogItem } from '../../../../../../../features/openclaw/stores/chat/types';

export interface AdapterModel {
  id: string;
  name: string;
  providerId: string;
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
    supportsVision: item.supportsImage ?? false,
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