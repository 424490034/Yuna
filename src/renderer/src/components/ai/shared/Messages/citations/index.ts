// info citations 模块 barrel export

export { normalizeCitations, deduplicateCitations, normalizeAndDeduplicate } from './citationNormalizer';
export { CitationsPanel } from './CitationsPanel';
export { CitationTooltip } from './CitationTooltip';
export type {
  CitationSourceType,
  NormalizedCitation,
  CitationGroup,
  CitationsPanelProps,
  CitationTooltipProps,
} from './types';