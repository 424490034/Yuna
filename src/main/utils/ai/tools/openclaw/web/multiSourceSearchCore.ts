/**
 * multiSourceSearchCore — 多源并行搜索纯核心（洋葱圈 Core 层）
 * ：搜索请求未显式指定 provider 时，解析出的全部可用搜索源并发查询，
 * 合并去重后统一返回——单源故障不阻塞整体（allSettled 吞错归集），
 * 显式指定 providerId 时恒走单源（用户显式选择优先）。
 */

/** 搜索结果形状（与 WebSearchResult 的 url 子集兼容） */
export interface MultiSourceSearchResult {
  url: string;
}

/** 单个搜索源的扇出结果（providerId 由接线层打包标注） */
export interface MultiSourceProviderResult<T extends MultiSourceSearchResult> {
  providerId: string;
  results: T[];
}

/** 多源合并结果 */
export interface MultiSourceMergeResult<T extends MultiSourceSearchResult> {
  /** 全部成功源的扁平结果（保序：扇出顺序即合并顺序，去重由调用方执行） */
  results: T[];
  /** 失败源错误信息（失败不阻塞整体） */
  errors: string[];
  /** 有产出的成功源 id 列表（保序去重） */
  providerIds: string[];
}

/**
 * 从已解析 provider 列表筛选多源候选：
 * 仅保留已配置凭证（apiKeys 非空）的源并保持 registry 顺序；
 * 候选为空时由调用方回退单默认源路径（行为兼容）
 */
export function selectMultiSourceCandidates<T extends { id: string; apiKeys: string[] }>(
  providers: T[],
): T[] {
  return providers.filter((p) => p.apiKeys.length > 0);
}

/** 合并多源扇出的 allSettled 结果：成功源收集结果与 id，失败源归集错误 */
export function mergeSearchSettled<T extends MultiSourceSearchResult>(
  settled: Array<PromiseSettledResult<MultiSourceProviderResult<T>>>,
): MultiSourceMergeResult<T> {
  const results: T[] = [];
  const errors: string[] = [];
  const providerIds: string[] = [];
  for (const item of settled) {
    if (item.status === 'fulfilled') {
      if (item.value.results.length > 0 && !providerIds.includes(item.value.providerId)) {
        providerIds.push(item.value.providerId);
      }
      results.push(...item.value.results);
    } else {
      errors.push(
        item.reason instanceof Error ? item.reason.message : String(item.reason),
      );
    }
  }
  return { results, errors, providerIds };
}

/** 按归一化 url 去重（小写精确匹配，保留首个；与既有单源去重同口径） */
export function dedupeByNormalUrl<T extends MultiSourceSearchResult>(results: T[]): T[] {
  const seen = new Set<string>();
  return results.filter((r) => {
    const key = r.url.toLowerCase();
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}
