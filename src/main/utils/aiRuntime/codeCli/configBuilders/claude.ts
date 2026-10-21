// info Claude Code 配置 builder：settings.json 合并 + 受管 env/permissions 写回

import {
  CLAUDE_MANAGED_ENV_KEYS,
  CLAUDE_MANAGED_PERMISSION_KEYS,
  CLAUDE_MANAGED_TOP_LEVEL_KEYS,
} from '../constants';
import {
  asRecord,
  parseJson,
  renderJson,
  withoutTrailingApiVersion,
} from '../configRender';
import { sanitizeClaudeConfigBlob } from '../sanitize';
import { hasClaudeRoleModels } from '../claudeModels';
import { mergeMcpServers } from './mcp';
import type { BuildConfigContext, ExistingContent } from './context';
import type { CliConfigWriteFile } from './context';

export function buildClaudeFiles(
  ctx: BuildConfigContext,
  existing: ExistingContent,
): CliConfigWriteFile[] {
  const { resolved } = ctx;
  const userBlob = sanitizeClaudeConfigBlob(ctx.configBlob);
  const configEnv = asRecord(userBlob.env);
  // info env 值统一转字符串（Claude settings.json env 段仅接受字符串，布尔开关转 'true'/'false'）
  const envBlock: Record<string, string> = {};
  for (const [key, value] of Object.entries(configEnv)) {
    envBlock[key] = String(value);
  }
  // info Claude Code 二进制会自行追加 /v1/messages，ANTHROPIC_BASE_URL 必须去掉末尾 /v1，否则 404
  if (resolved.baseUrl)
    envBlock.ANTHROPIC_BASE_URL = withoutTrailingApiVersion(resolved.baseUrl);
  if (resolved.apiKey) envBlock.ANTHROPIC_AUTH_TOKEN = resolved.apiKey;
  // info 角色模型优先：已配置详细角色模型时主模型键让位，否则主模型会覆盖角色模型使角色配置失效
  const hasRoleModels = hasClaudeRoleModels(ctx.configBlob);
  if (resolved.model && !hasRoleModels)
    envBlock.ANTHROPIC_MODEL = resolved.model;

  const base = parseJson(existing['claude-settings'] ?? '{}');
  const existingEnv = asRecord(base.env);
  for (const key of CLAUDE_MANAGED_ENV_KEYS) {
    if (!(key in envBlock)) delete existingEnv[key];
  }

  const merged: Record<string, unknown> = { ...base, ...userBlob };
  for (const key of CLAUDE_MANAGED_TOP_LEVEL_KEYS) {
    if (!(key in userBlob)) delete merged[key];
  }
  const nextPermissions = asRecord(base.permissions);
  for (const key of CLAUDE_MANAGED_PERMISSION_KEYS) delete nextPermissions[key];
  const userPermissions = asRecord(userBlob.permissions);
  for (const key of CLAUDE_MANAGED_PERMISSION_KEYS) {
    if (userPermissions[key] !== undefined)
      nextPermissions[key] = userPermissions[key];
  }
  if (Object.keys(nextPermissions).length > 0)
    merged.permissions = nextPermissions;
  else delete merged.permissions;
  merged.env = { ...existingEnv, ...envBlock };
  // info mcpServers 合并：磁盘已有 → 平台 MCP 目录投影 → 用户 blob（优先级递增），保留用户在 CLI 侧手写的非冲突 server
  const baseMcpServers = asRecord(base.mcpServers);
  const userMcpServers = asRecord(userBlob.mcpServers);
  const platformMcpServers = asRecord(ctx.platformMcp?.map);
  const mergedMcpServers = mergeMcpServers(
    Object.keys(userMcpServers).length > 0 ? userMcpServers : undefined,
    {
      ...baseMcpServers,
      ...platformMcpServers,
    },
  );
  if (mergedMcpServers) merged.mcpServers = mergedMcpServers;
  else delete merged.mcpServers;
  return [{ target: 'claude-settings', content: renderJson(merged) }];
}
