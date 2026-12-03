// info MCP OAuth 初始 scope 解析与会话所有权判定纯核心
// info 显式 oauth.scope 是用户精确请求，优先于受保护资源广播的 scope

import type { McpServerOrigin } from './mcpMountStoreCore';

// info scope 决策结果
export interface McpOAuthScopeDecision {
  scope: string;
  source: 'explicit' | 'advertised' | 'none';
}

// info 按空白分词并去重
function mergeScopes(values: readonly string[]): string {
  const result: string[] = [];
  for (const item of values) {
    for (const token of item.split(/\s+/)) {
      const trimmed = token.trim();
      if (trimmed && !result.includes(trimmed)) result.push(trimmed);
    }
  }
  return result.join(' ');
}

// info 解析首次授权请求的 scope：显式优先，其次广播值，最后为空
export function resolveInitialOAuthScope(input: {
  explicitScope?: string;
  advertisedScopes?: readonly string[];
}): McpOAuthScopeDecision {
  const explicit = input.explicitScope?.trim();
  if (explicit) return { scope: explicit, source: 'explicit' };
  const advertised = mergeScopes(input.advertisedScopes ?? []);
  if (advertised) return { scope: advertised, source: 'advertised' };
  return { scope: '', source: 'none' };
}

// info 会话拥有的来源（挂载与临时 server）不写回用户配置
export function isSessionOwnedMcpOrigin(origin: McpServerOrigin): boolean {
  return origin === 'mounted' || origin === 'ephemeral';
}

// info 是否允许把 OAuth 结果持久化到用户配置
export function shouldPersistOAuthToConfig(origin: McpServerOrigin): boolean {
  return !isSessionOwnedMcpOrigin(origin);
}
