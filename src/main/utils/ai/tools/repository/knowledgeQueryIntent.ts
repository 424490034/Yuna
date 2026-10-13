/**
 * knowledgeQueryIntent — 查询意图检索偏置（洋葱圈纯函数）
 * 按查询词面判定意图类别（时间/事实/实体/偏好/流程），给出向量 / 关键词 / 重要性
 * 三路权重偏置；混合检索据此调整向量-关键词配比，避免固定权重对所有查询一视同仁。
 */

/** 意图类别 */
export type QueryIntentCategory =
  | 'temporal'
  | 'factual'
  | 'entity'
  | 'preference'
  | 'procedural'
  | 'general';

/** 三路权重偏置 */
export interface IntentWeights {
  readonly vecBias: number;
  readonly ftsBias: number;
  readonly importanceBias: number;
}

/** 意图判定结果 */
export interface QueryIntent {
  readonly category: QueryIntentCategory;
  readonly confidence: number;
  readonly signals: QueryIntentCategory[];
  readonly vecBias: number;
  readonly ftsBias: number;
  readonly importanceBias: number;
}

/** 意图模式组（类别 + 正则组；中英双语词面） */
const INTENT_PATTERNS: ReadonlyArray<
  readonly [QueryIntentCategory, readonly RegExp[]]
> = [
  [
    'temporal',
    [
      /\b(when|last|yesterday|today|tomorrow|ago|before|after|since|until|during|recently|lately)\b/,
      /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/,
      /\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/,
      /\b\d{4}-\d{2}-\d{2}\b/,
      /\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/,
      /\b(this|next|last)\s+(week|month|year|day)\b/,
      /\b\d+\s+(day|week|month|year|hour|minute)s?\s+(ago|from now|later|earlier)\b/,
      /(上次|最近|昨天|今天|明天|上周|下周|上个月|什么时候|何时|几天前|多久前)/,
    ],
  ],
  [
    'factual',
    [
      /\bwhat\s+is\b/,
      /\bwho\s+is\b/,
      /\bwhere\s+is\b/,
      /\b(definition|define|explain|meaning)\b/,
      /\bhow\s+(many|much|long|far)\b/,
      /(是什么|什么是|定义|含义|解释|多少|几位|几个)/,
    ],
  ],
  [
    'entity',
    [
      /\b(tell\s+me\s+about|what\s+do\s+you\s+know\s+about)\b/,
      /\b(about|regarding|concerning)\s+[a-z]+\b/,
      /(关于|介绍一下|相关的|涉及到)/,
    ],
  ],
  [
    'preference',
    [
      /\b(prefer|like|dislike|want|hate|love|enjoy|favorite|best|worst)\b/,
      /\b(should\s+i|would\s+you|do\s+you\s+recommend)\b/,
      /\b(choose|pick|select|option|choice|decide)\b/,
      /(偏好|更喜欢|推荐|建议选择|选哪个|倾向)/,
    ],
  ],
  [
    'procedural',
    [
      /\bhow\s+(to|do|can|should|would)\b/,
      /\b(step|process|procedure|workflow|guide|tutorial)\b/,
      /\b(setup|install|configure|build|deploy|run|execute|start|stop)\b/,
      /(如何|怎么|步骤|流程|教程|配置|安装|部署|运行|构建)/,
    ],
  ],
] as const;

/** 各意图类别的默认偏置（总权重归一后使用） */
export const INTENT_WEIGHTS: Record<QueryIntentCategory, IntentWeights> = {
  temporal: { vecBias: 0.6, ftsBias: 1.5, importanceBias: 0.8 },
  factual: { vecBias: 1.0, ftsBias: 1.2, importanceBias: 0.9 },
  entity: { vecBias: 1.1, ftsBias: 1.0, importanceBias: 1.3 },
  preference: { vecBias: 0.9, ftsBias: 0.8, importanceBias: 1.5 },
  procedural: { vecBias: 1.3, ftsBias: 0.9, importanceBias: 0.7 },
  general: { vecBias: 1.0, ftsBias: 1.0, importanceBias: 1.0 },
};

/** 判定查询意图（命中数越多置信度越高，最高 1.0） */
export function classifyIntent(query: string): QueryIntent {
  const queryLower = query.toLowerCase();
  let bestIntent: QueryIntentCategory = 'general';
  let bestScore = 0;
  const signals: QueryIntentCategory[] = [];
  for (const [category, patterns] of INTENT_PATTERNS) {
    let matches = 0;
    for (const pattern of patterns) {
      if (pattern.test(queryLower)) {
        matches += 1;
        signals.push(category);
      }
    }
    if (matches > 0) {
      const score = Math.min(0.3 + matches * 0.15, 1.0);
      if (score > bestScore) {
        bestScore = score;
        bestIntent = category;
      }
    }
  }
  const weights = INTENT_WEIGHTS[bestIntent];
  return {
    category: bestIntent,
    confidence: bestScore,
    signals,
    vecBias: weights.vecBias,
    ftsBias: weights.ftsBias,
    importanceBias: weights.importanceBias,
  };
}

/**
 * 按意图偏置调整三路权重并归一（返回三元组，和为 1；总量为 0 时原样返回）
 */
export function adjustWeights(
  baseVec = 0.5,
  baseFts = 0.3,
  baseImportance = 0.2,
  intent: QueryIntent | null = null,
): [number, number, number] {
  const resolved = intent ?? {
    category: 'general' as QueryIntentCategory,
    confidence: 0,
    signals: [] as QueryIntentCategory[],
    vecBias: 1.0,
    ftsBias: 1.0,
    importanceBias: 1.0,
  };
  let vecWeight = baseVec * resolved.vecBias;
  let ftsWeight = baseFts * resolved.ftsBias;
  let importanceWeight = baseImportance * resolved.importanceBias;
  const total = vecWeight + ftsWeight + importanceWeight;
  if (total > 0) {
    vecWeight /= total;
    ftsWeight /= total;
    importanceWeight /= total;
  }
  return [vecWeight, ftsWeight, importanceWeight];
}

/** 混合检索权重（向量 + 关键词，归一到 1） */
export interface HybridWeights {
  vecWeight: number;
  ftsWeight: number;
  intent: QueryIntent;
}

/**
 * 由基础 alpha（向量占比）与查询意图推导混合检索权重：
 * 意图偏置决定两路相对配比，基础 alpha 保留数据源侧的先验偏好
 */
export function resolveHybridWeights(query: string, baseAlpha: number): HybridWeights {
  const intent = classifyIntent(query);
  const clampedBase = Number.isFinite(baseAlpha)
    ? Math.min(1, Math.max(0, baseAlpha))
    : 0.7;
  const [vecWeight, ftsWeight] = adjustWeights(
    clampedBase,
    1 - clampedBase,
    0,
    intent,
  );
  return { vecWeight, ftsWeight, intent };
}

/**
 * 加权 RRF 融合：两路排名分按各自权重求和（排名倒数 / (k + rank)）
 * 返回 chunkId → 融合分（分值为排名口径，量级与等权 RRF 一致）
 */
export function weightedRrfScores<T extends { chunk: { id: string } }>(
  vectorResults: readonly T[],
  keywordResults: readonly T[],
  weights: { vecWeight: number; ftsWeight: number },
  k = 60,
): Map<string, number> {
  const scores = new Map<string, number>();
  vectorResults.forEach((result, index) => {
    const prev = scores.get(result.chunk.id) ?? 0;
    scores.set(
      result.chunk.id,
      prev + weights.vecWeight / (k + index + 1),
    );
  });
  keywordResults.forEach((result, index) => {
    const prev = scores.get(result.chunk.id) ?? 0;
    scores.set(
      result.chunk.id,
      prev + weights.ftsWeight / (k + index + 1),
    );
  });
  return scores;
}
