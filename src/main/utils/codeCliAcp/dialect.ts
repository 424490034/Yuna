// info CLI 方言容错层：SDK/jsonrpc 解析之前的按行预分类
// info Forward：标准行进入解析；Absorb：已知非标准变体在传输边界转为内部信号（不进协议栈，不吞真错误）
// info 规则按 CLI 注册，全部以实测抓包为据（未识别变体一律 forward）

// info absorb 内部信号枚举（当前预留：会话被 CLI 端终止 / 紧急压缩通知）
export type DialectSignal = 'session_end' | 'compact_maxtoken';

// info 单条 absorb 规则：行内子串匹配 → 信号
export interface DialectAbsorbRule {
  // info 行内匹配子串（首次命中生效）
  match: string;
  // info 转换后的内部信号
  signal: DialectSignal;
}

// info 分类结果：forward 透传 / absorb 转内部信号
export type DialectClassification =
  | { action: 'forward' }
  | { action: 'absorb'; signal: DialectSignal };

// info 各 CLI 的 absorb 规则表（键为 CLI id 字符串；新增 CLI 方言按实测抓包增量回填）
export type DialectAbsorbRuleTable = Record<string, DialectAbsorbRule[]>;

// info 紧急压缩通知的 _meta 标记键（按实测抓包）
const COMPACT_TYPE_META_KEY = 'codebuddy.ai/compactType';
// info 紧急压缩分片 messageId 前缀
const COMPACT_MESSAGE_ID_PREFIX = 'compact-maxtoken';

// info 结构化方言判定：在传输边界解析单行 JSON-RPC，识别已知非标准变体
// info 仅吸收已知两类（会话终止标记 / 紧急压缩通知）；其余（含畸形与未知变体）一律 forward 交 SDK 处理（不吞真错误）
export function classifyStructuralLine(line: string): DialectClassification {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return { action: 'forward' };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { action: 'forward' };
  }
  const envelope = parsed as { method?: unknown; params?: { update?: unknown } };
  if (envelope.method !== 'session/update') {
    return { action: 'forward' };
  }
  const update = envelope.params?.update;
  if (!update || typeof update !== 'object') {
    return { action: 'forward' };
  }
  const u = update as { sessionUpdate?: unknown; messageId?: unknown; _meta?: unknown };
  // info 会话终止标记：非标准 sessionUpdate 变体，吸收避免 SDK 报 -32602
  if (u.sessionUpdate === 'session_end') {
    return { action: 'absorb', signal: 'session_end' };
  }
  // info 紧急压缩：由 _meta 标记或 messageId 前缀识别（其 sessionUpdate 为合法值，需按标记判定）
  const meta =
    u._meta && typeof u._meta === 'object' ? (u._meta as Record<string, unknown>) : undefined;
  const hasCompactMeta = !!meta && COMPACT_TYPE_META_KEY in meta;
  const hasCompactMessageId =
    typeof u.messageId === 'string' && u.messageId.startsWith(COMPACT_MESSAGE_ID_PREFIX);
  if (hasCompactMeta || hasCompactMessageId) {
    return { action: 'absorb', signal: 'compact_maxtoken' };
  }
  return { action: 'forward' };
}

// info 创建方言分类器（rules 为可选规则表，默认走结构化判定）
export function createCliDialect(rules?: DialectAbsorbRuleTable): {
  classify: (cliId: string, line: string) => DialectClassification;
} {
  // info classify：先查 CLI 规则表，逐条子串匹配，首个命中返回 absorb；未命中回退结构化方言判定
  const classify = (cliId: string, line: string): DialectClassification => {
    const cliRules = rules?.[cliId];
    if (cliRules) {
      for (const rule of cliRules) {
        if (line.includes(rule.match)) {
          return { action: 'absorb', signal: rule.signal };
        }
      }
    }
    return classifyStructuralLine(line);
  };
  return { classify };
}
