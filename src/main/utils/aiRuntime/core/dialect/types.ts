/**
 * 行内工具协议（公开格式）
 *
 * 口径：
 * - 工具定义以文本目录注入提示词；模型以文本块回写调用（不依赖提供方私有协议）；
 * - 标记必须足够独特，便于增量解析与泄漏检出；
 * - 协议块在用户可见文本中一律视为泄漏，必须修复后才可展示。
 */

/** 工具定义 */
export interface DialectToolDefinition {
  /** 工具名 */
  name: string;
  /** 描述 */
  description?: string;
  /** 参数 JSON Schema */
  parameters?: unknown;
}

/** 工具调用 */
export interface DialectToolCall {
  /** 工具名 */
  name: string;
  /** 参数（解析成功时为对象；失败时为原始文本） */
  args: unknown;
  /** 参数 JSON 是否解析成功 */
  valid: boolean;
}

/** 协议方言标识 */
export type DialectId = 'yuan' | 'anthropic' | 'qwen' | 'hermes' | 'deepseek' | 'glm' | 'kimi';

/** 调用块形状 */
export type DialectShape =
  | 'attribute-xml'
  | 'anthropic-xml'
  | 'json-tag'
  | 'deepseek-token'
  | 'kimi-token'
  | 'glm-key-value';

/** 方言标记与调用形状 */
export interface DialectProfile {
  /** 方言标识 */
  id: DialectId;
  /** 工具目录开始 */
  catalogOpen: string;
  /** 工具目录结束 */
  catalogClose: string;
  /** 调用开始标记 */
  callOpen: string;
  /** 调用结束标记 */
  callClose: string;
  /** 调用块形状 */
  shape: DialectShape;
  /** 参数分隔标记（deepseek/kimi：名字与 JSON 参数之间的定界符） */
  argSeparator?: string;
  /** 键值对参数标记（glm：arg_key/arg_value 四件套） */
  argKeyOpen?: string;
  /** 键值对参数标记（glm） */
  argKeyClose?: string;
  /** 键值对参数标记（glm） */
  argValueOpen?: string;
  /** 键值对参数标记（glm） */
  argValueClose?: string;
  /** 区段包装标记对（结构块，解码丢弃、泄漏整段修复） */
  wrappers?: readonly (readonly [string, string])[];
}

/** 本仓公开协议标记（目录注入与默认方言） */
export const DIALECT_MARKERS = Object.freeze({
  /** 工具目录开始 */
  catalogOpen: '<tool_catalog>',
  /** 工具目录结束 */
  catalogClose: '</tool_catalog>',
  /** 单个工具开始前缀 */
  toolOpen: '<tool name="',
  /** 工具调用开始前缀 */
  callOpen: '<tool_call name="',
  /** 工具调用结束 */
  callClose: '</tool_call>',
});

/** 方言目录（常用 provider 的调用形状） */
export const DIALECT_PROFILES: Readonly<Record<DialectId, DialectProfile>> = Object.freeze({
  yuan: {
    id: 'yuan',
    catalogOpen: DIALECT_MARKERS.catalogOpen,
    catalogClose: DIALECT_MARKERS.catalogClose,
    callOpen: DIALECT_MARKERS.callOpen,
    callClose: DIALECT_MARKERS.callClose,
    shape: 'attribute-xml',
  },
  anthropic: {
    id: 'anthropic',
    catalogOpen: '<tool_catalog>',
    catalogClose: '</tool_catalog>',
    callOpen: '<invoke name="',
    callClose: '</invoke>',
    shape: 'anthropic-xml',
  },
  qwen: {
    id: 'qwen',
    catalogOpen: '<tool_catalog>',
    catalogClose: '</tool_catalog>',
    callOpen: '<tool_call>',
    callClose: '</tool_call>',
    shape: 'json-tag',
  },
  hermes: {
    id: 'hermes',
    catalogOpen: '<tool_catalog>',
    catalogClose: '</tool_catalog>',
    callOpen: '<tool_call>',
    callClose: '</tool_call>',
    shape: 'json-tag',
  },
  deepseek: {
    id: 'deepseek',
    catalogOpen: '<tool_catalog>',
    catalogClose: '</tool_catalog>',
    callOpen: '<｜tool▁call▁begin｜>',
    callClose: '<｜tool▁call▁end｜>',
    shape: 'deepseek-token',
    argSeparator: '<｜tool▁sep｜>',
    wrappers: [['<｜tool▁calls▁begin｜>', '<｜tool▁calls▁end｜>']],
  },
  glm: {
    id: 'glm',
    catalogOpen: '<tool_catalog>',
    catalogClose: '</tool_catalog>',
    callOpen: '<tool_call>',
    callClose: '</tool_call>',
    shape: 'glm-key-value',
    argKeyOpen: '<arg_key>',
    argKeyClose: '</arg_key>',
    argValueOpen: '<arg_value>',
    argValueClose: '</arg_value>',
  },
  kimi: {
    id: 'kimi',
    catalogOpen: '<tool_catalog>',
    catalogClose: '</tool_catalog>',
    callOpen: '<|tool_call_begin|>',
    callClose: '<|tool_call_end|>',
    shape: 'kimi-token',
    argSeparator: '<|tool_call_argument_begin|>',
    wrappers: [['<|tool_calls_section_begin|>', '<|tool_calls_section_end|>']],
  },
});

/**
 * 取方言配置（未知标识回落本仓默认方言）
 *
 * @param id 方言标识
 * @returns 方言配置
 */
export function getDialectProfile(id: DialectId | undefined): DialectProfile {
  return DIALECT_PROFILES[id ?? 'yuan'] ?? DIALECT_PROFILES.yuan;
}

/** 全部方言（泄漏扫描用） */
export const ALL_DIALECT_PROFILES: readonly DialectProfile[] = Object.freeze(
  Object.values(DIALECT_PROFILES),
);

/**
 * 按模型/厂商选择方言（未知回落本仓默认）
 *
 * @param vendorId 厂商标识
 * @param modelId 模型标识
 * @returns 方言标识
 */
export function resolveDialectIdForModel(vendorId?: string, modelId?: string): DialectId {
  const probe = `${vendorId ?? ''} ${modelId ?? ''}`.toLowerCase();
  if (probe.includes('anthropic') || probe.includes('claude')) {
    return 'anthropic';
  }
  if (probe.includes('qwen')) {
    return 'qwen';
  }
  if (probe.includes('hermes') || probe.includes('nous')) {
    return 'hermes';
  }
  // info 已登记三方言：探测命中走对应调用形状，其余回落本仓默认协议
  if (probe.includes('deepseek')) {
    return 'deepseek';
  }
  if (probe.includes('glm') || probe.includes('zhipu')) {
    return 'glm';
  }
  if (probe.includes('kimi') || probe.includes('moonshot')) {
    return 'kimi';
  }
  return 'yuan';
}

/**
 * 判定文本中是否存在任一协议标记（廉价预检）
 *
 * @param text 文本
 * @returns 是否含标记
 */
export function containsDialectMarker(text: string): boolean {
  return (
    text.includes('<tool') ||
    text.includes('</tool') ||
    text.includes('<invoke') ||
    text.includes('</invoke') ||
    text.includes('<｜tool') ||
    text.includes('<|tool_call')
  );
}

/**
 * 转义工具参数中的调用结束标记，防止参数正文提前闭合调用块
 *
 * @param text 原始文本
 * @param profile 方言配置
 * @returns 转义后文本
 */
export function escapeDialectText(text: string, profile: DialectProfile): string {
  if (profile.shape === 'json-tag') {
    // info JSON 字符串内 `\/` 与 `/` 等价：转义后仍可被 JSON.parse 还原
    return text.split(profile.callClose).join(profile.callClose.replace('/', '\\/'));
  }
  if (
    profile.shape === 'deepseek-token' ||
    profile.shape === 'kimi-token' ||
    profile.shape === 'glm-key-value'
  ) {
    // info 三方言历史编码未接线：参数保真透传，不引入无法还原的转义
    return text;
  }
  return text.split(profile.callClose).join(`&lt;${profile.callClose.slice(1)}`);
}
