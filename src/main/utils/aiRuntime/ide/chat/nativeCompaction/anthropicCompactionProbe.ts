/**
 * Anthropic 原生压缩 beta 契约探针
 *
 * 用一次最小请求核对压缩 beta 的真实响应结构与账号权限，
 * 结论落档供 T0.2 判定使用；探针只发一次请求，不做重试。
 */
import {
  parseAnthropicCompactionProbeResponse,
  type AnthropicCompactionProbeResult,
} from './anthropicCompactionProbeResponseCore';
// info 接口版本单一出口：与压缩客户端/SDK 路径共用解析（缺省 2023-06-01，可配覆盖）
import { ANTHROPIC_API_VERSION_DEFAULT, resolveAnthropicApiVersion } from '../../../core/anthropicApiVersionCore';

/** 压缩 beta 标志 */
export const ANTHROPIC_COMPACTION_BETA = 'compact-2026-09-04';

/** Anthropic 接口版本缺省值（版本解析统一走 anthropicApiVersionCore） */
export const ANTHROPIC_API_VERSION = ANTHROPIC_API_VERSION_DEFAULT;

/** 探针请求构造参数 */
export interface AnthropicCompactionProbeRequestParams {
  /** 端点根地址，末尾无需斜杠（形如 https://api.anthropic.com/v1） */
  baseUrl: string;
  /** API Key */
  apiKey: string;
  /** 模型标识 */
  model: string;
  /** 端点形态标识（落档用，不含完整地址） */
  endpointKind: string;
  /** 接口版本覆盖（provider 配置 anthropicApiVersion 时透传；缺省 2023-06-01） */
  apiVersion?: string;
}

/** 探针请求描述 */
export interface AnthropicCompactionProbeRequest {
  /** 请求地址 */
  url: string;
  /** 请求头 */
  headers: Record<string, string>;
  /** 请求体 */
  body: Record<string, unknown>;
}

/** 探针最小请求的消息正文 */
const PROBE_PROMPT = 'Summarize the following exchange for later context. Reply with a brief summary.';

/**
 * 规整 Anthropic Messages 端点并拼出完整请求地址
 *
 * 端点必须带版本段：裸域名会打到网关首页得到 200 加 HTML，表现为静默失败。
 */
export function buildAnthropicMessagesUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (/\/messages(\/|$)/.test(trimmed)) {
    return trimmed;
  }
  if (/\/v\d+([a-z.]*)?(\/|$)/.test(trimmed)) {
    return `${trimmed}/messages`;
  }
  return `${trimmed}/v1/messages`;
}

/**
 * 构造探针请求
 *
 * 请求体与常规轮同域，仅额外带上压缩指令位，便于核对服务端是否识别。
 */
export function buildAnthropicCompactionProbeRequest(
  params: AnthropicCompactionProbeRequestParams,
): AnthropicCompactionProbeRequest {
  return {
    url: buildAnthropicMessagesUrl(params.baseUrl),
    headers: {
      'content-type': 'application/json',
      'x-api-key': params.apiKey,
      'anthropic-version': resolveAnthropicApiVersion(params.apiVersion),
      'anthropic-beta': ANTHROPIC_COMPACTION_BETA,
    },
    body: {
      model: params.model,
      max_tokens: 1024,
      messages: [{ role: 'user', content: [{ type: 'text', text: PROBE_PROMPT }] }],
      stream: false,
      compaction: { type: 'summarize' },
    },
  };
}

/**
 * 执行一次探针请求
 *
 * 只发一次请求，不做重试；网络异常归为未知结论。
 */
export async function probeAnthropicNativeCompaction(
  params: AnthropicCompactionProbeRequestParams,
): Promise<AnthropicCompactionProbeResult> {
  const request = buildAnthropicCompactionProbeRequest(params);
  let status = 0;
  let contentType = '';
  let bodyText = '';
  try {
    const response = await fetch(request.url, {
      method: 'POST',
      headers: request.headers,
      body: JSON.stringify(request.body),
    });
    status = response.status;
    contentType = response.headers.get('content-type') ?? '';
    bodyText = await response.text();
  } catch (err) {
    return {
      endpointKind: params.endpointKind,
      model: params.model,
      status: 0,
      contentType: '',
      streamed: false,
      responseFields: [],
      contentBlockTypes: [],
      compactionBlockFields: [],
      compactionSigned: false,
      permission: 'unknown',
      contract: 'unknown',
      conclusion: `网络异常，未取得服务端结论：${err instanceof Error ? err.message : String(err)}`,
    };
  }
  return parseAnthropicCompactionProbeResponse({
    endpointKind: params.endpointKind,
    model: params.model,
    status,
    contentType,
    bodyText,
  });
}

export { parseAnthropicCompactionProbeResponse } from './anthropicCompactionProbeResponseCore';
export type {
  AnthropicCompactionProbeContract,
  AnthropicCompactionProbePermission,
  AnthropicCompactionProbeResult,
} from './anthropicCompactionProbeResponseCore';
