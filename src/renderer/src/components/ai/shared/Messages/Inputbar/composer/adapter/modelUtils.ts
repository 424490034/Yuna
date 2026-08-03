import { type AdapterModel, type ReasoningEffortOption } from './types';

export function canModelUseAssistantWebSearch(model: AdapterModel | undefined): boolean {
  return model?.providerId === 'openai';
}

export function isGPT5SeriesReasoningModel(_model: AdapterModel | undefined): boolean {
  return false;
}

export function isOpenAIWebSearchModel(_model: AdapterModel | undefined): boolean {
  return false;
}

export function resolveReasoningEffortForModel(_model: AdapterModel | undefined, _effort: string): ReasoningEffortOption | undefined {
  return _effort as ReasoningEffortOption;
}

export function canEditAssistantMessageParts(_parts: unknown[]): boolean {
  return true;
}

export function getKnowledgeBaseIdsFromParts(parts: unknown[]): string[] {
  return parts
    .filter((p) => (p as Record<string, unknown>)?.type === 'knowledge_scope' || (p as Record<string, unknown>)?.attrs)
    .flatMap((p) => {
      const attrs = (p as Record<string, unknown>)?.attrs as Record<string, unknown> | undefined;
      return (attrs?.knowledgeBaseIds as string[]) ?? [(attrs?.knowledgeBaseId as string)].filter(Boolean);
    });
}