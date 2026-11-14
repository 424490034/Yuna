/**
 * 思考签名生命周期核心
 *
 * 口径：
 * - 采集：只接收非空签名，记录轮次、顺序、签发模型与来源类别；
 * - 存储：同轮同来源后到覆盖先到，异轮互不影响；
 * - 回放：按目标顺序取对应轮次签名；缺失/跨模型/能力位关闭时降级为无签名块，
 *   保留正文、不抛错；
 * - 日志：只输出类别与签发模型，签名值永不进入日志。
 */

import type { GeminiSignatureNamespace } from './geminiSignatureFieldCore';

export {
  buildGeminiExtraContentSignature,
  buildGeminiMessageSignatureField,
  readGeminiExtraContentSignature,
  readGeminiMessageSignature,
} from './geminiSignatureFieldCore';
export type {
  GeminiMessageSignatureField,
  GeminiSignatureNamespace,
} from './geminiSignatureFieldCore';

/** 签名来源类别 */
export type ThinkingSignatureKind =
  | 'anthropic-signature'
  | 'gemini-thought-signature'
  | 'gemini-extra-content'
  | 'gemini-message-signature';

/** 签名记录 */
export interface ThinkingSignatureRecord {
  /** 轮次标识（同一 assistant 轮共享） */
  turnId: string;
  /** 同轮内回放顺序（升序） */
  order: number;
  /** 来源类别 */
  kind: ThinkingSignatureKind;
  /** 不透明签名值（禁止写日志） */
  signature: string;
  /** 签发模型 id */
  modelId: string;
  /** 原始 wire 字段名 */
  field?: string;
  /** extra_content 命名空间 */
  namespace?: GeminiSignatureNamespace;
  /** 关联工具调用 id */
  toolCallId?: string;
}

/** 采集来源 */
export interface ThinkingSignatureSource {
  kind: ThinkingSignatureKind;
  signature?: string;
  order?: number;
  field?: string;
  namespace?: GeminiSignatureNamespace;
  toolCallId?: string;
}

/** 采集参数 */
export interface CollectThinkingSignaturesParams {
  turnId: string;
  modelId: string;
  sources: readonly ThinkingSignatureSource[];
}

/** 校验结论 */
export interface ThinkingSignatureValidation {
  valid: boolean;
  reason?: 'missing' | 'model-mismatch';
}

/** 回放目标块 */
export interface ThinkingSignatureTarget {
  turnId: string;
  order: number;
  text?: string;
  kind?: ThinkingSignatureKind;
}

/** 回放参数 */
export interface PlanThinkingSignatureReplayParams {
  records: readonly ThinkingSignatureRecord[];
  targets: readonly ThinkingSignatureTarget[];
  currentModelId: string;
  /** 能力位关闭 base64 签名回放 */
  base64Skip?: boolean;
}

/** 回放块 */
export interface ReplayedThinkingBlock extends ThinkingSignatureTarget {
  signature?: string;
  degraded: boolean;
  degradeReason?: 'missing' | 'model-mismatch' | 'signature-skipped';
}

/** 回放结论 */
export interface ThinkingSignatureReplayResult {
  blocks: ReplayedThinkingBlock[];
  replayedCount: number;
  degradedCount: number;
}

/** 采集签名（空签名跳过） */
export function collectThinkingSignatures(
  params: CollectThinkingSignaturesParams,
): ThinkingSignatureRecord[] {
  const records: ThinkingSignatureRecord[] = [];
  let sequence = 0;
  for (const source of params.sources) {
    const signature = typeof source.signature === 'string' ? source.signature : '';
    if (signature.length === 0) continue;
    records.push({
      turnId: params.turnId,
      order: source.order ?? sequence,
      kind: source.kind,
      signature,
      modelId: params.modelId,
      ...(source.field ? { field: source.field } : {}),
      ...(source.namespace ? { namespace: source.namespace } : {}),
      ...(source.toolCallId ? { toolCallId: source.toolCallId } : {}),
    });
    sequence += 1;
  }
  return records;
}

/** 记录去重键（同轮同来源同命名空间同工具调用） */
function recordKey(record: ThinkingSignatureRecord): string {
  return [record.turnId, record.kind, record.field ?? '', record.namespace ?? '', record.toolCallId ?? ''].join(
    '\u0000',
  );
}

/** 合并签名记录（后到覆盖先到，按轮次与顺序稳定排序） */
export function mergeThinkingSignatures(
  existing: readonly ThinkingSignatureRecord[],
  incoming: readonly ThinkingSignatureRecord[],
): ThinkingSignatureRecord[] {
  const merged = new Map<string, ThinkingSignatureRecord>();
  for (const record of [...existing, ...incoming]) {
    merged.set(recordKey(record), { ...record });
  }
  return [...merged.values()].sort((left, right) =>
    left.turnId === right.turnId ? left.order - right.order : left.turnId.localeCompare(right.turnId),
  );
}

/** 校验签名可用性（存在性 + 签发模型一致性） */
export function validateThinkingSignature(
  record: ThinkingSignatureRecord,
  currentModelId: string,
): ThinkingSignatureValidation {
  if (record.signature.length === 0) {
    return { valid: false, reason: 'missing' };
  }
  if (record.modelId !== currentModelId) {
    return { valid: false, reason: 'model-mismatch' };
  }
  return { valid: true };
}

/** 按轮次与顺序建立回放索引 */
function indexRecords(
  records: readonly ThinkingSignatureRecord[],
): Map<string, ThinkingSignatureRecord[]> {
  const index = new Map<string, ThinkingSignatureRecord[]>();
  for (const record of records) {
    const key = `${record.turnId}\u0000${record.order}`;
    const bucket = index.get(key);
    if (bucket) bucket.push(record);
    else index.set(key, [record]);
  }
  return index;
}

/** 为目标块挑选签名记录（优先匹配指定类别） */
function pickRecord(
  bucket: ThinkingSignatureRecord[] | undefined,
  kind?: ThinkingSignatureKind,
): ThinkingSignatureRecord | undefined {
  if (!bucket || bucket.length === 0) return undefined;
  if (!kind) return bucket[0];
  return bucket.find((record) => record.kind === kind) ?? undefined;
}

/**
 * 规划思考签名回放
 *
 * @param params 记录、目标与当前模型
 * @returns 按目标顺序排列的回放块（失败降级而非报错）
 */
export function planThinkingSignatureReplay(
  params: PlanThinkingSignatureReplayParams,
): ThinkingSignatureReplayResult {
  const index = indexRecords(params.records);
  const blocks: ReplayedThinkingBlock[] = [];
  let replayedCount = 0;
  let degradedCount = 0;

  for (const target of params.targets) {
    const record = pickRecord(index.get(`${target.turnId}\u0000${target.order}`), target.kind);
    if (!record) {
      degradedCount += 1;
      blocks.push({ ...target, degraded: true, degradeReason: 'missing' });
      continue;
    }
    if (params.base64Skip === true) {
      degradedCount += 1;
      blocks.push({ ...target, degraded: true, degradeReason: 'signature-skipped' });
      continue;
    }
    const validation = validateThinkingSignature(record, params.currentModelId);
    if (!validation.valid) {
      degradedCount += 1;
      blocks.push({ ...target, degraded: true, degradeReason: validation.reason });
      continue;
    }
    replayedCount += 1;
    blocks.push({ ...target, signature: record.signature, degraded: false });
  }

  return { blocks, replayedCount, degradedCount };
}

/** 日志安全描述（只含类别与签发模型，不含签名值） */
export function describeThinkingSignatureForLog(record: ThinkingSignatureRecord): string {
  return `${record.kind} model=${record.modelId} field=${record.field ?? '-'}`;
}
