/** 创建 DSH session 观察记录与引用计数投影的纯函数。 */
import type {
  DshSessionRetainFacet, DshSessionRetainInfo, DshSessionReferenceSource,
} from './dshSessionScopeTypes';

/** 一个引用令牌记录来源、连接面和计算面。 */
export interface DshReferenceToken {
  readonly source: DshSessionReferenceSource;
  readonly connection: boolean;
  readonly facets: readonly DshSessionRetainFacet[];
}

/** 无会话保留时复用的稳定空计数对象。 */
export const EMPTY_RETAIN_INFO: DshSessionRetainInfo = { referenceCount: 0, retainedBy: {} };

/** 聚合来源计数并生成官方 retainInfo 的最小对象。 */
export function createRetainInfo(tokens: ReadonlySet<DshReferenceToken>): DshSessionRetainInfo {
  if (tokens.size === 0) return EMPTY_RETAIN_INFO;
  const retainedBy: Record<string, number> = {};
  const facets: Record<string, number> = {};
  let connectionCount = 0;
  for (const token of tokens) {
    retainedBy[token.source] = (retainedBy[token.source] ?? 0) + 1;
    if (token.connection) connectionCount += 1;
    for (const facet of token.facets) facets[facet] = (facets[facet] ?? 0) + 1;
  }
  return {
    referenceCount: tokens.size,
    retainedBy,
    ...(Object.keys(facets).length === 0 ? {} : { retainedFacets: facets }),
    ...(connectionCount === 0 ? {} : { connectionCount }),
  };
}
