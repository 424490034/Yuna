// info Span presenter 共享辅助函数
import type { SpanEntity } from '../../../../../../../../main/utils/aiRuntime/observability';
import type { TraceNode } from '../../types/traceNode';
import type { SpanDetailRow, SpanTab, Translate } from './types';

/** 安全读取 attributes 为可索引对象 */
export const attrsOf = (node: TraceNode): Record<string, unknown> =>
  (node.attributes ?? {}) as Record<string, unknown>;

/** 取字符串值 — 非字符串或空值返回 undefined */
export const str = (value: unknown): string | undefined =>
  typeof value === 'string' && value ? value : undefined;

/** 通用 tab 集 — inputs / outputs / raw */
export function defaultTabs(node: TraceNode, t: Translate): SpanTab[] {
  return [
    { value: 'inputs', label: t('trace.inputs'), data: getSpanInputs(node) },
    { value: 'outputs', label: t('trace.outputs'), data: getSpanOutputs(node) },
    { value: 'raw', label: t('message.tools.raw'), data: rawData(node) },
  ];
}

/** 原始数据 — span 全字段（用于 raw tab） */
export function rawData(node: TraceNode) {
  return {
    id: node.id,
    traceId: node.traceId,
    parentId: node.parentId,
    name: node.name,
    status: node.status,
    kind: node.kind,
    topicId: node.topicId,
    modelName: node.modelName,
    usage: node.usage,
    attributes: node.attributes,
    events: node.events,
    links: node.links,
  };
}

/** 判断是否为真实模型调用 span — 通过 model 属性检测，而非 trace.modelName 继承值 */
export function hasModelAttribute(node: TraceNode): boolean {
  const a = attrsOf(node);
  return Boolean(
    a['cs.model_id'] || a['ai.model.id'] || a['gen_ai.request.model'],
  );
}

/** 模型行 — 简化版，仅显示模型名（无 ModelAvatar 头像） */
export function modelRow(
  node: TraceNode,
  t: Translate,
): SpanDetailRow | undefined {
  const model = resolveSpanModel(node);
  if (!model) return undefined;
  return {
    label: t('trace.model'),
    content: <span>{model.name}</span>,
  };
}

/** 从 span attributes 解析模型信息 */
export function resolveSpanModel(
  node: TraceNode,
): { id: string; name: string; providerId?: string } | undefined {
  const attrs = attrsOf(node);
  const name =
    node.modelName ?? str(attrs.modelName) ?? str(attrs['ai.model.id']);
  if (!name) return undefined;
  // info AI SDK provider spans 携带 ai.model.provider / ai.model.id
  return {
    id: str(attrs['ai.model.id']) ?? name,
    name,
    providerId: str(attrs['ai.model.provider']),
  };
}

interface McpCall {
  server?: { name?: string; type?: string; description?: string };
  name?: string;
  args?: unknown;
}

/** 解析 MCP span input（[{ server, name, args }]） */
export function parseMcpCall(raw: unknown): McpCall | undefined {
  if (typeof raw !== 'string') return undefined;
  try {
    const parsed = JSON.parse(raw);
    const call = Array.isArray(parsed) ? parsed[0] : parsed;
    return call && typeof call === 'object' ? (call as McpCall) : undefined;
  } catch {
    return undefined;
  }
}

/** 从 attributes 或 events 中提取 inputs */
export function getSpanInputs(node: TraceNode) {
  const attrs = node.attributes ?? {};
  return (
    attrs.inputs ??
    attrs.user_prompt ??
    attrs.tool_input ??
    attrs.tool_parameters ??
    getEventValue(
      node,
      ['user_prompt', 'claude_code.user_prompt'],
      ['prompt', 'log.body'],
    ) ??
    getEventValue(
      node,
      ['api_request_body', 'claude_code.api_request_body'],
      ['body', 'body_ref'],
    ) ??
    getEventValue(
      node,
      ['tool.output'],
      ['input', 'tool_input', 'tool.input'],
    ) ??
    pickAttributes(attrs, [
      'new_context',
      'system_prompt_preview',
      'user_system_prompt',
      'model',
      'gen_ai.request.model',
      'query_source',
      'tool_name',
      'file_path',
      'full_command',
      'skill_name',
      'subagent_type',
      'hook_event',
      'hook_name',
      'hook_definitions',
    ])
  );
}

/** 从 attributes 或 events 中提取 outputs */
export function getSpanOutputs(node: TraceNode) {
  const attrs = node.attributes ?? {};
  return (
    attrs.outputs ??
    attrs['response.model_output'] ??
    attrs.model_output ??
    getEventValue(
      node,
      ['api_response_body', 'claude_code.api_response_body'],
      ['body', 'body_ref'],
    ) ??
    getEventValue(
      node,
      ['tool.output'],
      ['output', 'tool_output', 'tool.output', 'result'],
    ) ??
    getEventValue(
      node,
      ['tool_result', 'claude_code.tool_result'],
      ['tool_result', 'result', 'log.body'],
    ) ??
    pickAttributes(attrs, [
      'request_id',
      'gen_ai.response.id',
      'stop_reason',
      'response.has_tool_call',
      'result_tokens',
      'success',
      'error',
      'duration_ms',
    ])
  );
}

/** 从 events 中按事件名 + 字段名提取值 */
export function getEventValue(
  node: TraceNode,
  eventNames: string[],
  keys: string[],
) {
  for (const event of node.events ?? []) {
    if (!eventNames.includes(getEventName(event))) continue;
    for (const key of keys) {
      const value = event.attributes?.[key];
      if (value !== undefined) return value;
    }
  }
  return undefined;
}

/** 读取事件名 — 优先取 attributes.event.name，fallback 用 event.name */
export function getEventName(event: NonNullable<SpanEntity['events']>[number]) {
  const name = event.attributes?.['event.name'];
  return typeof name === 'string' ? name : event.name;
}

/** 从 attributes 中按 key 列表挑出非 undefined 的字段 */
export function pickAttributes(
  attributes: NonNullable<SpanEntity['attributes']>,
  keys: string[],
) {
  const picked: Record<string, unknown> = {};
  for (const key of keys) {
    const value = attributes[key];
    if (value !== undefined) picked[key] = value;
  }
  return Object.keys(picked).length > 0 ? picked : undefined;
}

/** Token 详情子字段读取 — 如 prompt_tokens_details.cached_tokens */
export function getTokenDetail(
  usage: unknown,
  detailsKey: string,
  tokenKey: string,
): number | undefined {
  if (!usage || typeof usage !== 'object') return undefined;
  const details = (usage as Record<string, unknown>)[detailsKey];
  if (!details || typeof details !== 'object') return undefined;
  const value = (details as Record<string, unknown>)[tokenKey];
  return typeof value === 'number' ? value : undefined;
}
