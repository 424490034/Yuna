/**
 * 协议能力矩阵
 *
 * 口径：
 * - 以「API 协议」为键描述能力：工具调用、视觉输入、思考内容、提示缓存、原生压缩、流式；
 * - 查询未登记协议时按**保守**能力返回（全 false），不做乐观假设；
 * - 矩阵为冻结常量，单测锁定，防止实现与声明漂移。
 */

/** 协议能力 */
export interface ProtocolCapabilities {
  /** 是否支持工具调用 */
  tools: boolean;
  /** 是否支持图片输入 */
  vision: boolean;
  /** 是否支持思考内容回放 */
  thinkingReplay: boolean;
  /** 是否支持提示前缀缓存 */
  promptCache: boolean;
  /** 是否支持服务端原生压缩 */
  nativeCompaction: boolean;
  /** 是否支持流式输出 */
  streaming: boolean;
}

/** 保守能力（未知协议） */
export const CONSERVATIVE_CAPABILITIES: ProtocolCapabilities = Object.freeze({
  tools: false,
  vision: false,
  thinkingReplay: false,
  promptCache: false,
  nativeCompaction: false,
  streaming: false,
});

/** 能力矩阵 */
export const PROTOCOL_CAPABILITY_MATRIX: Readonly<Record<string, ProtocolCapabilities>> = Object.freeze({
  'anthropic-messages': Object.freeze({
    tools: true,
    vision: true,
    thinkingReplay: true,
    promptCache: true,
    nativeCompaction: true,
    streaming: true,
  }),
  'bedrock-converse': Object.freeze({
    tools: true,
    vision: true,
    thinkingReplay: true,
    promptCache: false,
    nativeCompaction: true,
    streaming: true,
  }),
  'openai-completions': Object.freeze({
    tools: true,
    vision: true,
    thinkingReplay: false,
    promptCache: false,
    nativeCompaction: false,
    streaming: true,
  }),
  'openai-responses': Object.freeze({
    tools: true,
    vision: true,
    thinkingReplay: true,
    promptCache: true,
    nativeCompaction: true,
    streaming: true,
  }),
  'google-gemini': Object.freeze({
    tools: true,
    vision: true,
    thinkingReplay: false,
    promptCache: true,
    nativeCompaction: false,
    streaming: true,
  }),
});

/**
 * 查询协议能力
 *
 * @param apiProtocol API 协议标识
 * @returns 能力快照（未知协议返回保守能力）
 */
export function resolveProtocolCapabilities(apiProtocol: string): ProtocolCapabilities {
  const key = apiProtocol.trim().toLowerCase();
  const known = PROTOCOL_CAPABILITY_MATRIX[key];
  return known ? { ...known } : { ...CONSERVATIVE_CAPABILITIES };
}

/**
 * 判定单一能力
 *
 * @param apiProtocol API 协议标识
 * @param capability 能力名
 * @returns 是否支持
 */
export function supportsProtocolCapability(
  apiProtocol: string,
  capability: keyof ProtocolCapabilities,
): boolean {
  return resolveProtocolCapabilities(apiProtocol)[capability];
}

/**
 * 列出已登记的协议
 *
 * @returns 协议标识列表（字典序）
 */
export function listRegisteredProtocols(): string[] {
  return Object.keys(PROTOCOL_CAPABILITY_MATRIX).sort();
}
