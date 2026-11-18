/**
 * mcpToolBridgeCore — MCP 工具桥等价层纯核心
 *
 * 职责（与蓝本 tool-bridge 语义一一对应，不依赖传输/运行时）：
 * - schema 规整：provider 无关 schema → MCP wire 合法 JSON Schema（剥 $schema/nullable 元字段）；
 * - 出参三步清洗：剥习惯性意图字段 → 省略未填可选空占位 → file-backed 内部 URL 换本地路径；
 * - 工具调用重试判定：网络级/陈旧会话错误 → 重连恰一次后单次重试；非命中模式不重试。
 * 防重放约束：请求已送达服务端（发送后断连）的副作用工具不自动重发。
 */
import { classifyMcpTransportFailure } from './mcpTransportFailureCore';
import { extractUriScheme } from '../ide/chat/ideUrlParseCore';
import { IdeUrlRouter } from '../ide/chat/ideUrlRouterCore';
import { parseInternalUrl } from '../ide/chat/ideUrlParseCore';
import type { ProtocolHandler, ResolveContext } from '../ide/chat/ideUrlRouterTypes';

/** 习惯性意图字段名（模型沿用的顶层 `i` 注入习惯；server schema 自行声明时不剥） */
export const MCP_INTENT_FIELD = 'i';

/** 判断值是否为普通对象（排除数组与 null） */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** schema 子节点分类：map（属性名 → 子 schema） */
const SUBSCHEMA_MAP_KEYS: ReadonlySet<string> = new Set([
  'properties',
  'patternProperties',
  'dependencies',
  'dependentSchemas',
  '$defs',
  'definitions',
]);

/** schema 子节点分类：单值子 schema 槽位 */
const SUBSCHEMA_VALUE_KEYS: ReadonlySet<string> = new Set([
  'items',
  'additionalItems',
  'unevaluatedItems',
  'not',
  'if',
  'then',
  'else',
  'contains',
  'propertyNames',
  'contentSchema',
]);

/** schema 子节点分类：子 schema 数组槽位 */
const SUBSCHEMA_ARRAY_KEYS: ReadonlySet<string> = new Set(['anyOf', 'oneOf', 'allOf', 'prefixItems']);

/** schema 子节点分类：布尔关键字或对象子 schema 双义槽位 */
const BOOLEAN_OR_SCHEMA_KEYS: ReadonlySet<string> = new Set(['additionalProperties', 'unevaluatedProperties']);

/** wire 不接受的元字段（schema 关键字位剥除；属性名位保留） */
const MCP_UNSUPPORTED_SCHEMA_FIELDS: ReadonlySet<string> = new Set(['$schema', 'nullable']);

/** 判定 schema 节点槽位类型（'map'=属性名映射 / 'schema'=子 schema / undefined=实例载荷） */
function classifySchemaChild(
  key: string,
  value: unknown,
  insideSchemaMap: boolean,
): 'map' | 'schema' | undefined {
  // info 属性名映射内部：所有键都是属性名，其值恒为子 schema
  if (insideSchemaMap) return 'schema';
  if (SUBSCHEMA_MAP_KEYS.has(key)) return 'map';
  if (SUBSCHEMA_VALUE_KEYS.has(key) || SUBSCHEMA_ARRAY_KEYS.has(key)) return 'schema';
  if (BOOLEAN_OR_SCHEMA_KEYS.has(key) && isPlainObject(value)) return 'schema';
  return undefined;
}

/**
 * MCP wire schema 规整：递归剥除 schema 关键字位的 $schema/nullable 元字段。
 * 属性名位（properties 内名为 $schema/nullable 的属性）是真实业务字段，不剥；
 * enum/const 等实例载荷原样保留；循环引用短路为 {}；输入对象不被改写。
 * @param schema provider 无关的工具入参 schema
 * @returns 规整后的 schema 副本
 */
export function normalizeMcpSchemaForWire(schema: unknown): unknown {
  return normalizeSchemaNode(schema, false, new WeakSet());
}

/** 递归规整单个 schema 节点（ancestors 防循环引用） */
function normalizeSchemaNode(
  value: unknown,
  insideSchemaMap: boolean,
  ancestors: WeakSet<object>,
): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => normalizeSchemaNode(entry, insideSchemaMap, ancestors));
  }
  if (!isPlainObject(value)) {
    return value;
  }
  // info 循环引用：子树短路为空 schema（仅防死循环，不损失兄弟节点）
  if (ancestors.has(value)) {
    return {};
  }
  ancestors.add(value);
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    // info 属性名位不剥元字段（map 内键是属性名而非 schema 关键字）
    if (!insideSchemaMap && MCP_UNSUPPORTED_SCHEMA_FIELDS.has(key)) {
      continue;
    }
    const childKind = classifySchemaChild(key, entry, insideSchemaMap);
    result[key] = childKind
      ? normalizeSchemaNode(entry, childKind === 'map', ancestors)
      : entry;
  }
  ancestors.delete(value);
  return result;
}

/** 判断 schema 是否把 `i` 声明为工具参数（properties 直属或 anyOf/oneOf 分支命中） */
export function schemaDeclaresMcpIntentField(schema: unknown): boolean {
  if (!isPlainObject(schema)) return false;
  const properties = schema.properties;
  if (isPlainObject(properties) && MCP_INTENT_FIELD in properties) {
    return true;
  }
  for (const unionKey of ['anyOf', 'oneOf'] as const) {
    const variants = schema[unionKey];
    if (Array.isArray(variants) && variants.some((variant) => schemaDeclaresMcpIntentField(variant))) {
      return true;
    }
  }
  return false;
}

/** 空占位判定：未提供 / 空串 / 空对象（数组不算——空数组可能是合法业务实参） */
function isUnusedOptionalPlaceholder(value: unknown): boolean {
  if (value === undefined || value === '') return true;
  return isPlainObject(value) && Object.keys(value).length === 0;
}

/** 第一步：剥顶层习惯性意图字段（server schema 自行声明 `i` 时保留真实业务数据） */
function stripIntentField(
  args: Record<string, unknown>,
  inputSchema: unknown,
): Record<string, unknown> {
  if (!(MCP_INTENT_FIELD in args)) return args;
  if (schemaDeclaresMcpIntentField(inputSchema)) return args;
  const rest = { ...args };
  delete rest[MCP_INTENT_FIELD];
  return rest;
}

/** 第二步：省略 schema 声明但未填的可选空占位（必填字段与 schema 外键保留） */
function omitUnusedOptionalArgs(
  args: Record<string, unknown>,
  inputSchema: unknown,
): Record<string, unknown> {
  if (!isPlainObject(inputSchema)) return args;
  const properties = inputSchema.properties;
  if (!isPlainObject(properties)) return args;
  const required = new Set(
    Array.isArray(inputSchema.required) ? inputSchema.required.filter((k): k is string => typeof k === 'string') : [],
  );
  const cleaned: Record<string, unknown> = {};
  let dropped = false;
  for (const [key, value] of Object.entries(args)) {
    // info 未声明键 / 必填键 / 非占位值：一律保留
    if (
      !Object.prototype.hasOwnProperty.call(properties, key) ||
      required.has(key) ||
      !isUnusedOptionalPlaceholder(value)
    ) {
      cleaned[key] = value;
      continue;
    }
    dropped = true;
  }
  return dropped ? cleaned : args;
}

/** 出参 URL 解析器注入契约：命中返回本地路径，未命中返回 null（原样保留） */
export type McpOutboundUrlResolver = (url: string) => Promise<string | null>;

/** 第三步：递归把 file-backed 内部 URL 实参换成本地路径（仅处理值为 URL 的字符串，正文提及不改写） */
async function resolveOutboundUrlArgs(
  value: unknown,
  resolveUrl: McpOutboundUrlResolver,
  seen: WeakSet<object>,
): Promise<unknown> {
  if (typeof value === 'string') {
    // info 仅字符串值本身是 URI 才处理；正文提及（未锚定）原样通过
    if (!extractUriScheme(value)) return value;
    const located = await resolveUrl(value);
    return located ?? value;
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) return value;
    seen.add(value);
    const resolved: unknown[] = [];
    for (const item of value) {
      resolved.push(await resolveOutboundUrlArgs(item, resolveUrl, seen));
    }
    return resolved;
  }
  if (!isPlainObject(value)) return value;
  if (seen.has(value)) return value;
  seen.add(value);
  const resolved: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    resolved[key] = await resolveOutboundUrlArgs(item, resolveUrl, seen);
  }
  return resolved;
}

/**
 * 出参三步清洗：normalize → 剥意图字段 → 省空占位 → URL 换路径。
 * 外部 MCP server 无法读取内部 URL，file-backed 实参必须翻译为本地路径。
 * @param params.args 模型发出的原始工具入参
 * @param params.inputSchema 工具声明的入参 schema（缺省时仅剥习惯性意图字段）
 * @param params.resolveUrl 内部 URL → 本地路径解析器（缺省不翻译）
 */
export async function prepareOutboundMcpArgs(params: {
  args: unknown;
  inputSchema?: unknown;
  resolveUrl?: McpOutboundUrlResolver;
}): Promise<Record<string, unknown>> {
  const raw = params.args;
  // info 非对象入参归一为空对象（wire 的 arguments 必须是对象）
  const args: Record<string, unknown> = isPlainObject(raw) ? { ...raw } : {};
  const cleaned = omitUnusedOptionalArgs(stripIntentField(args, params.inputSchema), params.inputSchema);
  if (!params.resolveUrl) return cleaned;
  const resolved = await resolveOutboundUrlArgs(cleaned, params.resolveUrl, new WeakSet());
  return isPlainObject(resolved) ? resolved : cleaned;
}

/**
 * 基于内部 URL 路由器的 file-backed 解析器（出参第三步默认实现）。
 * 仅 file backing 的 scheme 参与（virtual/remote/device 无法给外部进程字节）；
 * handler 未实现 locate / 解析抛错时返回 null（实参原样保留）。
 * @param context 会话上下文（cwd 等；缺省按进程级状态解析）
 */
export function createRouterOutboundUrlResolver(context?: ResolveContext): McpOutboundUrlResolver {
  return async (url: string) => {
    try {
      const router = IdeUrlRouter.instance();
      const normalized = router.normalize(url);
      const scheme = extractUriScheme(normalized);
      if (!scheme) return null;
      const handler: ProtocolHandler | undefined = router.getHandler(scheme);
      if (!handler?.locate || handler.spec.backing !== 'file') return null;
      return await handler.locate(parseInternalUrl(normalized), context);
    } catch {
      // info 解析失败不阻塞工具调用：实参按原样透传（等价蓝本 located ?? value）
      return null;
    }
  };
}

/** 网络级兜底文案（无结构化错误码时的连接中断特征，与防重放判定共享口径） */
const NETWORK_ERROR_PATTERN = /network error/i;

/**
 * 工具调用级重试判定：错误是否值得「重连一次后单次重试」。
 * 命中口径：网络级/陈旧连接（建连拒绝、重置、EOF、fetch failed、transport 已断）、
 * 陈旧会话 HTTP 状态（404/502/503）。超时/中止/鉴权/业务错误不重试。
 * @param error 捕获到的错误
 */
export function isRetriableMcpConnectionError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const failure = classifyMcpTransportFailure(error, 'send');
  // info 结构化分类命中：connect/reset/eof 恒可重试；http-status 仅 404/502/503
  if (failure.kind === 'connect' || failure.kind === 'reset' || failure.kind === 'eof') {
    return failure.retryable;
  }
  if (failure.kind === 'http-status') {
    return failure.retryable;
  }
  // info 兜底文案：无结构化码的连接中断（与防重放 connection-lost 共享特征）
  const message = error.message ?? '';
  return NETWORK_ERROR_PATTERN.test(message);
}

/** 重试判定结论 */
export interface McpToolCallRetryDecision {
  /** 是否发起「重连一次 + 单次重试」 */
  retry: boolean;
  /** 判定依据（connect-stage=请求未送达；send-loss-readonly=发送后断连但只读可重取；no=不重试） */
  reason: 'connect-stage' | 'send-loss-readonly' | 'no';
}

/**
 * 工具调用恰一次重试决策（重连 + 单次重试的闸门）：
 * - 建连类/陈旧会话失败：请求未送达服务端，副作用工具也可安全重试；
 * - 发送后连接丢失：请求可能已执行，仅只读工具（readOnlyHint=true）允许重发；
 * - 非命中模式：一律不重试（恰一次语义，重试调用再失败不二次重试）。
 * @param input.error 捕获到的错误
 * @param input.readonlyTool 工具是否只读（注解 readOnlyHint=true）
 */
export function resolveMcpToolCallRetry(input: {
  error: unknown;
  readonlyTool: boolean;
}): McpToolCallRetryDecision {
  if (!isRetriableMcpConnectionError(input.error)) {
    return { retry: false, reason: 'no' };
  }
  const failure = classifyMcpTransportFailure(input.error, 'send');
  // info 请求未送达（建连失败 / 陈旧会话 404/502/503）：重发不会重复副作用
  if (failure.kind === 'connect') {
    return { retry: true, reason: 'connect-stage' };
  }
  if (failure.kind === 'http-status') {
    return { retry: true, reason: 'connect-stage' };
  }
  // info 发送后断连（reset/eof/network error）：仅只读工具可安全重发
  if (input.readonlyTool) {
    return { retry: true, reason: 'send-loss-readonly' };
  }
  return { retry: false, reason: 'no' };
}
