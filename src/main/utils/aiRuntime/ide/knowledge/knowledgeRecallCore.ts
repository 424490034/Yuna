/**
 * knowledgeRecallCore — 知识库召回匹配、分数归一与命中筛选纯函数层
 *
 * 职责：挂载库元数据匹配打分、候选检索分归一（relevance/ranking 量纲统一）、
 * 自动召回命中阈值过滤、去重、稳定排序与条数截断。
 */
import {
  KNOWLEDGE_RECALL_DEFAULTS,
  type AutoRecallCandidate,
  type KnowledgeBaseMatch,
  type KnowledgeCatalogMount,
  type RecallScoreInput,
  type ScoredRecallCandidate,
} from './knowledgeRecallSettingsCore';

// info 将文本归一为匹配用小写形式
function normalizeMatchText(value: string): string {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase('zh-CN')
    .replace(/\s+/gu, ' ')
    .trim();
}

/**
 * 切分查询匹配单元：字母数字 token + 中文二元组
 * @param normalizedQuery 已归一查询
 * @returns 去重后的匹配单元
 */
function queryUnits(normalizedQuery: string): string[] {
  // info 收集 token 与中文二元组
  const units = new Set<string>();
  for (const token of normalizedQuery.split(/[^\p{L}\p{N}_.+#/-]+/u).filter(Boolean)) {
    if (token.length >= 2) {
      units.add(token);
    }
    // info 中文按相邻二字补充匹配单元
    if (/\p{Script=Han}/u.test(token)) {
      const characters = Array.from(token);
      for (let index = 0; index < characters.length - 1; index += 1) {
        units.add(`${characters[index]}${characters[index + 1]}`);
      }
    }
  }
  return [...units].slice(0, 64);
}

// info 单库匹配打分
function scoreOneMountedBase(
  mount: KnowledgeCatalogMount,
  normalizedQuery: string,
  units: string[],
): KnowledgeBaseMatch | undefined {
  // info 字段权重：名称 > 描述
  const fields: Array<[string, string, number]> = [
    ['name', mount.name, 5],
    ['description', mount.description, 3],
  ];
  // info 累计得分与命中字段
  let score = 0;
  const matchedBy = new Set<string>();
  for (const [label, raw, weight] of fields) {
    const field = normalizeMatchText(raw);
    if (!field) {
      continue;
    }
    // info 整句包含给高权重
    if (normalizedQuery.length >= 2 && field.includes(normalizedQuery)) {
      score += weight * 4;
      matchedBy.add(label);
    }
    // info 单元命中按比例加分
    let unitHits = 0;
    for (const unit of units) {
      if (field.includes(unit)) {
        unitHits += 1;
      }
    }
    if (unitHits > 0) {
      score += (weight * unitHits) / Math.max(1, units.length);
      matchedBy.add(label);
    }
  }
  // info 描述为空的通用库低分兜底（保证可被发现）
  if (score === 0 && mount.description.trim().length === 0) {
    return { mount, score: 0.15, matchedBy: ['general-purpose'] };
  }
  return score === 0 ? undefined : { mount, score, matchedBy: [...matchedBy] };
}

/**
 * 按查询匹配已挂载知识库（仅元数据，不读正文）
 * @param query 当前信息需求
 * @param mounts 候选挂载库
 * @param limit 返回条数上限（1–10，默认 5）
 * @returns 按分数降序的匹配结果
 */
export function scoreMountedBases(
  query: string,
  mounts: readonly KnowledgeCatalogMount[],
  limit = 5,
): KnowledgeBaseMatch[] {
  // info 归一查询与匹配单元
  const normalizedQuery = normalizeMatchText(query);
  const units = queryUnits(normalizedQuery);
  // info 条数边界钳制
  const boundedLimit = Math.max(1, Math.min(Number.isFinite(limit) ? Math.trunc(limit) : 5, 10));
  // info 逐库打分、过滤无匹配项、排序并截断
  return mounts
    .map((mount) => scoreOneMountedBase(mount, normalizedQuery, units))
    .filter((match): match is KnowledgeBaseMatch => match !== undefined)
    .sort(
      (left, right) =>
        right.score - left.score ||
        left.mount.name.localeCompare(right.mount.name, 'zh-CN'),
    )
    .slice(0, boundedLimit);
}

/**
 * 将候选检索分归一为 0–1 相关性
 * @param hits 候选命中
 * @returns 与入参等长的归一结果
 */
export function normalizeRecallScores<T extends RecallScoreInput>(
  hits: readonly T[],
): Array<ScoredRecallCandidate<T>> {
  // info ranking 类以本批最大值做分母
  let maxRanking = 0;
  for (const hit of hits) {
    if (hit.scoreKind === 'ranking' && Number.isFinite(hit.score) && hit.score > maxRanking) {
      maxRanking = hit.score;
    }
  }
  // info 逐条归一：relevance 直接 clamp，ranking 按批内最大值
  return hits.map((hit) => {
    const raw = Number.isFinite(hit.score) ? hit.score : 0;
    let normalizedScore = 0;
    if (raw > 0) {
      if (hit.scoreKind === 'relevance') {
        normalizedScore = Math.min(1, raw);
      } else {
        normalizedScore = maxRanking > 0 ? Math.min(1, raw / maxRanking) : 0;
      }
    }
    return { hit, normalizedScore };
  });
}

/**
 * 自动召回命中筛选：阈值过滤、去重、稳定排序、截断条数
 * @param hits 原始候选
 * @param limit 最大条数（0 返回空）
 * @param minScore 最低归一相关性
 * @returns 归一后的命中列表
 */
export function selectAutoRecallHits<T extends AutoRecallCandidate>(
  hits: readonly T[],
  limit: number,
  minScore: number,
): Array<ScoredRecallCandidate<T>> {
  // info 条数为 0 或非法直接关闭
  if (!Number.isFinite(limit)) {
    return [];
  }
  const boundedLimit = Math.max(0, Math.min(Math.trunc(limit), 10));
  if (boundedLimit === 0) {
    return [];
  }
  // info 最低分边界
  const boundedMinScore = Number.isFinite(minScore)
    ? Math.min(1, Math.max(0, minScore))
    : KNOWLEDGE_RECALL_DEFAULTS.autoRecallMinScore;
  // info 去重保留同键最高分
  const unique = new Map<string, ScoredRecallCandidate<T>>();
  for (const scored of normalizeRecallScores(hits)) {
    if (!Number.isFinite(scored.hit.score) || scored.normalizedScore < boundedMinScore) {
      continue;
    }
    const key = `${scored.hit.baseId}:${scored.hit.itemId}:${scored.hit.chunkId}`;
    const existing = unique.get(key);
    if (existing === undefined || scored.normalizedScore > existing.normalizedScore) {
      unique.set(key, scored);
    }
  }
  // info 归一降序，同分按库/知识项/片段键升序保证稳定
  return [...unique.values()]
    .sort(
      (left, right) =>
        right.normalizedScore - left.normalizedScore ||
        left.hit.baseId - right.hit.baseId ||
        left.hit.itemId.localeCompare(right.hit.itemId) ||
        left.hit.chunkId.localeCompare(right.hit.chunkId),
    )
    .slice(0, boundedLimit);
}
