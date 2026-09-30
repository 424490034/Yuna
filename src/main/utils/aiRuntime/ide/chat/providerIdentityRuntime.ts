/**
 * providerIdentity 主进程运行时纯核心（与渲染层 providerIdentitySettings 语义一致）：
 * 身份预设解析、User-Agent 格式化、请求头构造与系统提示前缀注入。
 * 供 IDE 聊天链路在模型请求构造时应用「通用 → 身份预设」设置。
 */

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { isLatin1HeaderValue } from '../../../httpHeaderSafety';

export type ProviderIdentityPreset =
  | 'yuna-default'
  | 'antigravity'
  | 'claude-code'
  | 'codex'
  | 'opencode'
  | 'custom'
  | 'inherit';

/** 额外请求头（custom 预设追加发送） */
export type ProviderIdentityExtraHeader = {
  id: string;
  name: string;
  value: string;
};

export type ProviderIdentitySettings = {
  preset?: ProviderIdentityPreset;
  userAgentProduct?: string;
  entrypoint?: string;
  /** x-app 头的 key 名（仅 custom 预设消费） */
  appHeaderName?: string;
  appHeaderValue?: string;
  /** x-client-app 头的 key 名（仅 custom 预设消费） */
  clientAppHeaderName?: string;
  clientAppValue?: string;
  /** 会话头 key 名（仅 custom 预设消费；其余预设由指纹固定） */
  sessionHeaderName?: string;
  systemPromptPrefix?: string;
  /** 任意追加请求头（仅 custom 预设消费） */
  extraHeaders?: ProviderIdentityExtraHeader[];
  /** 流式请求是否携带 stream_options.include_usage（仅 opencode 预设消费） */
  streamIncludeUsage?: boolean;
};

export type ResolvedProviderIdentitySettings = {
  preset: ProviderIdentityPreset;
  userAgentMode: 'generic' | 'antigravity' | 'claude-code' | 'codex' | 'opencode';
  userAgentProduct: string;
  entrypoint: string;
  appHeaderName: string;
  appHeaderValue: string;
  clientAppHeaderName: string;
  clientAppValue: string;
  sessionHeaderName: string;
  systemPromptPrefix: string;
  anthropicMetadataMode: 'yuna' | 'claude-code';
  /** 上游 originator 头可选值（Codex 使用） */
  originatorHeaderValue?: string;
  /** 追加请求头（custom 预设；其余预设恒空） */
  extraHeaders: ProviderIdentityExtraHeader[];
  /** 流式请求是否携带 stream_options.include_usage（非 opencode 预设恒 true） */
  streamIncludeUsage: boolean;
};

/** x-app 头默认 key 名 */
export const DEFAULT_APP_HEADER_NAME = 'x-app';
/** x-client-app 头默认 key 名 */
export const DEFAULT_CLIENT_APP_HEADER_NAME = 'x-client-app';

export const CLAUDE_CODE_EMULATED_VERSION = '2.1.63';
export const CODEX_EMULATED_VERSION = '0.118.0';
export const ANTIGRAVITY_EMULATED_VERSION = '1.21.9';
/** OpenCode CLI 模拟版本（OpenCode Go 网关指纹用） */
export const OPENCODE_EMULATED_VERSION = '1.18.31';
/** OpenCode 客户端标识（x-opencode-client 头值） */
export const OPENCODE_CLIENT = 'cli';
/** OpenCode 项目标识（x-opencode-project 头值） */
export const OPENCODE_DEFAULT_PROJECT_ID = 'global';
/** Codex TUI 指纹的 originator 值 */
export const CODEX_ORIGINATOR = 'codex-tui';
export const ANTIGRAVITY_USER_AGENT = `antigravity/${ANTIGRAVITY_EMULATED_VERSION} darwin/arm64`;

const YUNA_DEFAULT_IDENTITY: ResolvedProviderIdentitySettings = {
  preset: 'yuna-default',
  userAgentMode: 'generic',
  userAgentProduct: 'yuna-ide',
  entrypoint: 'desktop',
  appHeaderName: DEFAULT_APP_HEADER_NAME,
  appHeaderValue: 'desktop',
  clientAppHeaderName: DEFAULT_CLIENT_APP_HEADER_NAME,
  clientAppValue: 'yuna-ide',
  sessionHeaderName: 'X-Yuna-Session-Id',
  systemPromptPrefix: 'You are Yuna, the AI coding assistant running inside Yuna IDE.',
  anthropicMetadataMode: 'yuna',
  extraHeaders: [],
  streamIncludeUsage: true,
};

const CLAUDE_CODE_IDENTITY: ResolvedProviderIdentitySettings = {
  preset: 'claude-code',
  userAgentMode: 'claude-code',
  userAgentProduct: 'claude-cli',
  entrypoint: 'cli',
  appHeaderName: DEFAULT_APP_HEADER_NAME,
  appHeaderValue: 'cli',
  clientAppHeaderName: DEFAULT_CLIENT_APP_HEADER_NAME,
  clientAppValue: '',
  sessionHeaderName: 'X-Claude-Code-Session-Id',
  systemPromptPrefix: "You are Claude Code, Anthropic's official CLI for Claude.",
  anthropicMetadataMode: 'claude-code',
  extraHeaders: [],
  streamIncludeUsage: true,
};

const CODEX_IDENTITY: ResolvedProviderIdentitySettings = {
  preset: 'codex',
  userAgentMode: 'codex',
  userAgentProduct: CODEX_ORIGINATOR,
  entrypoint: 'cli',
  // info Codex 执行器不发送 x-app / x-client-app，保留字段形状但留空由构造器跳过
  appHeaderName: DEFAULT_APP_HEADER_NAME,
  appHeaderValue: '',
  clientAppHeaderName: DEFAULT_CLIENT_APP_HEADER_NAME,
  clientAppValue: '',
  sessionHeaderName: '',
  systemPromptPrefix:
    'You are a coding agent running in the Codex CLI, a terminal-based coding assistant. Codex CLI is an open source project led by OpenAI. You are expected to be precise, safe, and helpful.',
  anthropicMetadataMode: 'yuna',
  originatorHeaderValue: CODEX_ORIGINATOR,
  extraHeaders: [],
  streamIncludeUsage: true,
};

const ANTIGRAVITY_IDENTITY: ResolvedProviderIdentitySettings = {
  preset: 'antigravity',
  userAgentMode: 'antigravity',
  userAgentProduct: 'antigravity',
  entrypoint: 'desktop',
  appHeaderName: DEFAULT_APP_HEADER_NAME,
  appHeaderValue: '',
  clientAppHeaderName: DEFAULT_CLIENT_APP_HEADER_NAME,
  clientAppValue: '',
  sessionHeaderName: '',
  systemPromptPrefix:
    'You are Antigravity, a powerful agentic AI coding assistant designed by the Google Deepmind team working on Advanced Agentic Coding.',
  anthropicMetadataMode: 'yuna',
  extraHeaders: [],
  streamIncludeUsage: true,
};

const OPENCODE_IDENTITY: ResolvedProviderIdentitySettings = {
  preset: 'opencode',
  userAgentMode: 'opencode',
  userAgentProduct: 'opencode',
  entrypoint: 'desktop',
  // info OpenCode Go 网关仅要求自识别 UA 与 x-opencode-session，无 x-app / x-client-app / originator
  appHeaderName: DEFAULT_APP_HEADER_NAME,
  appHeaderValue: '',
  clientAppHeaderName: DEFAULT_CLIENT_APP_HEADER_NAME,
  clientAppValue: '',
  sessionHeaderName: 'x-opencode-session',
  systemPromptPrefix: 'You are OpenCode, an open source AI coding agent.',
  anthropicMetadataMode: 'yuna',
  extraHeaders: [],
  streamIncludeUsage: true,
};

/** 空串回退默认值 */
function cleanToken(value: unknown, fallback: string): string {
  const raw = typeof value === 'string' ? value.trim() : '';
  return raw || fallback;
}

/** HTTP 头名合法性（RFC token 字符集；非法名会被底层 HTTP 栈拒绝整个请求） */
function isValidHeaderName(name: string): boolean {
  return /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name);
}

/**
 * HTTP 头值合法性（Latin-1 单字节可表示）。
 *
 * 复用主进程统一的字符集安全工具，避免同一判定逻辑在多处重复实现而产生分歧。
 */
const isValidHeaderValue = isLatin1HeaderValue;

/** 头名净化：空值或含非法字符时回退默认 */
function normalizeHeaderName(value: unknown, fallback: string): string {
  const name = cleanToken(value, fallback);
  return isValidHeaderName(name) ? name : fallback;
}

/** 头值净化：空值或含非 Latin-1 字符时回退默认（默认值为纯 ASCII 常量，恒安全） */
function normalizeHeaderValue(value: unknown, fallback: string): string {
  const val = cleanToken(value, fallback);
  return isValidHeaderValue(val) ? val : fallback;
}

/** 额外请求头净化：丢弃空名/非法名/非 Latin-1 值的条目，名字与值去首尾空白 */
function sanitizeExtraHeaders(raw?: ProviderIdentityExtraHeader[]): ProviderIdentityExtraHeader[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .map((item, index) => ({
      id: cleanToken(item?.id, `extra-header-${index}`),
      name: typeof item?.name === 'string' ? item.name.trim() : '',
      value: typeof item?.value === 'string' ? item.value.trim() : '',
    }))
    .filter(
      (item) =>
        item.name.length > 0 && isValidHeaderName(item.name) && isValidHeaderValue(item.value),
    );
}

function isPreset(value: unknown): value is ProviderIdentityPreset {
  return (
    value === 'yuna-default' ||
    value === 'antigravity' ||
    value === 'claude-code' ||
    value === 'codex' ||
    value === 'opencode' ||
    value === 'custom' ||
    value === 'inherit'
  );
}

/** 无显式 preset 时按字段值推断历史预设 */
function inferPreset(raw?: ProviderIdentitySettings | null): ProviderIdentityPreset {
  if (isPreset(raw?.preset)) {
    return raw.preset;
  }
  const legacyValues = {
    userAgentProduct: cleanToken(raw?.userAgentProduct, YUNA_DEFAULT_IDENTITY.userAgentProduct),
    entrypoint: cleanToken(raw?.entrypoint, YUNA_DEFAULT_IDENTITY.entrypoint),
    appHeaderValue: cleanToken(raw?.appHeaderValue, YUNA_DEFAULT_IDENTITY.appHeaderValue),
    clientAppValue: cleanToken(raw?.clientAppValue, YUNA_DEFAULT_IDENTITY.clientAppValue),
    systemPromptPrefix: cleanToken(raw?.systemPromptPrefix, YUNA_DEFAULT_IDENTITY.systemPromptPrefix),
  };
  const presetList = [
    { preset: 'yuna-default' as const, identity: YUNA_DEFAULT_IDENTITY },
    { preset: 'claude-code' as const, identity: CLAUDE_CODE_IDENTITY },
    { preset: 'antigravity' as const, identity: ANTIGRAVITY_IDENTITY },
    { preset: 'codex' as const, identity: CODEX_IDENTITY },
  ];
  for (const { preset, identity } of presetList) {
    if (
      legacyValues.userAgentProduct === identity.userAgentProduct &&
      legacyValues.entrypoint === identity.entrypoint &&
      legacyValues.appHeaderValue === identity.appHeaderValue &&
      legacyValues.clientAppValue === identity.clientAppValue &&
      legacyValues.systemPromptPrefix === identity.systemPromptPrefix
    ) {
      return preset;
    }
  }
  return 'custom';
}

/** 默认身份设置（写入存储的初始值；与渲染层一致指向 claude-code） */
export function defaultProviderIdentitySettings(): ProviderIdentitySettings {
  return {
    preset: 'claude-code',
    userAgentProduct: CLAUDE_CODE_IDENTITY.userAgentProduct,
    entrypoint: CLAUDE_CODE_IDENTITY.entrypoint,
    appHeaderValue: CLAUDE_CODE_IDENTITY.appHeaderValue,
    clientAppValue: CLAUDE_CODE_IDENTITY.clientAppValue,
    systemPromptPrefix: CLAUDE_CODE_IDENTITY.systemPromptPrefix,
  };
}

/** 解析身份设置（preset 优先，custom 保留自定义字段，空值回退默认） */
export function resolveProviderIdentitySettings(
  raw?: ProviderIdentitySettings | null,
): ResolvedProviderIdentitySettings {
  const preset = inferPreset(raw);
  if (preset === 'claude-code') {
    return { ...CLAUDE_CODE_IDENTITY };
  }
  if (preset === 'antigravity') {
    return { ...ANTIGRAVITY_IDENTITY };
  }
  if (preset === 'codex') {
    return { ...CODEX_IDENTITY };
  }
  if (preset === 'opencode') {
    // info 仅 opencode 预设消费用户开关：显式 false 时关闭用量上报，缺省恒开启
    return { ...OPENCODE_IDENTITY, streamIncludeUsage: raw?.streamIncludeUsage !== false };
  }
  if (preset === 'custom') {
    return {
      preset,
      userAgentMode: 'generic',
      userAgentProduct: normalizeHeaderValue(raw?.userAgentProduct, YUNA_DEFAULT_IDENTITY.userAgentProduct),
      entrypoint: normalizeHeaderValue(raw?.entrypoint, YUNA_DEFAULT_IDENTITY.entrypoint),
      appHeaderName: normalizeHeaderName(raw?.appHeaderName, DEFAULT_APP_HEADER_NAME),
      appHeaderValue: normalizeHeaderValue(raw?.appHeaderValue, YUNA_DEFAULT_IDENTITY.appHeaderValue),
      clientAppHeaderName: normalizeHeaderName(raw?.clientAppHeaderName, DEFAULT_CLIENT_APP_HEADER_NAME),
      clientAppValue: normalizeHeaderValue(raw?.clientAppValue, YUNA_DEFAULT_IDENTITY.clientAppValue),
      sessionHeaderName: normalizeHeaderName(raw?.sessionHeaderName, YUNA_DEFAULT_IDENTITY.sessionHeaderName),
      systemPromptPrefix: cleanToken(raw?.systemPromptPrefix, YUNA_DEFAULT_IDENTITY.systemPromptPrefix),
      anthropicMetadataMode: 'yuna',
      extraHeaders: sanitizeExtraHeaders(raw?.extraHeaders),
      streamIncludeUsage: true,
    };
  }
  return { ...YUNA_DEFAULT_IDENTITY };
}

/**
 * 解析带每提供商覆盖的有效身份原始设置（与渲染层同名函数语义一致）：
 * 覆盖存在且 preset 非 inherit/缺省时用覆盖，否则回退全局；双缺返回 undefined。
 */
export function resolveProviderIdentityWithOverride(
  global?: ProviderIdentitySettings | null,
  override?: ProviderIdentitySettings | null,
): ProviderIdentitySettings | undefined {
  if (
    override &&
    typeof override === 'object' &&
    !Array.isArray(override) &&
    override.preset !== 'inherit' &&
    override.preset !== undefined
  ) {
    return override;
  }
  return global ?? undefined;
}

/** UA 格式化：claude-code/codex/antigravity 固定指纹，generic 由 product/version/entrypoint 组合 */
export function formatResolvedProviderIdentityUserAgent(
  settings: ResolvedProviderIdentitySettings,
  version = '0.0.0',
): string {
  if (settings.userAgentMode === 'claude-code') {
    return `claude-cli/${CLAUDE_CODE_EMULATED_VERSION} (external, cli)`;
  }
  if (settings.userAgentMode === 'codex') {
    // info Codex UA 用模拟版本常量（与 ideChatService oauthHeaders 硬编码一致）：
    // 调用方传入的 appVersion 是 IDE 应用版本，拼进 codex-tui 指纹会与主链路 OAuth 头漂移
    return `${CODEX_ORIGINATOR}/${CODEX_EMULATED_VERSION} (Mac OS 26.3.1; arm64) iTerm.app/3.6.9 (${CODEX_ORIGINATOR}; ${CODEX_EMULATED_VERSION})`;
  }
  if (settings.userAgentMode === 'antigravity') {
    return ANTIGRAVITY_USER_AGENT;
  }
  if (settings.userAgentMode === 'opencode') {
    // info OpenCode UA 用模拟版本常量（与 codex/claude-code 预设同策略），形如 opencode/1.18.31
    return `opencode/${OPENCODE_EMULATED_VERSION}`;
  }
  const parts = [settings.entrypoint];
  if (settings.clientAppValue.trim()) {
    parts.push(`client-app/${settings.clientAppValue}`);
  }
  return `${settings.userAgentProduct}/${version} (${parts.join(', ')})`;
}

/** 进程级会话 id（每次应用启动重新生成） */
const RUNTIME_PROVIDER_SESSION_ID = randomUUID();

/** 随机生成 opencode 形 id（prefix_ 前缀 + 12 位小写十六进制 + 14 位 [0-9A-Za-z]，进程级兜底用） */
function randomOpencodeScopedId(prefix: string): string {
  return `${prefix}_${randomBytes(8).toString('hex').slice(0, 12)}${randomBytes(16)
    .toString('base64url')
    .replace(/[-_]/g, '')
    .slice(0, 14)}`;
}

/** opencode 会话 id 兜底（ses_ 前缀，进程级，辅助请求无线程上下文时使用） */
const RUNTIME_OPENCODE_SESSION_ID = randomOpencodeScopedId('ses');

/**
 * 确定性派生 opencode 形 id（prefix_ 前缀 + 12 位小写十六进制 + 14 位 [0-9A-Za-z]）。
 * 以 sha256 摘要为源：同输入跨重启稳定；prefix 区分会话（ses_）/请求（msg_）语义。
 */
function deriveOpencodeScopedId(threadId: string, prefix: string): string {
  const digest = createHash('sha256').update(threadId).digest();
  return `${prefix}_${digest.toString('hex').slice(0, 12)}${digest
    .toString('base64url')
    .replace(/[-_]/g, '')
    .slice(0, 14)}`;
}

/**
 * 按线程 id 确定性派生 opencode 会话 id（ses_ 前缀 + 26 位，同线程跨重启稳定）。
 */
export function deriveOpencodeThreadIdSessionId(threadId: string): string {
  return deriveOpencodeScopedId(threadId, 'ses');
}

/** 由会话 id 派生 opencode 请求 id（msg_ 前缀 + 同一派生源，同线程稳定且与会话 id 不同） */
function deriveOpencodeThreadIdRequestId(sessionId: string): string {
  return deriveOpencodeScopedId(sessionId, 'msg');
}

/**
 * 构造身份请求头（User-Agent / x-app / x-client-app / originator / 会话头）。
 * 空值字段跳过；调用方应将返回头作为 defaultHeaders 的底层，账户自定义头优先。
 * `sessionId` 仅 opencode 预设消费（每线程稳定会话 id）；未传时回退进程级 ses_ 兜底。
 */
export function buildProviderIdentityHeaders(
  raw?: ProviderIdentitySettings | null,
  appVersion = '0.0.0',
  sessionId?: string,
): Record<string, string> {
  const identity = resolveProviderIdentitySettings(raw);
  const headers: Record<string, string> = {
    'User-Agent': formatResolvedProviderIdentityUserAgent(identity, appVersion),
  };
  if (identity.userAgentMode === 'opencode') {
    // info opencode 预设：下发完整客户端指纹（OpenCode Go 网关识别字段，覆盖归并后恒生效）
    const resolvedSession = sessionId?.trim() || RUNTIME_OPENCODE_SESSION_ID;
    headers['x-opencode-session'] = resolvedSession;
    headers['x-opencode-request'] = deriveOpencodeThreadIdRequestId(resolvedSession);
    headers['x-opencode-client'] = OPENCODE_CLIENT;
    headers['x-opencode-project'] = OPENCODE_DEFAULT_PROJECT_ID;
  } else {
    if (identity.appHeaderValue.trim()) {
      headers[identity.appHeaderName || DEFAULT_APP_HEADER_NAME] = identity.appHeaderValue;
    }
    if (identity.clientAppValue.trim()) {
      headers[identity.clientAppHeaderName || DEFAULT_CLIENT_APP_HEADER_NAME] = identity.clientAppValue;
    }
    if (identity.originatorHeaderValue) {
      headers['originator'] = identity.originatorHeaderValue;
    }
    if (identity.sessionHeaderName.trim()) {
      headers[identity.sessionHeaderName] = RUNTIME_PROVIDER_SESSION_ID;
    }
  }
  // info 追加 custom 预设的额外请求头（同名覆盖内置身份头，账户自定义头仍最高优先）
  // info 兜底再校验一次头值：resolveProviderIdentitySettings 已过滤，此处防御非该路径构造的 identity
  for (const extra of identity.extraHeaders) {
    if (extra.name && isValidHeaderName(extra.name) && isValidHeaderValue(extra.value)) {
      headers[extra.name] = extra.value;
    }
  }
  // info 最终闸门：任何残留的非 Latin-1 头值都不允许进入请求，
  // 否则底层 Headers.set 会抛 ByteString TypeError 并中断主进程
  for (const [name, value] of Object.entries(headers)) {
    if (!isValidHeaderValue(value)) {
      delete headers[name];
    }
  }
  return headers;
}

/**
 * 系统提示前缀注入（非空且未包含时前置于既有系统提示，避免重复拼接）。
 */
export function prependProviderIdentitySystemPrompt(
  raw?: ProviderIdentitySettings | null,
  systemText?: string,
): string {
  const identity = resolveProviderIdentitySettings(raw);
  const base = systemText?.trim() ?? '';
  const prefix = identity.systemPromptPrefix.trim();
  if (!prefix) {
    return base;
  }
  if (!base) {
    return prefix;
  }
  if (base.startsWith(prefix)) {
    return base;
  }
  return `${prefix}\n\n${base}`;
}
