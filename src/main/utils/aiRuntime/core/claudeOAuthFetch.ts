/**
 * claudeOAuthFetch — Claude OAuth 请求形态适配 fetch 工厂（洋葱圈 Core 层）
 *
 * 面向 Claude Code 2.1.336 的请求形态：
 * - Bearer 鉴权（禁 x-api-key）+ ?beta=true 查询参数；
 * - 有序 beta 列表 + UA/stainless/x-claude-* 归因头；
 * - body 归因改写（billing 系统块、diagnostics、metadata.user_id）见 claudeOAuthBodyCore；
 * - billing 头 cch 计费证明改写见 claudeCchCore（按未压缩体计算并就位替换）。
 *
 * 响应侧 Anthropic OAuth 返回标准 messages SSE，对 AI SDK 透传即可。
 */

import { randomUUID } from 'node:crypto';
import { aiLogger } from '../../logger';
import { rebindClaudeAccountMetadataUserId } from './providerAccountIdentityCore';
import {
  buildBetaHeader,
  buildClaudeCodeBetas,
  buildClaudeStainlessHeaders,
  getClaudeCodeUserAgent,
} from './claudeCodeFingerprintCore';
import { claudeCodeTurnHeaders, type ClaudeCodeTurn } from './claudeCodeTurnCore';
import {
  rewriteClaudeOAuthBody,
  type ClaudeOAuthPayload,
} from './claudeOAuthBodyCore';
import { patchClaudeCch } from './claudeCchCore';

/** claude OAuth 访问令牌特征 */
export function isClaudeOAuthAccessToken(token: string | undefined | null): boolean {
  return String(token ?? '').includes('sk-ant-oat');
}

/** 进程级安装标识（同一进程内设备身份稳定，跨重启由安装目录另行覆盖） */
const RUNTIME_INSTALL_ID = randomUUID();

/** 进程级默认会话标识（未注入会话时避免每次请求随机漂移） */
const RUNTIME_CLAUDE_SESSION_ID = randomUUID();

/** Claude OAuth 身份选项 */
export interface ClaudeOAuthIdentityOptions {
  /** 安装标识（缺省进程级常量） */
  installId?: string;
  /** 会话标识读取（缺省进程级常量） */
  sessionId?: () => string | undefined;
  /** 服务账户键读取（缺省按 Authorization 凭证派生） */
  accountKey?: () => string | undefined;
}

/** 取安装标识（供轮换侧重绑复用同一派生域） */
export function getClaudeIdentityInstallId(): string {
  return RUNTIME_INSTALL_ID;
}

/**
 * 轮换后重绑 Claude 请求体里的元数据身份
 *
 * @param body 原始请求体
 * @param accountKey 目标服务账户键
 * @param sessionId 可选会话覆盖
 * @returns 重绑后的请求体
 */
export function rebindClaudeOAuthRequestBodyIdentity(
  body: string,
  accountKey: string,
  sessionId?: string,
): string {
  if (!body.trim().startsWith('{')) {
    return body;
  }
  try {
    const payload = JSON.parse(body) as { metadata?: { user_id?: unknown } };
    const userId = payload.metadata?.user_id;
    if (typeof userId !== 'string' || userId.length === 0) {
      return body;
    }
    const nextUserId = rebindClaudeAccountMetadataUserId(userId, {
      installId: RUNTIME_INSTALL_ID,
      accountKey,
      ...(sessionId?.trim() ? { sessionId } : {}),
    });
    if (nextUserId === userId) {
      return body;
    }
    payload.metadata = { ...(payload.metadata ?? {}), user_id: nextUserId };
    return JSON.stringify(payload);
  } catch {
    return body;
  }
}

/** 取当前生效的服务账户键（显式注入优先，否则用 Bearer 凭证） */
function resolveServingAccountKey(
  options: ClaudeOAuthIdentityOptions | undefined,
  bearer: string,
): string {
  const explicit = options?.accountKey?.()?.trim();
  if (explicit) {
    return explicit;
  }
  const token = bearer.toLowerCase().startsWith('bearer ')
    ? bearer.slice('bearer '.length).trim()
    : bearer.trim();
  return token;
}

/** 取当前生效的会话标识（显式注入优先，否则进程级常量） */
function resolveIdentitySessionId(options: ClaudeOAuthIdentityOptions | undefined): string {
  const explicit = options?.sessionId?.()?.trim();
  return explicit || RUNTIME_CLAUDE_SESSION_ID;
}

/**
 * claude OAuth 请求 fetch 适配（Claude Code 2.1.336 形态）。
 *
 * @param baseFetch 内层 fetch
 * @param identity 安装/会话/账户身份选项
 * @returns 适配后的 fetch
 */
export function createClaudeOAuthFetch(
  baseFetch: typeof fetch = fetch,
  identity?: ClaudeOAuthIdentityOptions,
): typeof fetch {
  return (async (
    input: string | URL | globalThis.Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    // info 追加 beta=true 查询参数（幂等）
    const targetUrl = url.includes('beta=true') ? url : `${url}${url.includes('?') ? '&' : '?'}beta=true`;
    const headers = new Headers(init?.headers ?? undefined);
    // info Bearer 鉴权替代 x-api-key（OAuth 端点不接受 x-api-key 携带 OAuth token）
    const authHeader = headers.get('authorization') ?? '';
    const bearer = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader
      : `Bearer ${headers.get('x-api-key') ?? ''}`;
    headers.delete('x-api-key');
    headers.set('authorization', bearer);
    const sessionId = resolveIdentitySessionId(identity);
    // info 解析 body 以推导归因（未解析时退化为仅补请求头）
    let body = typeof init?.body === 'string' ? init.body : undefined;
    let payload: ClaudeOAuthPayload | undefined;
    if (body && body.trim().startsWith('{')) {
      try {
        payload = JSON.parse(body) as ClaudeOAuthPayload;
      } catch {
        payload = undefined;
      }
    }
    let turn: ClaudeCodeTurn = { requestClass: 'main', toolsUsed: '[]' };
    if (payload) {
      const rewritten = rewriteClaudeOAuthBody({
        payload,
        url,
        sessionId,
        installId: identity?.installId?.trim() || RUNTIME_INSTALL_ID,
        accountKey: resolveServingAccountKey(identity, bearer),
      });
      body = rewritten.body;
      turn = rewritten.turn;
    }
    // info billing 头 cch 占位按未压缩体计算并就地改写；非 billing 请求或定位失败时保持原样
    if (body) {
      const cchResult = patchClaudeCch(body);
      if (cchResult.status === 'patched') {
        body = cchResult.body;
      } else if (cchResult.status === 'unanchored') {
        aiLogger.warn('[claudeOAuthFetch] cch 占位存在但无法定位，本次发送未证明请求');
      }
    }
    // info 有序合并 Claude Code beta 列表与 SDK 侧已有 flags（去重）
    const existingBeta = (headers.get('anthropic-beta') ?? '')
      .split(',')
      .map((flag) => flag.trim())
      .filter(Boolean);
    const betaHeader = buildBetaHeader(
      buildClaudeCodeBetas({ agentRequest: true, thinkingRequest: true }),
      existingBeta,
    );
    if (betaHeader) {
      headers.set('anthropic-beta', betaHeader);
    }
    // info UA 与归因头：非 claude-cli UA 归位为 CLI 指纹
    const incomingUserAgent = headers.get('user-agent') ?? '';
    if (!incomingUserAgent.toLowerCase().startsWith('claude-cli')) {
      headers.set('user-agent', getClaudeCodeUserAgent());
    }
    headers.set('x-app', 'cli');
    for (const [key, value] of Object.entries(
      buildClaudeStainlessHeaders({ platform: process.platform, arch: process.arch }),
    )) {
      headers.set(key, value);
    }
    for (const [key, value] of Object.entries(claudeCodeTurnHeaders(turn))) {
      headers.set(key, value);
    }
    headers.set('connection', 'keep-alive');
    const nextInit: RequestInit = {
      ...init,
      headers,
      ...(body !== undefined ? { body } : {}),
    };
    return baseFetch(targetUrl, nextInit);
  }) as unknown as typeof fetch;
}
