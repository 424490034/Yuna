/**
 * Anthropic 原生压缩 beta 响应解析
 *
 * 兼容普通 JSON 与事件流两种响应形态，产出结构字段与权限、契约结论。
 */

/** 探针结论中的权限判定 */
export type AnthropicCompactionProbePermission = 'allowed' | 'denied' | 'unknown';

/** 探针结论中的契约判定 */
export type AnthropicCompactionProbeContract = 'matched' | 'mismatch' | 'unknown';

/** 探针执行结果 */
export interface AnthropicCompactionProbeResult {
  /** 端点形态标识 */
  endpointKind: string;
  /** 探测的模型标识 */
  model: string;
  /** HTTP 状态码；网络异常时为 0 */
  status: number;
  /** 响应内容类型 */
  contentType: string;
  /** 响应是否为事件流 */
  streamed: boolean;
  /** 响应顶层字段名 */
  responseFields: string[];
  /** 内容块类型列表 */
  contentBlockTypes: string[];
  /** 压缩块字段名 */
  compactionBlockFields: string[];
  /** 是否拿到带签名的压缩块 */
  compactionSigned: boolean;
  /** 服务端错误类型 */
  errorType?: string;
  /** 服务端错误信息（截断） */
  errorMessage?: string;
  /** 权限结论 */
  permission: AnthropicCompactionProbePermission;
  /** 契约结论 */
  contract: AnthropicCompactionProbeContract;
  /** 结论说明 */
  conclusion: string;
}

/** 判断内容块是否为压缩块 */
function isCompactionBlock(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && (value as Record<string, unknown>).type === 'compaction';
}

/** 提取事件流中的数据负载 */
function extractEventPayloads(text: string): Record<string, unknown>[] {
  const payloads: Record<string, unknown>[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) {
      continue;
    }
    const raw = trimmed.slice(5).trim();
    if (!raw || raw === '[DONE]') {
      continue;
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === 'object' && parsed !== null) {
        payloads.push(parsed as Record<string, unknown>);
      }
    } catch {
      // 非 JSON 的事件行忽略，探针不因单行解析失败而中断
    }
  }
  return payloads;
}

/** 归并事件流中的内容块 */
function collectStreamedBlocks(payloads: Record<string, unknown>[]): Record<string, unknown>[] {
  const blocks: Record<string, unknown>[] = [];
  for (const payload of payloads) {
    const block = payload.content_block;
    if (typeof block === 'object' && block !== null) {
      blocks.push(block as Record<string, unknown>);
    }
  }
  return blocks;
}

/** 读取服务端错误信息 */
function readErrorInfo(payload: Record<string, unknown>): { errorType?: string; errorMessage?: string } {
  const error = payload.error;
  if (typeof error !== 'object' || error === null) {
    return {};
  }
  const typed = error as Record<string, unknown>;
  const info: { errorType?: string; errorMessage?: string } = {};
  if (typeof typed.type === 'string') {
    info.errorType = typed.type;
  }
  if (typeof typed.message === 'string') {
    info.errorMessage = typed.message.slice(0, 400);
  }
  return info;
}

/**
 * 解析探针响应
 *
 * 同时兼容普通 JSON 响应与事件流响应，产出结构字段与结论。
 */
export function parseAnthropicCompactionProbeResponse(params: {
  /** 端点形态标识 */
  endpointKind: string;
  /** 探测的模型标识 */
  model: string;
  /** HTTP 状态码 */
  status: number;
  /** 响应内容类型 */
  contentType: string;
  /** 响应正文 */
  bodyText: string;
}): AnthropicCompactionProbeResult {
  const streamed = params.contentType.includes('text/event-stream');
  const responseFields: string[] = [];
  const contentBlockTypes: string[] = [];
  const compactionBlockFields: string[] = [];
  let errorType: string | undefined;
  let errorMessage: string | undefined;
  let compactionSigned = false;

  /** 记录顶层字段名 */
  const pushField = (key: string): void => {
    if (!responseFields.includes(key)) {
      responseFields.push(key);
    }
  };
  /** 记录内容块类型与压缩块字段 */
  const pushBlock = (block: Record<string, unknown>): void => {
    const type = typeof block.type === 'string' ? block.type : 'unknown';
    if (!contentBlockTypes.includes(type)) {
      contentBlockTypes.push(type);
    }
    if (isCompactionBlock(block)) {
      for (const key of Object.keys(block)) {
        if (!compactionBlockFields.includes(key)) {
          compactionBlockFields.push(key);
        }
      }
      compactionSigned = typeof block.signature === 'string' && block.signature.length > 0;
    }
  };

  if (streamed) {
    const payloads = extractEventPayloads(params.bodyText);
    for (const payload of payloads) {
      for (const key of Object.keys(payload)) {
        pushField(key);
      }
      const errorInfo = readErrorInfo(payload);
      errorType = errorInfo.errorType ?? errorType;
      errorMessage = errorInfo.errorMessage ?? errorMessage;
    }
    for (const block of collectStreamedBlocks(payloads)) {
      pushBlock(block);
    }
  } else {
    let parsed: unknown;
    try {
      parsed = JSON.parse(params.bodyText);
    } catch {
      parsed = undefined;
    }
    if (typeof parsed === 'object' && parsed !== null) {
      const payload = parsed as Record<string, unknown>;
      for (const key of Object.keys(payload)) {
        pushField(key);
      }
      const errorInfo = readErrorInfo(payload);
      errorType = errorInfo.errorType;
      errorMessage = errorInfo.errorMessage;
      const content = payload.content;
      if (Array.isArray(content)) {
        for (const block of content) {
          if (typeof block === 'object' && block !== null) {
            pushBlock(block as Record<string, unknown>);
          }
        }
      }
    }
  }

  const permission: AnthropicCompactionProbePermission =
    params.status === 200 ? 'allowed' : params.status >= 400 ? 'denied' : 'unknown';
  const contract: AnthropicCompactionProbeContract =
    permission !== 'allowed'
      ? 'unknown'
      : compactionBlockFields.length > 0
        ? 'matched'
        : 'mismatch';

  const conclusion =
    permission === 'allowed'
      ? contract === 'matched'
        ? `压缩 beta 被接受并返回压缩块（字段：${compactionBlockFields.join(', ')}）`
        : '压缩 beta 被接受但未返回压缩块，契约与预期不一致'
      : permission === 'denied'
        ? `压缩 beta 请求被拒绝（HTTP ${params.status}${errorType ? ` / ${errorType}` : ''}）`
        : '压缩 beta 请求未取得确定结论';

  const result: AnthropicCompactionProbeResult = {
    endpointKind: params.endpointKind,
    model: params.model,
    status: params.status,
    contentType: params.contentType,
    streamed,
    responseFields,
    contentBlockTypes,
    compactionBlockFields,
    compactionSigned,
    permission,
    contract,
    conclusion,
  };
  if (errorType) {
    result.errorType = errorType;
  }
  if (errorMessage) {
    result.errorMessage = errorMessage;
  }
  return result;
}
