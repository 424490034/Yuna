/**
 * Claude Code 2.1.336 客户端指纹常量与 OAuth 请求头构造（纯核心，无 IO）
 *
 * 覆盖：版本常量、User-Agent、stainless 头映射、OAuth beta 列表与顺序、
 * 去重合并。具体请求改写（body/归因头）见 claudeCodeTurnCore 与 oauthRequestAdapter。
 */

/** 缺省 Claude Code 版本（可经环境变量显式覆盖） */
export const DEFAULT_CLAUDE_CODE_VERSION = '2.1.336';

/** Claude Code 内置 @anthropic-ai/sdk 版本 */
export const CLAUDE_CODE_SDK_VERSION = '0.128.0';

/** Claude Code 内置 axios 版本 */
export const CLAUDE_CODE_AXIOS_VERSION = '1.15.2';

/** Claude Code 运行时 Node 版本（stainless 头） */
export const CLAUDE_CODE_RUNTIME_VERSION = 'v26.12.1';

/** Claude Code 身份 system 段 */
export const CLAUDE_CODE_SYSTEM_INSTRUCTION =
  "You are Claude Code, Anthropic's official CLI for Claude.";

/** billing 头前缀（system 首块以它开头） */
export const CLAUDE_BILLING_HEADER_PREFIX = 'x-anthropic-billing-header:';

/** 自定义工具线上前缀（与内置工具隔离） */
export const CLAUDE_TOOL_PREFIX = '_';

/** 取生效 Claude Code 版本（环境变量显式覆盖优先） */
export function getClaudeCodeVersion(): string {
  const override = process.env.YUNA_CLAUDE_CODE_VERSION?.trim();
  return override || DEFAULT_CLAUDE_CODE_VERSION;
}

/** Claude Code CLI 入口的 User-Agent */
export function getClaudeCodeUserAgent(): string {
  return `claude-cli/${getClaudeCodeVersion()} (external, cli)`;
}

/** OAuth 请求的 Claude Code beta 常量 */
export const CLAUDE_CODE_BETA = 'claude-code-20250219';
export const OAUTH_AUTH_BETA = 'oauth-2025-04-20';
export const INTERLEAVED_THINKING_BETA = 'interleaved-thinking-2025-05-14';
export const CONTEXT_MANAGEMENT_BETA = 'context-management-2025-06-27';
export const PROMPT_CACHING_SCOPE_BETA = 'prompt-caching-scope-2026-01-05';
export const PER_TURN_CONTROL_BETA = 'per-turn-control-2026-07-01';
export const MID_CONVERSATION_TOOL_CHANGES_BETA = 'mid-conversation-tool-changes-2026-07-01';
export const TOOL_PROVENANCE_BETA = 'tool-provenance-2026-10-26';
export const THINKING_TOKEN_COUNT_BETA = 'thinking-token-count-2026-05-13';
export const MID_CONVERSATION_SYSTEM_CLEAR_AT_BETA = 'mid-conversation-system-clear-at-2026-08-21';
export const CLAUDE_CODE_SIDE_QUERY_BETA = 'claude-code-side-query-2026-09-29';
export const EFFORT_BETA = 'effort-2025-11-24';
export const STRUCTURED_OUTPUTS_BETA = 'structured-outputs-2025-12-15';
export const THINKING_BINDING_CONTROLS_BETA = 'thinking-binding-controls-2026-08-01';
export const EXTENDED_CACHE_TTL_BETA = 'extended-cache-ttl-2025-04-11';
export const CACHE_DIAGNOSIS_BETA = 'cache-diagnosis-2026-04-07';
export const CACHE_KEEPALIVE_BETA = 'cache-keepalive-2026-09-03';
export const FALLBACK_CREDIT_BETA = 'fallback-credit-2026-06-01';

/** 选择 Claude Code beta 档案的模型/请求事实 */
export interface ClaudeCodeBetaProfile {
  /** agent-loop 轮次（否则为侧查询） */
  agentRequest: boolean;
  /** 思考请求 */
  thinkingRequest: boolean;
  /** 不支持上下文管理 */
  supportsContextManagement?: boolean;
  /** 支持逐消息 effort */
  supportsPerMessageEffort?: boolean;
  /** 支持轮中工具变更 */
  supportsMidConversationToolChanges?: boolean;
  /** 支持轮次作用域 system */
  supportsTurnScopedSystem?: boolean;
  /** 支持思考绑定控制 */
  supportsThinkingBindingControls?: boolean;
  /** 请求缓存保活记录 */
  cacheKeepalive?: boolean;
  /** 断点携带 ttl:1h */
  extendedCacheTtl?: boolean;
  /** 端点拒绝 cache_control，抑制缓存 beta */
  dropPromptCacheBetas?: boolean;
}

/**
 * 构造 Claude Code 2.1.336 的 anthropic-beta 列表（按客户端发送顺序）。
 *
 * @param profile 模型/请求事实
 * @returns 有序 beta 列表
 */
export function buildClaudeCodeBetas(profile: ClaudeCodeBetaProfile): string[] {
  const { agentRequest, dropPromptCacheBetas = false } = profile;
  const thinkingTurn = agentRequest && profile.thinkingRequest;
  const betas: string[] = agentRequest ? [CLAUDE_CODE_BETA] : [];
  betas.push(OAUTH_AUTH_BETA, INTERLEAVED_THINKING_BETA);
  if (profile.supportsContextManagement !== false) betas.push(CONTEXT_MANAGEMENT_BETA);
  if (!dropPromptCacheBetas) betas.push(PROMPT_CACHING_SCOPE_BETA);
  if (profile.supportsPerMessageEffort) betas.push(PER_TURN_CONTROL_BETA);
  if (profile.supportsMidConversationToolChanges) betas.push(MID_CONVERSATION_TOOL_CHANGES_BETA);
  betas.push(TOOL_PROVENANCE_BETA, THINKING_TOKEN_COUNT_BETA);
  if (profile.supportsTurnScopedSystem) betas.push(MID_CONVERSATION_SYSTEM_CLEAR_AT_BETA);
  if (!agentRequest) betas.push(CLAUDE_CODE_SIDE_QUERY_BETA);
  if (thinkingTurn) betas.push(EFFORT_BETA);
  if (!agentRequest) betas.push(STRUCTURED_OUTPUTS_BETA);
  if (thinkingTurn && profile.supportsThinkingBindingControls) betas.push(THINKING_BINDING_CONTROLS_BETA);
  if (profile.extendedCacheTtl && !dropPromptCacheBetas) betas.push(EXTENDED_CACHE_TTL_BETA);
  betas.push(CACHE_DIAGNOSIS_BETA);
  if (agentRequest && profile.cacheKeepalive) betas.push(CACHE_KEEPALIVE_BETA);
  if (agentRequest) betas.push(FALLBACK_CREDIT_BETA);
  return betas;
}

/**
 * 有序合并 beta 列表并去重（base 在前，extras 在后）。
 *
 * @param base 基础列表
 * @param extras 追加列表
 * @returns 去重后的逗号串
 */
export function buildBetaHeader(
  base: readonly string[],
  extras: readonly string[],
): string {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const beta of [...base, ...extras]) {
    const trimmed = beta.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }
  return result.join(',');
}

/** Node 平台标识映射为 stainless wire 值 */
export function mapStainlessOs(platform: string): string {
  switch (platform.toLowerCase()) {
    case 'darwin':
      return 'MacOS';
    case 'windows':
    case 'win32':
      return 'Windows';
    case 'linux':
      return 'Linux';
    case 'freebsd':
      return 'FreeBSD';
    default:
      return `Other::${platform.toLowerCase()}`;
  }
}

/** Node 架构标识映射为 stainless wire 值 */
export function mapStainlessArch(arch: string): string {
  switch (arch.toLowerCase()) {
    case 'amd64':
    case 'x64':
      return 'x64';
    case 'arm64':
    case 'aarch64':
      return 'arm64';
    case '386':
    case 'x86':
    case 'ia32':
      return 'x86';
    default:
      return `other::${arch.toLowerCase()}`;
  }
}

/** Claude Code 静态 stainless 头（随运行环境） */
export function buildClaudeStainlessHeaders(env: {
  platform: string;
  arch: string;
}): Record<string, string> {
  return {
    'x-stainless-arch': mapStainlessArch(env.arch),
    'x-stainless-lang': 'js',
    'x-stainless-os': mapStainlessOs(env.platform),
    'x-stainless-package-version': CLAUDE_CODE_SDK_VERSION,
    'x-stainless-retry-count': '0',
    'x-stainless-runtime': 'node',
    'x-stainless-runtime-version': CLAUDE_CODE_RUNTIME_VERSION,
    'x-stainless-timeout': '600',
  };
}

/** 判断 URL 是否官方 Anthropic API（缺省视为官方） */
export function isOfficialAnthropicBaseUrl(baseUrl?: string): boolean {
  if (!baseUrl) {
    return true;
  }
  const lower = baseUrl.toLowerCase().replace(/\/+$/, '');
  return (
    lower === 'https://api.anthropic.com' ||
    lower.startsWith('https://api.anthropic.com/')
  );
}
