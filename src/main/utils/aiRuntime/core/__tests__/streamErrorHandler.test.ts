/**
 * @jest-environment node
 */
// info streamErrorHandler 单元测试
// info 覆盖：上游原始错误详情（detail）与状态码透出，供错误事件与界面和日志同口径展示

import {
  classifyStreamError,
  describeStreamError,
  ERROR_FALLBACK_REASON_MAX_CHARS,
} from '../streamErrorHandler';
import { isChromiumTransientNetError } from '../networkErrorCopy';
import { AiRuntimeError } from '../types';

/** 构造带状态码的错误对象（模拟 SDK 抛出的 HTTP 错误） */
function errWithStatus(status: number, message: string): Error {
  const e = new Error(message);
  (e as Error & { status?: number }).status = status;
  return e;
}

describe('describeStreamError 上游详情透出', () => {
  it('带 4xx 状态的普通错误 → 分类文案 + 保留上游原文 detail + 状态码', () => {
    const raw =
      'HTTP 400: {"error":{"message":"Request is missing x-opencode-session and cannot be routed efficiently."}}';
    const desc = describeStreamError(errWithStatus(400, raw));
    expect(desc.statusCode).toBe(400);
    // info detail 必须含上游原文，界面展开时才能看到真实原因（而非只剩通用中文提示）
    expect(desc.detail).toContain('missing x-opencode-session');
  });

  it('5xx 服务端错误 → 可重试标记与上游详情同时保留', () => {
    const desc = describeStreamError(errWithStatus(503, 'upstream 503 body: no available channel'));
    expect(desc.statusCode).toBe(503);
    expect(desc.retryable).toBe(true);
    expect(desc.detail).toContain('no available channel');
  });

  it('已是 AiRuntimeError 时原样透传 detail 与状态码（不重复分类）', () => {
    const err = new AiRuntimeError(
      'AIRUNTIME_SERVER_ERROR',
      'AI 服务暂时不可用，请稍后重试',
      'upstream 503 body',
      true,
      503,
    );
    const desc = describeStreamError(err);
    expect(desc.code).toBe('AIRUNTIME_SERVER_ERROR');
    expect(desc.statusCode).toBe(503);
    expect(desc.detail).toBe('upstream 503 body');
  });

  it('AI SDK 无产出包装错误按 cause 还原底层 AiRuntimeError（不误判网络中断）', () => {
    const inner = new AiRuntimeError(
      'UNKNOWN',
      'provider "workbuddy-global" model "m" does not support reasoning effort "high"',
      'code=UNKNOWN',
      false,
    );
    const wrapped = Object.assign(new Error('No output generated. Check the stream for errors.'), {
      name: 'AI_NoOutputGeneratedError',
      cause: inner,
    });
    const desc = describeStreamError(wrapped);
    expect(desc.code).toBe('UNKNOWN');
    expect(desc.retryable).toBe(false);
    expect(desc.detail).toBe('code=UNKNOWN');
    expect(desc.message).toContain('does not support reasoning effort');
  });

  it('AI SDK 重试耗尽包装按 lastError 还原底层 AiRuntimeError', () => {
    const inner = new AiRuntimeError('UNKNOWN', '插件模型适配器真实报错', 'code=UNKNOWN', false);
    const wrapped = Object.assign(new Error('Failed after 3 attempts'), {
      name: 'AI_RetryError',
      lastError: inner,
    });
    const desc = describeStreamError(wrapped);
    expect(desc.code).toBe('UNKNOWN');
    expect(desc.detail).toBe('code=UNKNOWN');
    expect(desc.message).toBe('插件模型适配器真实报错');
  });

  it('非 Error 的结构化伪错误对象 → 仍能取到 message 作为 detail', () => {
    const desc = describeStreamError({ message: 'stream aborted by provider', statusCode: 400 });
    expect(desc.statusCode).toBe(400);
    expect(desc.detail).toContain('stream aborted by provider');
  });
});

describe('describeStreamError 上游错误壳解析', () => {
  it('Anthropic 壳（无状态码）→ 用户消息携带上游 type 与 message 原文', () => {
    const raw =
      '{"type":"error","error":{"type":"ModelProtocolUnsupported","message":"Model does not support this protocol."}}';
    const desc = describeStreamError(raw);
    expect(desc.message).toContain('ModelProtocolUnsupported');
    expect(desc.message).toContain('Model does not support this protocol.');
    // info detail 保留原始 JSON 全文，界面展开可回溯
    expect(desc.detail).toContain('ModelProtocolUnsupported');
  });

  it('403 + RegionError 壳 → 认证分类保持，消息透出地区原因', () => {
    const raw =
      'HTTP 403: {"type":"error","error":{"type":"RegionError","message":"This model is not available in your country"}}';
    const desc = describeStreamError(errWithStatus(403, raw));
    expect(desc.code).toBe('AIRUNTIME_UNAUTHORIZED');
    expect(desc.statusCode).toBe(403);
    expect(desc.message).toContain('RegionError');
    expect(desc.message).toContain('This model is not available in your country');
  });

  it('OpenAI 壳（400）→ 消息携带上游 server_error 明细', () => {
    const raw =
      '{"error":{"type":"server_error","message":"Upstream request failed: Invalid credential"}}';
    const desc = describeStreamError(errWithStatus(400, raw));
    expect(desc.statusCode).toBe(400);
    expect(desc.message).toContain('server_error');
    expect(desc.message).toContain('Upstream request failed: Invalid credential');
  });

  it('429 限流 + 错误壳 → 分类码不变，壳信息进 detail', () => {
    const raw =
      '{"error":{"type":"rate_limit_error","message":"Too many requests"}}';
    const desc = describeStreamError(errWithStatus(429, raw));
    expect(desc.code).toBe('AIRUNTIME_RATE_LIMITED');
    expect(desc.retryable).toBe(true);
    expect(desc.detail).toContain('rate_limit_error');
  });

  it('非 JSON 普通错误 → 行为不变（回归）', () => {
    const desc = describeStreamError(errWithStatus(400, 'plain bad request text'));
    expect(desc.message).toContain('HTTP 400');
    expect(desc.detail).toBe('plain bad request text');
  });
});

describe('describeStreamError 网络错误文案区分（A2.5）', () => {
  it('DNS 解析失败（ENOTFOUND）→ 域名解析专属文案，不再是通用超时文案', () => {
    const cause = new TypeError('getaddrinfo ENOTFOUND api.example.com');
    (cause as Error & { code?: string }).code = 'ENOTFOUND';
    const wrapped = new TypeError('fetch failed');
    (wrapped as { cause?: unknown }).cause = cause;
    const desc = describeStreamError(wrapped);
    expect(desc.code).toBe('AIRUNTIME_NETWORK_ERROR');
    expect(desc.message).toContain('域名解析失败');
    expect(desc.message).not.toContain('AI 调用超时');
  });

  it('连接拒绝（ECONNREFUSED）→ 拒绝连接专属文案', () => {
    const err = new Error('connect ECONNREFUSED 127.0.0.1:443');
    (err as Error & { code?: string }).code = 'ECONNREFUSED';
    const desc = describeStreamError(err);
    expect(desc.code).toBe('AIRUNTIME_NETWORK_ERROR');
    expect(desc.message).toContain('拒绝连接');
  });

  it('网络不可达（ENETUNREACH）→ 离线专属文案', () => {
    const desc = describeStreamError(new Error('connect ENETUNREACH 1.2.3.4:443'));
    expect(desc.code).toBe('AIRUNTIME_NETWORK_ERROR');
    expect(desc.message).toContain('网络不可达');
  });

  it('超时（timeout 文案）→ 保持既有通用超时文案', () => {
    const desc = describeStreamError(new Error('Request timed out'));
    expect(desc.message).toBe('AI 调用超时，请检查网络后重试');
  });

  it('不可判定网络错误（裸 fetch failed）→ 回落既有通用文案', () => {
    const desc = describeStreamError(new TypeError('fetch failed'));
    expect(desc.code).toBe('AIRUNTIME_NETWORK_ERROR');
    expect(desc.message).toBe('AI 调用超时，请检查网络后重试');
  });

  it('分类码与重试判定不回归：网络错误仍 AIRUNTIME_NETWORK_ERROR 且可重试', () => {
    const desc = describeStreamError(new Error('getaddrinfo EAI_AGAIN api.example.com'));
    expect(desc.code).toBe('AIRUNTIME_NETWORK_ERROR');
    expect(desc.retryable).toBe(true);
  });

  it('cause 链保留：classifyStreamError 抛出的分类错误挂底层原始错误', () => {
    const cause = new TypeError('getaddrinfo ENOTFOUND api.example.com');
    (cause as Error & { code?: string }).code = 'ENOTFOUND';
    const wrapped = new TypeError('fetch failed');
    (wrapped as { cause?: unknown }).cause = cause;
    expect(() => classifyStreamError(wrapped, 100)).toThrow(AiRuntimeError);
    let thrown: unknown;
    try {
      classifyStreamError(wrapped, 100);
    } catch (e) {
      thrown = e;
    }
    const classified = thrown as AiRuntimeError;
    expect(classified.cause).toBe(wrapped);
    expect((classified.cause as { cause?: unknown }).cause).toBe(cause);
    expect(classified.message).toContain('域名解析失败');
  });

  it('detail 行为兼容：网络错误 detail 含原始错误全文', () => {
    const raw = 'connect ECONNREFUSED 127.0.0.1:443';
    const desc = describeStreamError(new Error(raw));
    expect(desc.detail).toBe(raw);
  });
});

describe('describeStreamError 空流产出瞬态分类', () => {
  it('SDK 空流兜底（No output generated）→ 瞬态可重试', () => {
    // info 流无正文即结束时 SDK 以空产出错误兜底；无可见产出重放安全，须判可重试
    const desc = describeStreamError(
      new Error('No output generated. Check the stream for errors.'),
    );
    expect(desc.retryable).toBe(true);
    expect(desc.code).toBe('AIRUNTIME_NETWORK_ERROR');
  });

  it('空产出文案变体（no output generated / empty response）→ 同口径可重试', () => {
    expect(describeStreamError(new Error('no output generated')).retryable).toBe(true);
    expect(describeStreamError(new Error('empty response from upstream')).retryable).toBe(true);
    expect(describeStreamError(new Error('no response data received')).retryable).toBe(true);
  });

  it('无状态码无关键词的未知错误 → 兜底反转归网络瞬态可重试', () => {
    // info 传输重试耗尽后到达兜底的是五花八门的残差错误（Failed to fetch 类），
    // info 正向枚举永远漏网 → 默认按瞬态网络错误可重试（确定性排除见后续用例）
    const desc = describeStreamError(new Error('some provider weirdness'));
    expect(desc.retryable).toBe(true);
    expect(desc.code).toBe('AIRUNTIME_NETWORK_ERROR');
    expect(desc.message).toBe('AI 连接中断，请重试');
  });

  it('Failed to fetch（Electron net.fetch 断流形态）→ 归网络瞬态可重试', () => {
    const desc = describeStreamError(new TypeError('Failed to fetch'));
    expect(desc.retryable).toBe(true);
    expect(desc.code).toBe('AIRUNTIME_NETWORK_ERROR');
  });

  it('确定性 Chromium 码（无效 URL/主动中止）→ 保持终态兜底不反转', () => {
    // info 家族兜底判瞬态的排除码到达兜底时仍为终态：重放同结果，重试无益
    for (const msg of ['net::ERR_INVALID_URL', 'net::ERR_ABORTED']) {
      const desc = describeStreamError(new Error(msg));
      expect(desc.retryable).toBe(false);
      expect(desc.code).toBe('AIRUNTIME_TOOL_CALL_FAILED');
    }
  });

  it('上游结构化错误壳（无状态码）→ 保持终态兜底不反转', () => {
    // info provider 明确拒绝语义（如 ModelProtocolUnsupported）重放必然复现，壳即确定性证据
    const raw =
      '{"type":"error","error":{"type":"ModelProtocolUnsupported","message":"Model does not support this protocol."}}';
    const desc = describeStreamError(raw);
    expect(desc.retryable).toBe(false);
  });

  it('用户主动中止（AbortError 形态）→ 保持终态兜底不反转', () => {
    const desc = describeStreamError(new DOMException('The user aborted a request.', 'AbortError'));
    expect(desc.retryable).toBe(false);
    expect(desc.code).toBe('AIRUNTIME_TOOL_CALL_FAILED');
  });

  it('无状态码无壳的认证残差（不含 unauthorized 字样）→ 反转为可重试（固定取舍）', () => {
    // info 负面清单设计的既定取舍：此类罕见残差先付有界重试代价（重试/回退链耗尽后仍终态），
    // info 换取未知瞬态形态全部自愈——本用例固定该行为，防止后续无声回退为正向枚举
    const desc = describeStreamError(new Error('invalid api key'));
    expect(desc.retryable).toBe(true);
    expect(desc.code).toBe('AIRUNTIME_NETWORK_ERROR');
  });
});

describe('HTTP 状态码提取：消息模式与 cause 链走查（对齐 omp status 提取口径）', () => {
  it('消息携带 HTTP 状态码（无结构化字段）→ 按状态分类为 4xx 终态', () => {
    // info SDK 包装丢失状态字段时，消息中的状态码是确定性证据：反转兜底不得吞掉 4xx 终态
    const desc = describeStreamError(new Error('request failed with HTTP 400: bad payload'));
    expect(desc.statusCode).toBe(400);
    expect(desc.retryable).toBe(false);
  });

  it('消息携带 5xx 状态码 → 服务端错误可重试', () => {
    const desc = describeStreamError(new Error('gateway returned HTTP 503'));
    expect(desc.statusCode).toBe(503);
    expect(desc.retryable).toBe(true);
    expect(desc.code).toBe('AIRUNTIME_SERVER_ERROR');
  });

  it('error (429) 形态 → 限流分类', () => {
    const desc = describeStreamError(new Error('request failed, error (429)'));
    expect(desc.statusCode).toBe(429);
    expect(desc.message).toContain('过于频繁');
  });

  it('cause 链携带结构化状态码 → 走查透传', () => {
    const cause = errWithStatus(503, 'upstream down');
    const e = new Error('fetch failed', { cause });
    const desc = describeStreamError(e);
    expect(desc.statusCode).toBe(503);
    expect(desc.retryable).toBe(true);
  });

  it('response.status 结构化字段 → 透传', () => {
    const e = new Error('bad gateway');
    (e as unknown as { response: { status: number } }).response = { status: 502 };
    const desc = describeStreamError(e);
    expect(desc.statusCode).toBe(502);
    expect(desc.retryable).toBe(true);
  });

  it('消息中的普通大数字不误提取为状态码', () => {
    const desc = describeStreamError(new Error('maximum prompt length is 200000 tokens'));
    expect(desc.statusCode).toBeUndefined();
  });
});

describe('describeStreamError Chromium 网络栈瞬态分类（net::ERR_*）', () => {
  it('net::ERR_CONNECTION_REFUSED → 网络错误可重试 + 拒绝连接专属文案', () => {
    // info Electron net 栈以 net::ERR_* 冒泡，不携带 ECONNREFUSED 等 errno 形态
    const desc = describeStreamError(new Error('net::ERR_CONNECTION_REFUSED'));
    expect(desc.code).toBe('AIRUNTIME_NETWORK_ERROR');
    expect(desc.retryable).toBe(true);
    expect(desc.message).toContain('拒绝连接');
  });

  it('瞬态连接类（RESET/CLOSED/TIMED_OUT）→ 同口径可重试', () => {
    expect(describeStreamError(new Error('net::ERR_CONNECTION_RESET')).retryable).toBe(true);
    expect(describeStreamError(new Error('net::ERR_CONNECTION_CLOSED')).retryable).toBe(true);
    expect(describeStreamError(new Error('net::ERR_TIMED_OUT')).retryable).toBe(true);
    expect(describeStreamError(new Error('net::ERR_EMPTY_RESPONSE')).retryable).toBe(true);
  });

  it('非瞬态 Chromium 错误（无效 URL）→ 保持通用兜底不可重试', () => {
    const desc = describeStreamError(new Error('net::ERR_INVALID_URL'));
    expect(desc.retryable).toBe(false);
    expect(desc.code).toBe('AIRUNTIME_TOOL_CALL_FAILED');
  });

  it('net::ERR_FAILED（代理/网关断流泛化形态）→ 归网络瞬态可重试', () => {
    // info 代理 tunnel 断流/长 SSE 连接被切时 SimpleURLLoader 报泛化 ERR_FAILED（无 errno 对应）
    const desc = describeStreamError(new Error('net::ERR_FAILED'));
    expect(desc.code).toBe('AIRUNTIME_NETWORK_ERROR');
    expect(desc.retryable).toBe(true);
    expect(desc.message).toBe('AI 连接中断，请重试');
  });

  it('HTTP/2 协议错误、代理隧道断开、chunked 提前结束 → 归网络瞬态可重试', () => {
    for (const msg of [
      'net::ERR_HTTP2_PROTOCOL_ERROR',
      'net::ERR_PROXY_CONNECTION_FAILED',
      'net::ERR_TUNNEL_CONNECTION_FAILED',
      'net::ERR_INCOMPLETE_CHUNKED_ENCODING',
    ]) {
      expect(describeStreamError(new Error(msg)).retryable).toBe(true);
    }
  });

  it('未收录的新 net::ERR_* 码 → 家族兜底归网络瞬态', () => {
    const desc = describeStreamError(new Error('net::ERR_SOME_NEW_TRANSIENT_CODE'));
    expect(desc.code).toBe('AIRUNTIME_NETWORK_ERROR');
    expect(desc.retryable).toBe(true);
  });

  it('确定性证书错误 → TLS 专属分类（终态不重试，不再落通用兜底）', () => {
    const desc = describeStreamError(new Error('net::ERR_CERT_AUTHORITY_INVALID'));
    expect(desc.code).toBe('AIRUNTIME_TLS_ERROR');
    expect(desc.retryable).toBe(false);
  });

  it('主动中止（net::ERR_ABORTED）→ 不归网络瞬态（保持终态失败兜底）', () => {
    const desc = describeStreamError(new Error('net::ERR_ABORTED'));
    expect(desc.code).toBe('AIRUNTIME_TOOL_CALL_FAILED');
    expect(desc.retryable).toBe(false);
  });
});

describe('isChromiumTransientNetError 家族兜底直测', () => {
  it('无 ERR 码文本 → false（不误伤非 Chromium 错误）', () => {
    expect(isChromiumTransientNetError('ECONNRESET connection reset by peer')).toBe(false);
    expect(isChromiumTransientNetError('some provider weirdness')).toBe(false);
    expect(isChromiumTransientNetError('')).toBe(false);
  });

  it('混合码：存在任一非确定性码 → 判瞬态（every 语义）', () => {
    expect(isChromiumTransientNetError('net::ERR_CERT_DATE_INVALID net::ERR_SOME_UNKNOWN_Y')).toBe(true);
  });

  it('全部确定性码 → false', () => {
    expect(isChromiumTransientNetError('net::ERR_CERT_DATE_INVALID net::ERR_BLOCKED_BY_CLIENT')).toBe(false);
  });

  it('重定向/代理认证等确定性码 → false', () => {
    for (const msg of [
      'net::ERR_TOO_MANY_REDIRECTS',
      'net::ERR_INVALID_AUTH_CREDENTIALS',
      'net::ERR_CLEARTEXT_NOT_PERMITTED',
    ]) {
      expect(isChromiumTransientNetError(msg)).toBe(false);
    }
  });
});

describe('describeStreamError 结构化维度扩展（对齐 omp flags 设计）', () => {
  it('TLS 证书验证失败 → 专属文案 + 不可重试（终态确定性）', () => {
    for (const msg of [
      'net::ERR_CERT_AUTHORITY_INVALID',
      'unable to verify the first certificate',
      'self-signed certificate in certificate chain',
    ]) {
      const desc = describeStreamError(new Error(msg));
      expect(desc.code).toBe('AIRUNTIME_TLS_ERROR');
      expect(desc.retryable).toBe(false);
      expect(desc.message).toContain('TLS');
      expect(desc.flags?.tls).toBe(true);
    }
  });

  it('403 账户/组织政策拒绝 → AccountPolicy 分类（非认证失败语义）', () => {
    for (const msg of [
      'OAuth authentication is currently not allowed for this organization',
      'HTTP 403: {"type":"error","error":{"type":"permission_error","message":"Request not allowed"}}',
    ]) {
      const desc = describeStreamError(new Error(msg));
      expect(desc.code).toBe('AIRUNTIME_ACCOUNT_POLICY');
      expect(desc.retryable).toBe(false);
      expect(desc.flags?.accountPolicy).toBe(true);
    }
  });

  it('普通 403（无政策文案）→ 保持认证失败分类（回归）', () => {
    const desc = describeStreamError(errWithStatus(403, 'HTTP 403: Forbidden'));
    expect(desc.code).toBe('AIRUNTIME_UNAUTHORIZED');
    expect(desc.flags?.accountPolicy).toBeUndefined();
  });

  it('内容安全拦截 → ContentBlocked 终态分类 + 专属文案', () => {
    for (const msg of [
      'HTTP 400: content_filter: response blocked by safety system',
      'request rejected due to content policy violation',
      'content blocked by provider moderation',
    ]) {
      const desc = describeStreamError(new Error(msg));
      expect(desc.code).toBe('AIRUNTIME_CONTENT_BLOCKED');
      expect(desc.retryable).toBe(false);
      expect(desc.flags?.contentBlocked).toBe(true);
    }
  });

  it('5xx + moderation 类文案 → 保持 SERVER_ERROR 可重试（不被 ContentBlocked 误吞）', () => {
    const desc = describeStreamError(errWithStatus(500, 'internal error in moderation service'));
    expect(desc.code).toBe('AIRUNTIME_SERVER_ERROR');
    expect(desc.retryable).toBe(true);
    // info flags 为文本级形态标记（detected），处置由分类分支的状态码门控决定
  });

  it('模型输出畸形工具调用 → 可重试（重放自愈）', () => {
    for (const msg of [
      'malformed function call: arguments do not match schema',
      'unexpected_tool_call emitted by model',
    ]) {
      const desc = describeStreamError(new Error(msg));
      expect(desc.retryable).toBe(true);
      expect(desc.flags?.malformedFunctionCall).toBe(true);
    }
  });

  it('provider 返回 error finish_reason → 可重试瞬态', () => {
    const desc = describeStreamError(
      new Error('Provider returned error finish_reason: error'),
    );
    expect(desc.retryable).toBe(true);
    expect(desc.flags?.providerFinishError).toBe(true);
  });

  it('Responses 过期 item 引用 → 可重试瞬态（StaleResponsesItem）', () => {
    const desc = describeStreamError(
      new Error("Item with id 'resp_abc123' not found. Check previous response id."),
    );
    expect(desc.retryable).toBe(true);
    expect(desc.flags?.staleResponsesItem).toBe(true);
  });

  it('网关 flaky 400 登记表命中 → 可重试（重放成功同口径）', () => {
    for (const msg of [
      'HTTP 400: The provided URL does not appear to be valid',
      'HTTP 400: Floating point NaN (not-a-number) is detected in generation',
    ]) {
      const desc = describeStreamError(errWithStatus(400, msg));
      expect(desc.code).toBe('AIRUNTIME_SERVER_ERROR');
      expect(desc.retryable).toBe(true);
    }
  });

  it('thought-only 空输出 → EmptyResponse 维度标记（可重试）', () => {
    const desc = describeStreamError(
      new Error('thought-only response without final output'),
    );
    expect(desc.retryable).toBe(true);
    expect(desc.flags?.emptyResponse).toBe(true);
  });
});

describe('兜底错误消息长度上限', () => {
  it('原始原因上限为 1000 字符（不再截到 200）', () => {
    expect(ERROR_FALLBACK_REASON_MAX_CHARS).toBe(1000);
  });

  it('兜底文案保留 200 字符以上的原始原因', () => {
    const detail = 'x'.repeat(600);
    const desc = describeStreamError(new Error(`net::ERR_ABORTED ${detail}`));
    expect(desc.message).toContain(detail);
    expect(desc.message.length).toBeGreaterThan(300);
  });
});

describe('签名内容拒绝（P0-04）', () => {
  it('anthropic 400 签名拒绝产出标志并改写稳定 code', () => {
    const desc = describeStreamError(
      errWithStatus(400, '400 compaction_content_mismatch'),
      'anthropic-messages',
    );
    expect(desc.flags?.signedContentRejection).toBe(true);
    expect(desc.code).toBe('AIRUNTIME_SIGNED_CONTENT_REJECTED');
  });

  it('非 anthropic 同文案不置签名标志（避免误吞合法回退）', () => {
    const desc = describeStreamError(
      errWithStatus(400, '400 compaction_content_mismatch'),
      'openai-responses',
    );
    expect(desc.flags?.signedContentRejection).toBe(false);
  });
});

describe('推理抽取拒答结束明细透出（P0-03）', () => {
  it('从错误 stopDetails 读取 reasoning_extraction 分类并置结构化标志', () => {
    const error = new AiRuntimeError(
      'AIRUNTIME_CONTENT_BLOCKED',
      '内容被安全策略拦截，请调整提问内容后重试',
      'upstream stop details',
      false,
      400,
      undefined,
      { stopDetails: { type: 'refusal', category: 'reasoning_extraction' } },
    );
    const desc = describeStreamError(error, 'anthropic-messages');
    expect(desc.stopDetails?.category).toBe('reasoning_extraction');
    expect(desc.flags?.reasoningExtraction).toBe(true);
  });

  it('无结束明细时不置推理抽取标志', () => {
    const desc = describeStreamError(new Error('plain failure'));
    expect(desc.stopDetails).toBeUndefined();
    expect(desc.flags?.reasoningExtraction).toBeUndefined();
  });
});
