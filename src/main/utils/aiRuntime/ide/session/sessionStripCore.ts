/**
 * 会话回放数据剥离核心（纯规划，无文件系统依赖）
 *
 * 口径：
 * - 只处理 assistant 消息记录里的 provider 回放态：思考签名、脱敏/加密思考密文、
 *   原生响应缓存与请求控制字段；
 * - 最新一轮（活动分支末条 assistant 及其后连续 tool 结果）逐字节保留，保证会话可续跑；
 * - 解析失败的行不参与判定，由调用方按原始字节保留；
 * - 配置缺省关闭，缺省干跑，只有显式开关才落盘。
 */

/** 会话记录行（含原始行号与字节长度） */
export interface SessionStripLine {
  /** 行号（0 为 header 行） */
  index: number;
  /** 解析后的记录（解析失败为 undefined） */
  record: unknown;
  /** 原始行字节长度 */
  byteLength: number;
}

/** 剥离分类计数 */
export interface SessionStripCounts {
  /** 思考/工具调用签名 */
  signature: number;
  /** 脱敏思考密文 */
  redacted: number;
  /** 加密思考密文 */
  encrypted: number;
  /** 原生响应缓存与请求控制字段 */
  controls: number;
}

/** 单条记录剥离结果 */
export interface StripRecordResult {
  /** 是否有字段被移除 */
  changed: boolean;
  /** 分类计数 */
  counts: SessionStripCounts;
}

/** 剥离计划 */
export interface SessionStripPlan {
  /** 需重写的行号集合 */
  stripLines: ReadonlySet<number>;
  /** 最新轮保护的行号集合 */
  keepLines: ReadonlySet<number>;
  /** 需要剥离的记录数 */
  records: number;
  /** 预计减少的字节数 */
  strippedBytes: number;
  /** 分类计数 */
  counts: SessionStripCounts;
}

/** 剥离配置 */
export interface SessionStripConfig {
  /** 是否启用 */
  enabled: boolean;
  /** 空闲天数阈值 */
  idleDays: number;
  /** 是否落盘（false 表示干跑） */
  apply: boolean;
}

/** 默认空闲天数 */
export const DEFAULT_SESSION_STRIP_IDLE_DAYS = 30;

/** 一天毫秒数 */
const DAY_MS = 24 * 60 * 60 * 1000;

/** 消息级回放态键（原生响应缓存与请求控制字段） */
const MESSAGE_REPLAY_KEYS = [
  'providerPayload',
  'requestControls',
  'inputTransformations',
  'nativeResponse',
  'rawResponse',
] as const;

/** 思考/工具块级签名键 */
const SIGNATURE_KEYS = ['signature', 'thinkingSignature', 'thoughtSignature'] as const;

/** 生成空计数 */
function emptyCounts(): SessionStripCounts {
  return { signature: 0, redacted: 0, encrypted: 0, controls: 0 };
}

/** 合并计数 */
function mergeCounts(target: SessionStripCounts, source: SessionStripCounts): void {
  target.signature += source.signature;
  target.redacted += source.redacted;
  target.encrypted += source.encrypted;
  target.controls += source.controls;
}

/** 判定普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 删除键集合，返回是否有键被移除 */
function dropKeys(
  target: Record<string, unknown>,
  keys: readonly string[],
  counts: SessionStripCounts,
  category: keyof SessionStripCounts,
): boolean {
  let dropped = false;
  for (const key of keys) {
    if (!Object.hasOwn(target, key)) {
      continue;
    }
    delete target[key];
    counts[category] += 1;
    dropped = true;
  }
  return dropped;
}

/** 取消息记录的消息体（兼容 kind/type 判别与顶层/嵌套 message 两种承载） */
function messageOf(record: unknown): Record<string, unknown> | undefined {
  if (!isRecord(record)) {
    return undefined;
  }
  const kind = record.kind ?? record.type;
  if (kind !== 'message') {
    return undefined;
  }
  if (isRecord(record.message)) {
    return record.message;
  }
  return typeof record.role === 'string' ? record : undefined;
}

/** 判定消息记录（任意角色） */
function isMessageRecord(record: unknown): boolean {
  return messageOf(record) !== undefined;
}

/** 判定 assistant 消息记录 */
export function isAssistantMessageRecord(record: unknown): boolean {
  return messageOf(record)?.role === 'assistant';
}

/** 判定 tool 结果消息记录 */
export function isToolResultMessageRecord(record: unknown): boolean {
  const role = messageOf(record)?.role;
  return role === 'tool' || role === 'toolResult';
}

/** 剥离 providerOptions 内的回放态（签名/密文/请求控制） */
function stripProviderOptions(options: Record<string, unknown>, counts: SessionStripCounts): boolean {
  let changed = false;
  const anthropic = options.anthropic;
  if (isRecord(anthropic)) {
    changed = dropKeys(anthropic, SIGNATURE_KEYS, counts, 'signature') || changed;
    changed = dropKeys(anthropic, ['redactedData'], counts, 'redacted') || changed;
    changed = dropKeys(anthropic, ['cacheControl'], counts, 'controls') || changed;
  }
  const google = options.google;
  if (isRecord(google)) {
    changed = dropKeys(google, ['thoughtSignature'], counts, 'signature') || changed;
  }
  const openai = options.openai;
  if (isRecord(openai)) {
    changed = dropKeys(openai, ['encrypted_content', 'itemId'], counts, 'encrypted') || changed;
  }
  // 签发模型标记依附签名，签名移除后无意义
  const yuna = options.yuna;
  if (isRecord(yuna)) {
    changed = dropKeys(yuna, ['issuingModel'], counts, 'signature') || changed;
  }
  return changed;
}

/** 剥离单个思考块的回放态（签名/脱敏密文/加密密文/签发模型） */
function stripReasoningBlock(block: Record<string, unknown>, counts: SessionStripCounts): boolean {
  let changed = false;
  changed = dropKeys(block, SIGNATURE_KEYS, counts, 'signature') || changed;
  changed = dropKeys(block, ['redactedData'], counts, 'redacted') || changed;
  changed = dropKeys(block, ['encrypted_content'], counts, 'encrypted') || changed;
  changed = dropKeys(block, ['itemId', 'model'], counts, 'signature') || changed;
  if (isRecord(block.providerOptions)) {
    changed = stripProviderOptions(block.providerOptions, counts) || changed;
  }
  return changed;
}

/** 剥离单个内容块的回放态（按块类型分派） */
function stripContentBlock(block: Record<string, unknown>, counts: SessionStripCounts): boolean {
  const type = block.type;
  if (type === 'thinking' || type === 'reasoning' || type === 'redactedThinking') {
    return stripReasoningBlock(block, counts);
  }
  let changed = false;
  if (type === 'tool-call' || type === 'toolCall') {
    changed = dropKeys(block, ['thoughtSignature'], counts, 'signature') || changed;
  }
  // 未知类型仍剥离明确的密文键，避免残留不可读载荷
  changed = dropKeys(block, ['redactedData'], counts, 'redacted') || changed;
  changed = dropKeys(block, ['encrypted_content'], counts, 'encrypted') || changed;
  changed = dropKeys(block, ['thinkingSignature', 'thoughtSignature'], counts, 'signature') || changed;
  if (isRecord(block.providerOptions)) {
    changed = stripProviderOptions(block.providerOptions, counts) || changed;
  }
  return changed;
}

/** 剥离内容块数组（redactedThinking 整块移除，其余逐字段剥离） */
function stripBlocks(blocks: unknown[], counts: SessionStripCounts): boolean {
  let changed = false;
  for (let index = blocks.length - 1; index >= 0; index -= 1) {
    const block = blocks[index];
    if (!isRecord(block)) {
      continue;
    }
    if (block.type === 'redactedThinking') {
      blocks.splice(index, 1);
      counts.redacted += 1;
      changed = true;
      continue;
    }
    if (stripContentBlock(block, counts)) {
      changed = true;
    }
  }
  return changed;
}

/** 剥离思考块数组（载荷 reasoning 段无 type 判别，统一按思考块处理） */
function stripReasoningBlocks(blocks: unknown[], counts: SessionStripCounts): boolean {
  let changed = false;
  for (const block of blocks) {
    if (isRecord(block) && stripReasoningBlock(block, counts)) {
      changed = true;
    }
  }
  return changed;
}

/** 判定字符串是否可能携带回放态（快路径，命中标记才解析） */
function mayCarryReplayState(content: string): boolean {
  return (
    content.includes('"reasoning"')
    || content.includes('"signature"')
    || content.includes('"redactedData"')
    || content.includes('"encrypted_content"')
    || content.includes('"providerOptions"')
  );
}

/** 剥离结构化助手载荷字符串（非结构化或解析失败返回 undefined 表示不改动） */
function stripEnvelopeContent(content: string, counts: SessionStripCounts): string | undefined {
  if (!mayCarryReplayState(content)) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(content) as unknown;
  } catch {
    return undefined;
  }
  if (!isRecord(parsed) || parsed._asyncAssistant !== 1) {
    return undefined;
  }
  let changed = false;
  if (Array.isArray(parsed.reasoning)) {
    if (stripReasoningBlocks(parsed.reasoning, counts)) {
      changed = true;
    }
    // 剥离后为空的思考段直接移除，减少落库体积
    if (parsed.reasoning.length === 0) {
      delete parsed.reasoning;
    }
  }
  if (Array.isArray(parsed.parts)) {
    if (stripBlocks(parsed.parts, counts)) {
      changed = true;
    }
  }
  return changed ? JSON.stringify(parsed) : undefined;
}

/** 剥离消息承载对象的回放态（内容载荷/块/分片/providerOptions/消息级键） */
function stripMessageLike(node: Record<string, unknown>, counts: SessionStripCounts): boolean {
  let changed = dropKeys(node, MESSAGE_REPLAY_KEYS, counts, 'controls');
  if (typeof node.content === 'string') {
    const next = stripEnvelopeContent(node.content, counts);
    if (next !== undefined) {
      node.content = next;
      changed = true;
    }
  } else if (Array.isArray(node.content)) {
    if (stripBlocks(node.content, counts)) {
      changed = true;
    }
  }
  if (Array.isArray(node.blocks) && stripBlocks(node.blocks, counts)) {
    changed = true;
  }
  if (Array.isArray(node.parts) && stripBlocks(node.parts, counts)) {
    changed = true;
  }
  if (isRecord(node.providerOptions) && stripProviderOptions(node.providerOptions, counts)) {
    changed = true;
  }
  return changed;
}

/**
 * 剥离单条记录中的 provider 回放态（就地修改）
 *
 * 覆盖本仓三处承载：顶层字段、嵌套 message、raw 原文；
 * 非 assistant 消息记录一律不动。
 *
 * @param record 解析后的会话记录
 * @returns 是否发生变化与分类计数
 */
export function stripRecordReplayData(record: unknown): StripRecordResult {
  const counts = emptyCounts();
  if (!isRecord(record) || !isAssistantMessageRecord(record)) {
    return { changed: false, counts };
  }
  let changed = stripMessageLike(record, counts);
  if (isRecord(record.message)) {
    changed = stripMessageLike(record.message, counts) || changed;
  }
  if (isRecord(record.raw)) {
    changed = stripMessageLike(record.raw, counts) || changed;
  }
  return { changed, counts };
}

/** 取记录 id */
function idOf(record: unknown): string | undefined {
  if (!isRecord(record) || typeof record.id !== 'string') {
    return undefined;
  }
  return record.id;
}

/** 按活动分支顺序排列记录行（缺省按文件顺序） */
function orderByBranch(
  lines: readonly SessionStripLine[],
  branchIds: readonly string[] | undefined,
): SessionStripLine[] {
  if (!branchIds || branchIds.length === 0) {
    return lines.filter((line) => line.record !== undefined);
  }
  const byId = new Map<string, SessionStripLine>();
  for (const line of lines) {
    const id = idOf(line.record);
    if (id !== undefined && !byId.has(id)) {
      byId.set(id, line);
    }
  }
  const ordered: SessionStripLine[] = [];
  for (const id of branchIds) {
    const line = byId.get(id);
    if (line) {
      ordered.push(line);
    }
  }
  return ordered;
}

/** 计算最新轮保护行号：末条 assistant 及其后连续 tool 结果 */
function resolveKeepLines(
  lines: readonly SessionStripLine[],
  branchIds: readonly string[] | undefined,
): ReadonlySet<number> {
  const keep = new Set<number>();
  const messages = orderByBranch(lines, branchIds).filter((line) => isMessageRecord(line.record));
  let lastAssistant = -1;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (isAssistantMessageRecord(messages[index].record)) {
      lastAssistant = index;
      break;
    }
  }
  if (lastAssistant < 0) {
    return keep;
  }
  keep.add(messages[lastAssistant].index);
  for (let index = lastAssistant + 1; index < messages.length; index += 1) {
    if (!isToolResultMessageRecord(messages[index].record)) {
      break;
    }
    keep.add(messages[index].index);
  }
  return keep;
}

/**
 * 规划会话回放数据剥离
 *
 * @param input 解析后的记录行与可选活动分支 id 序列
 * @returns 剥离计划（无候选时 records 为 0）
 */
export function planSessionStrip(input: {
  /** 解析后的记录行（含行号与原始字节长度） */
  lines: readonly SessionStripLine[];
  /** 活动分支 entry id 顺序（缺省按文件顺序判定最新轮） */
  branchIds?: readonly string[];
}): SessionStripPlan {
  const keepLines = resolveKeepLines(input.lines, input.branchIds);
  const stripLines = new Set<number>();
  const counts = emptyCounts();
  let records = 0;
  let strippedBytes = 0;
  for (const line of input.lines) {
    if (line.record === undefined || keepLines.has(line.index)) {
      continue;
    }
    if (!isAssistantMessageRecord(line.record)) {
      continue;
    }
    const clone = structuredClone(line.record);
    const result = stripRecordReplayData(clone);
    if (!result.changed) {
      continue;
    }
    stripLines.add(line.index);
    records += 1;
    mergeCounts(counts, result.counts);
    const nextBytes = Buffer.byteLength(JSON.stringify(clone), 'utf-8');
    strippedBytes += Math.max(0, line.byteLength - nextBytes);
  }
  return { stripLines, keepLines, records, strippedBytes, counts };
}

/**
 * 判定会话是否空闲超过阈值天数
 *
 * @param input 文件修改时间、当前时间与可选阈值天数
 * @returns 是否满足空闲条件
 */
export function isSessionStripIdle(input: {
  /** 文件修改时间（毫秒） */
  mtimeMs: number;
  /** 当前时间（毫秒） */
  now: number;
  /** 空闲天数阈值（缺省 30 天） */
  idleDays?: number;
}): boolean {
  const idleDays = input.idleDays ?? DEFAULT_SESSION_STRIP_IDLE_DAYS;
  const idleMs = idleDays * DAY_MS;
  return input.now - input.mtimeMs >= idleMs;
}

/**
 * 解析回放剥离配置（agent.sessionStrip 设置域，缺省关闭且干跑）
 *
 * @param settingsRoot 设置快照（缺省为空快照）
 * @returns 启用状态、空闲天数与落盘开关
 */
export function resolveSessionStripConfig(
  settingsRoot?: Record<string, unknown>,
): SessionStripConfig {
  const agent = settingsRoot?.agent;
  const raw = isRecord(agent) ? agent.sessionStrip : undefined;
  if (!isRecord(raw)) {
    return { enabled: false, idleDays: DEFAULT_SESSION_STRIP_IDLE_DAYS, apply: false };
  }
  const idleDays =
    typeof raw.idleDays === 'number' && Number.isFinite(raw.idleDays) && raw.idleDays > 0
      ? Math.floor(raw.idleDays)
      : DEFAULT_SESSION_STRIP_IDLE_DAYS;
  return {
    enabled: raw.enabled === true,
    idleDays,
    apply: raw.apply === true,
  };
}
