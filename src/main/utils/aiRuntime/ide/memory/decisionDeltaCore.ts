/**
 * decisionDeltaCore — 决策 delta 记忆（洋葱圈纯函数）
 * 每轮后台抽取架构/产品/风格等决策增量；evidence 必须是当轮 prompt 的字面子串方可入库，
 * 防止模型臆造；合并时「全空拒覆盖」并去重，避免清空既有决策文档。
 */

/** 决策 delta 类型 */
export const DECISION_DELTA_KINDS = [
  'architecture_decision',
  'product_decision',
  'style_decision',
  'constraint',
  'rejected_approach',
  'correction',
] as const;

/** 决策 delta 类型 */
export type DecisionDeltaKind = (typeof DECISION_DELTA_KINDS)[number];

/** 决策 delta 来源 */
export const DECISION_DELTA_SOURCES = [
  'explicit_user',
  'contextual_resolution',
] as const;

/** 决策 delta 来源 */
export type DecisionDeltaSource = (typeof DECISION_DELTA_SOURCES)[number];

/** 决策摩擦度（决定该决策在合并文档中的保留强度） */
export interface DecisionFriction {
  /** 是否为纠正型（用户否定过先前做法） */
  corrective: boolean;
  /** 是否已收敛 */
  resolved: boolean;
  /** 摩擦强度 */
  level: 'low' | 'medium' | 'high';
}

/** 决策 delta 记录（v=1 结构版本） */
export interface DecisionDelta {
  v: 1;
  kind: DecisionDeltaKind;
  statement: string;
  rejectedAlternative?: string;
  rationale?: string;
  source: DecisionDeltaSource;
  /** 必须是当轮 prompt 字面子串 */
  evidence: string;
  friction: DecisionFriction;
  sessionId: string;
  ts: number;
  /** 发布序（写入 outbox 时分配，旧文件无此字段） */
  sequence?: number;
}

/** 证据探针最短长度（过短字面片段无判别力） */
export const MIN_EVIDENCE_CHARS = 8;

/** 决策文档行数上限（超出按最新优先裁剪） */
export const DECISION_DOC_MAX_LINES = 400;

/** 摩擦度解析（非法返回 undefined） */
export function parseFriction(value: unknown): DecisionFriction | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }
  const raw = value as Record<string, unknown>;
  if (typeof raw.corrective !== 'boolean' || typeof raw.resolved !== 'boolean') {
    return undefined;
  }
  const level = raw.level;
  if (level !== 'low' && level !== 'medium' && level !== 'high') {
    return undefined;
  }
  return { corrective: raw.corrective, resolved: raw.resolved, level };
}

/**
 * 证据探针：在候选正文中寻找当轮 prompt 的字面最长片段（≥8 字符）
 * 找不到任意字面重合即视为无据（返回 null）
 */
export function probeEvidence(
  statement: string,
  content: string,
  prompt: string,
): string | null {
  if (!prompt) {
    return null;
  }
  const segments: string[] = [statement, ...content.split(/[\n。；;！？!?]+/)];
  let best: string | null = null;
  for (const segment of segments) {
    const trimmed = segment.trim();
    if (trimmed.length < MIN_EVIDENCE_CHARS || trimmed.length <= (best?.length ?? 0)) {
      continue;
    }
    if (prompt.includes(trimmed)) {
      best = trimmed;
    }
  }
  // info 整段未命中时退化为字符窗口扫描，仍要求字面重合
  if (!best && prompt.length >= MIN_EVIDENCE_CHARS && statement.length >= MIN_EVIDENCE_CHARS) {
    for (let size = Math.min(60, statement.length); size >= MIN_EVIDENCE_CHARS; size -= 8) {
      for (let start = 0; start + size <= statement.length; start += 4) {
        const window = statement.slice(start, start + size).trim();
        if (window.length >= MIN_EVIDENCE_CHARS && prompt.includes(window)) {
          return window;
        }
      }
    }
  }
  return best;
}

/**
 * 决策 delta 准入：结构校验 + evidence 字面子串校验
 * 任一项不满足返回 undefined（调用方丢弃该候选）
 */
export function admitDecisionDelta(
  candidate: unknown,
  currentPrompt: string,
  sessionId: string,
  now: number = Date.now(),
): DecisionDelta | undefined {
  if (!candidate || typeof candidate !== 'object') {
    return undefined;
  }
  const raw = candidate as Record<string, unknown>;
  if (typeof raw.statement !== 'string' || !raw.statement.trim()) {
    return undefined;
  }
  if (
    typeof raw.evidence !== 'string' ||
    !raw.evidence ||
    !currentPrompt.includes(raw.evidence)
  ) {
    return undefined;
  }
  if (
    typeof raw.kind !== 'string' ||
    !(DECISION_DELTA_KINDS as readonly string[]).includes(raw.kind)
  ) {
    return undefined;
  }
  if (
    typeof raw.source !== 'string' ||
    !(DECISION_DELTA_SOURCES as readonly string[]).includes(raw.source)
  ) {
    return undefined;
  }
  const friction = parseFriction(raw.friction);
  if (!friction) {
    return undefined;
  }
  return {
    v: 1,
    kind: raw.kind as DecisionDeltaKind,
    statement: raw.statement.trim(),
    ...(typeof raw.rejectedAlternative === 'string' && raw.rejectedAlternative.trim()
      ? { rejectedAlternative: raw.rejectedAlternative.trim() }
      : {}),
    ...(typeof raw.rationale === 'string' && raw.rationale.trim()
      ? { rationale: raw.rationale.trim() }
      : {}),
    source: raw.source as DecisionDeltaSource,
    evidence: raw.evidence,
    friction,
    sessionId,
    ts: now,
  };
}

/** 记忆类型 → 决策 delta 类型（抽取笔记归类到决策文档时的映射） */
export function decisionKindFromMemoryType(type: string): DecisionDeltaKind {
  switch (type) {
    case 'feedback':
      return 'correction';
    case 'reference':
      return 'constraint';
    case 'session':
      return 'rejected_approach';
    default:
      return 'architecture_decision';
  }
}

/** 渲染单条决策 delta 为 markdown 列表行 */
export function renderDecisionDelta(delta: DecisionDelta): string {
  const parts = [`- [${delta.kind}] ${delta.statement}`];
  if (delta.rejectedAlternative) {
    parts.push(`（否决方案：${delta.rejectedAlternative}）`);
  }
  if (delta.rationale) {
    parts.push(`（理由：${delta.rationale}）`);
  }
  parts.push(`— ${delta.source}/${delta.friction.level} @${new Date(delta.ts).toISOString()}`);
  return parts.join(' ');
}

/** 决策文档合并入参 */
export interface MergeDecisionInput {
  /** 现有决策文档全文 */
  current: string;
  /** 待合并的决策 delta */
  deltas: readonly DecisionDelta[];
  /** 行数上限 */
  maxLines?: number;
}

/** 决策文档合并结果 */
export interface MergeDecisionResult {
  /** 合并后全文 */
  content: string;
  /** 新增行数 */
  added: number;
  /** 新内容全空且现有文档非空时拒绝覆盖 */
  refusedAllEmpty: boolean;
}

/**
 * 决策文档合并：按 statement 去重后追加，超出 maxLines 按最新优先裁剪；
 * 新内容全空且现有文档非空时拒绝覆盖（返回原文，避免误清空）
 */
export function mergeDecisionDocument(input: MergeDecisionInput): MergeDecisionResult {
  const maxLines = input.maxLines ?? DECISION_DOC_MAX_LINES;
  const currentLines = input.current.split('\n');
  const knownStatements = new Set(
    currentLines.map((line) => /^- \[[^\]]+\] (.+?)(?:（否决方案|（理由|—|$)/.exec(line)?.[1]?.trim()),
  );
  const incoming: string[] = [];
  for (const delta of input.deltas) {
    if (knownStatements.has(delta.statement)) {
      continue;
    }
    knownStatements.add(delta.statement);
    incoming.push(renderDecisionDelta(delta));
  }
  if (incoming.length === 0) {
    const bodyEmpty = input.current.replace(/^---[\s\S]*?\n---/, '').trim().length === 0;
    return { content: input.current, added: 0, refusedAllEmpty: bodyEmpty };
  }
  const merged = [...currentLines.filter((line) => line.trim().length > 0), ...incoming];
  // info 裁剪按最新优先：保留头部 frontmatter（若有）与末尾 maxLines 行
  const headEnd = input.current.startsWith('---')
    ? input.current.split('\n').findIndex((line, index) => index > 0 && line.trim() === '---') + 1
    : 0;
  const head = headEnd > 0 ? merged.slice(0, headEnd) : [];
  const tail = merged.slice(head.length);
  const trimmed = tail.length > maxLines ? tail.slice(tail.length - maxLines) : tail;
  return {
    content: `${[...head, ...trimmed].join('\n')}\n`,
    added: incoming.length,
    refusedAllEmpty: false,
  };
}
