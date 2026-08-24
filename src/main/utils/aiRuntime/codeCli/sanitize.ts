// info configBlob 白名单校验（仅保留受管/可写字段，枚举值非法即剔除）

import { collectClaudeDetailedModels } from './claudeModels';
import {
  DEEPSEEK_HARNESS_AGENT_PRESETS,
  DEEPSEEK_HARNESS_PERMISSION_MODES,
} from '../../../../shared/types/codeCli';
import {
  CLAUDE_MANAGED_ENV_KEYS,
  CLAUDE_MANAGED_TOP_LEVEL_KEYS,
  GEMINI_WRITABLE_SETTINGS_KEYS,
  KIMI_WRITABLE_SECTION_KEYS,
  KIMI_WRITABLE_TOP_LEVEL_KEYS,
  OPEN_CODE_WRITABLE_TOP_LEVEL_KEYS,
  QWEN_WRITABLE_SETTINGS_KEYS,
} from './constants';
import { applyManagedJsonSettings, asRecord } from './configRender';
import {
  isClaudePermissionMode,
  isClaudeReasoningEffort,
  isCodexPermissionMode,
  isCodexReasoningEffort,
  isGeminiApprovalMode,
  isKimiPermissionMode,
  isOpenCodePermissionMode,
  isQwenApprovalMode,
} from './permissionModes';

type ManagedSettingsKeys = Record<string, readonly string[]>;

function pickTopLevel(source: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const next: Record<string, unknown> = {};
  for (const key of keys) {
    if (source[key] !== undefined) next[key] = source[key];
  }
  return next;
}

function pickSectionFields(source: Record<string, unknown>, managedKeys: ManagedSettingsKeys): Record<string, unknown> {
  const next: Record<string, unknown> = {};
  for (const [section, keys] of Object.entries(managedKeys)) {
    const sourceSection = asRecord(source[section]);
    const nextSection: Record<string, unknown> = {};
    for (const key of keys) {
      if (sourceSection[key] !== undefined) nextSection[key] = sourceSection[key];
    }
    if (Object.keys(nextSection).length > 0) next[section] = nextSection;
  }
  return next;
}

export function sanitizeClaudeConfigBlob(configBlob: Record<string, unknown> | undefined): Record<string, unknown> {
  const blob = asRecord(configBlob);
  // info 仅保留受管顶层键（attribution/effortLevel），其余由下方 permissions/env 白名单补充
  const next = pickTopLevel(blob, CLAUDE_MANAGED_TOP_LEVEL_KEYS);
  const defaultMode = asRecord(blob.permissions).defaultMode;
  if (isClaudePermissionMode(defaultMode)) next.permissions = { defaultMode };
  else delete next.permissions;
  if (!isClaudeReasoningEffort(next.effortLevel)) delete next.effortLevel;
  // 角色模型 env 键白名单（值须为非空字符串，含 1M marker 处理）
  const detailedEnv = collectClaudeDetailedModels(blob);
  // 白名单 env 开关（键白名单 + 合法值域校验：布尔或 cherry 同款字符串 'true'/'1'/'0'）
  const sourceEnv = asRecord(blob.env);
  const toggleEnv: Record<string, unknown> = {};
  for (const key of CLAUDE_MANAGED_ENV_KEYS) {
    const value = sourceEnv[key];
    if (value === true || value === false || value === 'true' || value === '1' || value === '0') {
      toggleEnv[key] = value;
    }
  }
  const mergedEnv = { ...detailedEnv, ...toggleEnv };
  if (Object.keys(mergedEnv).length > 0) next.env = mergedEnv;
  else delete next.env;
  // info mcpServers 透传：仅要求值为普通对象（每项为 server 配置），不在此处逐项校验字段
  const mcpServers = asRecord(blob.mcpServers);
  if (Object.keys(mcpServers).length > 0) next.mcpServers = mcpServers;
  return next;
}

export function sanitizeCodexConfigBlob(configBlob: Record<string, unknown> | undefined): Record<string, unknown> {
  const blob = asRecord(configBlob);
  const next = pickTopLevel(blob, ['goalMode', 'remoteCompaction', 'disableResponseStorage']);
  if (isCodexPermissionMode(blob.permissionMode)) next.permissionMode = blob.permissionMode;
  if (isCodexReasoningEffort(blob.reasoningEffort)) next.reasoningEffort = blob.reasoningEffort;
  return next;
}

export function sanitizeOpenCodeConfigBlob(configBlob: Record<string, unknown> | undefined): Record<string, unknown> {
  const blob = asRecord(configBlob);
  const next = pickTopLevel(blob, OPEN_CODE_WRITABLE_TOP_LEVEL_KEYS);
  if (!isOpenCodePermissionMode(next.permissionMode)) delete next.permissionMode;
  const env = asRecord(blob.env);
  if (env.OPENCODE_REASONING === 'true') next.env = { OPENCODE_REASONING: 'true' };
  return next;
}

export function sanitizeGeminiConfigBlob(configBlob: Record<string, unknown> | undefined): Record<string, unknown> {
  const next = pickSectionFields(asRecord(configBlob), GEMINI_WRITABLE_SETTINGS_KEYS);
  const general = asRecord(next.general);
  if (general.defaultApprovalMode !== undefined && !isGeminiApprovalMode(general.defaultApprovalMode)) {
    delete general.defaultApprovalMode;
    if (Object.keys(general).length > 0) next.general = general;
    else delete next.general;
  }
  return next;
}

export function sanitizeQwenConfigBlob(configBlob: Record<string, unknown> | undefined): Record<string, unknown> {
  const next = pickSectionFields(asRecord(configBlob), QWEN_WRITABLE_SETTINGS_KEYS);
  const tools = asRecord(next.tools);
  if (tools.approvalMode !== undefined && !isQwenApprovalMode(tools.approvalMode)) {
    delete tools.approvalMode;
    if (Object.keys(tools).length > 0) next.tools = tools;
    else delete next.tools;
  }
  const autoMode = asRecord(asRecord(next.permissions).autoMode);
  if (autoMode.classifyAllShell === true) {
    next.permissions = { autoMode: { classifyAllShell: true } };
  } else {
    delete next.permissions;
  }
  return next;
}

export function sanitizeKimiConfigBlob(configBlob: Record<string, unknown> | undefined): Record<string, unknown> {
  const blob = asRecord(configBlob);
  const next: Record<string, unknown> = {
    ...pickTopLevel(blob, KIMI_WRITABLE_TOP_LEVEL_KEYS),
    ...pickSectionFields(blob, KIMI_WRITABLE_SECTION_KEYS),
  };
  if (next.default_permission_mode !== undefined && !isKimiPermissionMode(next.default_permission_mode)) {
    delete next.default_permission_mode;
  }
  return next;
}

/** Kimi TOML 可写 settings 应用（顶层 + section 模式） */
export function applyWritableTomlSettings(target: Record<string, unknown>, source: Record<string, unknown>): void {
  applyManagedJsonSettings(target, source, KIMI_WRITABLE_SECTION_KEYS, KIMI_WRITABLE_TOP_LEVEL_KEYS);
}

/** DeepSeek Harness configBlob 白名单（agentPreset / permissionMode 枚举校验，非法值剔除） */
export function sanitizeDeepSeekHarnessConfigBlob(
  configBlob: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const blob = asRecord(configBlob);
  const next: Record<string, unknown> = {};
  if ((DEEPSEEK_HARNESS_AGENT_PRESETS as readonly string[]).includes(blob.agentPreset as string)) {
    next.agentPreset = blob.agentPreset;
  }
  if (
    (DEEPSEEK_HARNESS_PERMISSION_MODES as readonly string[]).includes(blob.permissionMode as string)
  ) {
    next.permissionMode = blob.permissionMode;
  }
  return next;
}

/** 按工具执行 configBlob 白名单过滤 */
export function sanitizeCliConfigBlob(cliTool: string, configBlob: Record<string, unknown> | undefined): Record<string, unknown> {
  switch (cliTool) {
    case 'claude-code':
      return sanitizeClaudeConfigBlob(configBlob);
    case 'openai-codex':
      return sanitizeCodexConfigBlob(configBlob);
    case 'opencode':
      return sanitizeOpenCodeConfigBlob(configBlob);
    case 'gemini-cli':
      return sanitizeGeminiConfigBlob(configBlob);
    case 'qwen-code':
      return sanitizeQwenConfigBlob(configBlob);
    case 'kimi-code':
      return sanitizeKimiConfigBlob(configBlob);
    case 'deepseek-harness':
      return sanitizeDeepSeekHarnessConfigBlob(configBlob);
    default:
      return asRecord(configBlob);
  }
}
