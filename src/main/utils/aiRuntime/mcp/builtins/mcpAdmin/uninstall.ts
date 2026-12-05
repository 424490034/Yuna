// info MCP 管理工具卸载主流程
// info 定位配置、保护内置/插件/IDE 来源后删除并清理运行时

import type { McpAdminDeps, McpAdminResult } from './types';
import { createAuditId, resolveNow } from './runtime';
import { finalizeFailure } from './results';
import { normalizeServerName } from './validation';

// info 执行卸载主流程
export async function executeUninstall(params: {
  targetName: string;
  targetId: string;
  deps: McpAdminDeps;
  startedAt: number;
}): Promise<McpAdminResult> {
  const { targetName, targetId, deps, startedAt } = params;
  const now = resolveNow(deps);

  try {
    const servers = await deps.listServers();
    const existing = targetId
      ? servers.find((server) => server.id === targetId)
      : servers.find(
          (server) => normalizeServerName(server.name) === normalizeServerName(targetName),
        );

    if (!existing) {
      return finalizeFailure({
        action: 'uninstall',
        name: targetName || targetId,
        errorCode: 'not_found',
        error: targetId ? `未找到 serverId: ${targetId}` : `未找到 server: ${targetName}`,
        deps,
        startedAt,
        now: now(),
      });
    }

    if (existing.isBuiltin || existing.source === 'builtin') {
      return finalizeFailure({
        action: 'uninstall',
        name: existing.name,
        serverId: existing.id,
        errorCode: 'protected_server',
        error: '内置 server 不可卸载',
        deps,
        startedAt,
        now: now(),
      });
    }
    if (existing.id.startsWith('plugin-mcp:')) {
      return finalizeFailure({
        action: 'uninstall',
        name: existing.name,
        serverId: existing.id,
        errorCode: 'protected_server',
        error: '插件托管 server 不可卸载（由插件运行时管理）',
        deps,
        startedAt,
        now: now(),
      });
    }
    if (existing.id.startsWith('ide.')) {
      return finalizeFailure({
        action: 'uninstall',
        name: existing.name,
        serverId: existing.id,
        errorCode: 'protected_server',
        error: 'IDE 临时 server 不可卸载',
        deps,
        startedAt,
        now: now(),
      });
    }

    await deps.removeServer(existing.id);

    const auditId = createAuditId();
    const durationMs = Math.max(0, now() - startedAt);
    deps.audit({
      auditId,
      action: 'uninstall',
      name: existing.name,
      transport: existing.transport,
      outcome: 'success',
      serverId: existing.id,
      durationMs,
      timestamp: now(),
    });
    return {
      ok: true,
      action: 'uninstall',
      name: existing.name,
      serverId: existing.id,
      status: 'disconnected',
      auditId,
      durationMs,
    };
  } catch (error) {
    return finalizeFailure({
      action: 'uninstall',
      name: targetName || targetId,
      errorCode: 'uninstall_failed',
      error: error instanceof Error ? error.message : String(error),
      deps,
      startedAt,
      now: now(),
    });
  }
}
