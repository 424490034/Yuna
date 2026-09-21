/**
 * providerIdentity 主进程运行时纯核心（与渲染层 providerIdentitySettings 语义一致）：
 * 身份预设解析、User-Agent 格式化、请求头构造与系统提示前缀注入。
 * 供 IDE 聊天链路在模型请求构造时应用「通用 → 身份预设」设置。
 */

import { randomUUID } from 'node:crypto';

export type ProviderIdentityPreset =
  | 'yuna-default'
  | 'antigravity'
  | 'claude-code'
  | 'codex'
  | 'custom'
  | 'inherit';

export type ProviderIdentitySettings = {
  preset?: ProviderIdentityPreset;
  userAgentProduct?: string;
  entrypoint?: string;
  appHeaderValue?: string;
  clientAppValue?: string;
  systemPromptPrefix?: string;
};

export type ResolvedProviderIdentitySettings = {
  preset: ProviderIdentityPreset;
  userAgentMode: 'generic' | 'antigravity' | 'claude-code' | 'codex';
  userAgentProduct: string;
  entrypoint: string;
  appHeaderValue: string;
  clientAppValue: string;
  sessionHeaderName: string;
  systemPromptPrefix: string;
  anthropicMetadataMode: 'yuna' | 'claude-code';
  /** 上游 originator 头可选值（Codex 使用） */
  originatorHeaderValue?: string;
};

export const CLAUDE_CODE_EMULATED_VERSION = '2.1.63';
export const CODEX_EMULATED_VERSION = '0.118.0';
export const ANTIGRAVITY_EMULATED_VERSION = '1.21.9';
/** Codex TUI 指纹的 originator 值 */
export const CODEX_ORIGINATOR = 'codex-tui';
export const ANTIGRAVITY_USER_AGENT = `antigravity/${ANTIGRAVITY_EMULATED_VERSION} darwin/arm64`;

const YUNA_DEFAULT_IDENTITY: ResolvedProviderIdentitySettings = {
  preset: 'yuna-default',
  userAgentMode: 'generic',
  userAgentProduct: 'yuna-ide',
  entrypoint: 'desktop',
  appHeaderValue: 'desktop',
  clientAppValue: 'yuna-ide',
  sessionHeaderName: 'X-Yuna-Session-Id',
  systemPromptPrefix: 'You are Yuna, the AI coding assistant running inside Yuna IDE.',
  anthropicMetadataMode: 'yuna',
};

const CLAUDE_CODE_IDENTITY: ResolvedProviderIdentitySettings = {
  preset: 'claude-code',
  userAgentMode: 'claude-code',
  userAgentProduct: 'claude-cli',
  entrypoint: 'cli',
  appHeaderValue: 'cli',
  clientAppValue: '',
  sessionHeaderName: 'X-Claude-Code-Session-Id',
  systemPromptPrefix: "You are Claude Code, Anthropic's official CLI for Claude.",
  anthropicMetadataMode: 'claude-code',
};

const CODEX_IDENTITY: ResolvedProviderIdentitySettings = {
  preset: 'codex',
  userAgentMode: 'codex',
  userAgentProduct: CODEX_ORIGINATOR,
  entrypoint: 'cli',
  // info Codex 执行器不发送 x-app / x-client-app，保留字段形状但留空由构造器跳过
  appHeaderValue: '',
  clientAppValue: '',
  sessionHeaderName: '',
  systemPromptPrefix:
    'You are a coding agent running in the Codex CLI, a terminal-based coding assistant. Codex CLI is an open source project led by OpenAI. You are expected to be precise, safe, and helpful.',
  anthropicMetadataMode: 'yuna',
  originatorHeaderValue: CODEX_ORIGINATOR,
};

const ANTIGRAVITY_IDENTITY: ResolvedProviderIdentitySettings = {
  preset: 'antigravity',
  userAgentMode: 'antigravity',
  userAgentProduct: 'antigravity',
  entrypoint: 'desktop',
  appHeaderValue: '',
  clientAppValue: '',
  sessionHeaderName: '',
  systemPromptPrefix:
    'You are Antigravity, a powerful agentic AI coding assistant designed by the Google Deepmind team working on Advanced Agentic Coding.',
  anthropicMetadataMode: 'yuna',
};

/** 空串回退默认值 */
function cleanToken(value: unknown, fallback: string): string {
  const raw = typeof value === 'string' ? value.trim() : '';
  return raw || fallback;
}

function isPreset(value: unknown): value is ProviderIdentityPreset {
  return (
    value === 'yuna-default' ||
    value === 'antigravity' ||
    value === 'claude-code' ||
    value === 'codex' ||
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
  if (preset === 'custom') {
    return {
      preset,
      userAgentMode: 'generic',
      userAgentProduct: cleanToken(raw?.userAgentProduct, YUNA_DEFAULT_IDENTITY.userAgentProduct),
      entrypoint: cleanToken(raw?.entrypoint, YUNA_DEFAULT_IDENTITY.entrypoint),
      appHeaderValue: cleanToken(raw?.appHeaderValue, YUNA_DEFAULT_IDENTITY.appHeaderValue),
      clientAppValue: cleanToken(raw?.clientAppValue, YUNA_DEFAULT_IDENTITY.clientAppValue),
      sessionHeaderName: YUNA_DEFAULT_IDENTITY.sessionHeaderName,
      systemPromptPrefix: cleanToken(raw?.systemPromptPrefix, YUNA_DEFAULT_IDENTITY.systemPromptPrefix),
      anthropicMetadataMode: 'yuna',
    };
  }
  return { ...YUNA_DEFAULT_IDENTITY };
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
  const parts = [settings.entrypoint];
  if (settings.clientAppValue.trim()) {
    parts.push(`client-app/${settings.clientAppValue}`);
  }
  return `${settings.userAgentProduct}/${version} (${parts.join(', ')})`;
}

/** 进程级会话 id（每次应用启动重新生成） */
const RUNTIME_PROVIDER_SESSION_ID = randomUUID();

/**
 * 构造身份请求头（User-Agent / x-app / x-client-app / originator / 会话头）。
 * 空值字段跳过；调用方应将返回头作为 defaultHeaders 的底层，账户自定义头优先。
 */
export function buildProviderIdentityHeaders(
  raw?: ProviderIdentitySettings | null,
  appVersion = '0.0.0',
): Record<string, string> {
  const identity = resolveProviderIdentitySettings(raw);
  const headers: Record<string, string> = {
    'User-Agent': formatResolvedProviderIdentityUserAgent(identity, appVersion),
  };
  if (identity.appHeaderValue.trim()) {
    headers['x-app'] = identity.appHeaderValue;
  }
  if (identity.clientAppValue.trim()) {
    headers['x-client-app'] = identity.clientAppValue;
  }
  if (identity.originatorHeaderValue) {
    headers['originator'] = identity.originatorHeaderValue;
  }
  if (identity.sessionHeaderName.trim()) {
    headers[identity.sessionHeaderName] = RUNTIME_PROVIDER_SESSION_ID;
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
