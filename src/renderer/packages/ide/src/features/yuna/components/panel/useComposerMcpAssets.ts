/**
 * Composer MCP 提示模板/资源数据源
 *
 * 口径：
 * - 仅在已连接的 server 上拉取提示模板与资源列表，失败静默（菜单降级为无 MCP 项）；
 * - 选中项由 resolveAsset 真实取回内容，取回失败返回 null 交由调用方提示；
 * - 列表仅在首次启用或显式刷新时拉取，避免每轮输入都打满请求。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SlashMenuEntry } from '../../utils/composerSlashCommands';
import {
  mcpAssetsToSlashMenuEntries,
  mcpPromptContentToText,
  mcpResourceContentToText,
  type McpAssetSource,
} from '../../utils/composerMcpAssets';
import { useAppShellChromeCore } from '../shell/appShellContexts';

/** 选中项（MCP 提示模板或资源） */
export type ComposerMcpAssetSelection = Extract<
  SlashMenuEntry['insert'],
  { type: 'mcp-prompt' } | { type: 'mcp-resource' }
>;

/** hook 输出 */
export interface UseComposerMcpAssetsResult {
  /** 菜单条目（仅补位，不做同名抢占） */
  entries: SlashMenuEntry[];
  /** 取回选中项文本（失败返回 null）；tokens 为命令名后的位置参数 */
  resolveAsset: (selection: ComposerMcpAssetSelection, tokens?: readonly string[]) => Promise<string | null>;
}

/** 宿主 server 形状（宽松读取） */
interface HostMcpServerRecord {
  /** server id */
  id?: unknown;
  /** server 名称 */
  name?: unknown;
}

/** 宿主状态形状（宽松读取） */
interface HostMcpStatusRecord {
  /** server id */
  id?: unknown;
  /** 运行时状态 */
  status?: unknown;
}

/** 提示模板列表回包 */
interface HostPromptListResponse {
  /** 是否成功 */
  ok?: boolean;
  /** 提示模板列表 */
  prompts?: Array<{ name?: unknown; description?: unknown }>;
}

/** 资源列表回包 */
interface HostResourceListResponse {
  /** 是否成功 */
  ok?: boolean;
  /** 资源列表 */
  resources?: Array<{ uri?: unknown; name?: unknown; description?: unknown }>;
}

/** 字符串归一（非字符串回退空串） */
function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/**
 * MCP 提示模板/资源菜单数据源
 *
 * @param enabled 是否启用拉取（输入区挂载即启用）
 */
export function useComposerMcpAssets(enabled: boolean): UseComposerMcpAssetsResult {
  const { shell } = useAppShellChromeCore();
  const [sources, setSources] = useState<McpAssetSource[]>([]);
  // info 已拉取标记：工作区内同一次挂载只拉一次（失败同样不再重试，避免请求风暴）
  const loadedRef = useRef(false);

  useEffect(() => {
    if (!enabled || !shell || loadedRef.current) {
      return;
    }
    loadedRef.current = true;
    let cancelled = false;
    void (async () => {
      try {
        const [serversRes, statusesRes] = (await Promise.all([
          shell.invoke('mcp:getServers'),
          shell.invoke('mcp:getStatuses'),
        ])) as [
          { ok?: boolean; servers?: HostMcpServerRecord[] } | undefined,
          { ok?: boolean; statuses?: HostMcpStatusRecord[] } | undefined,
        ];
        if (cancelled || serversRes?.ok === false || statusesRes?.ok === false) {
          return;
        }
        const servers = Array.isArray(serversRes?.servers) ? serversRes.servers : [];
        const connected = new Set(
          (Array.isArray(statusesRes?.statuses) ? statusesRes.statuses : [])
            .filter((status) => asString(status.status) === 'connected')
            .map((status) => asString(status.id)),
        );
        const next: McpAssetSource[] = [];
        for (const server of servers) {
          const serverId = asString(server.id);
          if (!serverId || !connected.has(serverId)) {
            continue;
          }
          const serverName = asString(server.name) || serverId;
          const [promptsRes, resourcesRes] = (await Promise.all([
            shell.invoke('mcp:listPrompts', { serverId }).catch(() => null),
            shell.invoke('mcp:listResources', { serverId }).catch(() => null),
          ])) as [HostPromptListResponse | null, HostResourceListResponse | null];
          if (cancelled) {
            return;
          }
          const prompts = (promptsRes?.prompts ?? [])
            .map((item) => ({
              name: asString(item.name),
              description: asString(item.description) || undefined,
            }))
            .filter((item) => item.name.length > 0);
          const resources = (resourcesRes?.resources ?? [])
            .map((item) => ({
              uri: asString(item.uri),
              name: asString(item.name) || undefined,
              description: asString(item.description) || undefined,
            }))
            .filter((item) => item.uri.length > 0);
          if (prompts.length > 0 || resources.length > 0) {
            next.push({ serverId, serverName, prompts, resources });
          }
        }
        if (!cancelled) {
          setSources(next);
        }
      } catch {
        // info 拉取失败静默：菜单保持无 MCP 项
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled, shell]);

  /** 菜单条目（同名仅保留首个） */
  const entries = useMemo(() => mcpAssetsToSlashMenuEntries(sources), [sources]);

  /** 取回选中项文本（失败返回 null） */
  const resolveAsset = useCallback(
    async (
      selection: ComposerMcpAssetSelection,
      tokens: readonly string[] = [],
    ): Promise<string | null> => {
      if (!shell) {
        return null;
      }
      try {
        if (selection.type === 'mcp-prompt') {
          const resp = (await shell.invoke('mcp:getPrompt', {
            serverId: selection.serverId,
            name: selection.promptName,
            tokens: [...tokens],
          })) as { ok?: boolean; content?: unknown } | undefined;
          if (resp?.ok === false) {
            return null;
          }
          return mcpPromptContentToText(resp?.content);
        }
        const resp = (await shell.invoke('mcp:readResource', {
          serverId: selection.serverId,
          uri: selection.uri,
        })) as { ok?: boolean; content?: unknown } | undefined;
        if (resp?.ok === false) {
          return null;
        }
        return mcpResourceContentToText(resp?.content);
      } catch {
        return null;
      }
    },
    [shell]
  );

  return { entries, resolveAsset };
}
