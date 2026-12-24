/**
 * 外部客户端 MCP 配置文件路径解析与 JSON 合并（纯逻辑，禁止覆盖已有其他服务器或损坏配置）。
 */
import path from 'node:path';

// 支持的客户端标识
export const VISION_MCP_CLIENT_TARGETS = ['claude-desktop', 'claude-code', 'cursor'] as const;
export type VisionMcpClientTarget = (typeof VISION_MCP_CLIENT_TARGETS)[number];

// 客户端展示名
export const VISION_MCP_CLIENT_LABELS: Record<VisionMcpClientTarget, string> = {
  'claude-desktop': 'Claude Desktop',
  'claude-code': 'Claude Code',
  cursor: 'Cursor',
};

// 解析各客户端 MCP 配置文件绝对路径
export function resolveVisionMcpClientConfigPath(
  target: VisionMcpClientTarget,
  deps: { homeDir: string; platform: NodeJS.Platform; appData?: string },
): string {
  const { homeDir, platform, appData } = deps;
  if (target === 'claude-desktop') {
    if (platform === 'win32') {
      const base = appData || path.join(homeDir, 'AppData', 'Roaming');
      return path.join(base, 'Claude', 'claude_desktop_config.json');
    }
    if (platform === 'darwin') {
      return path.join(homeDir, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
    }
    return path.join(homeDir, '.config', 'Claude', 'claude_desktop_config.json');
  }
  if (target === 'claude-code') {
    return path.join(homeDir, '.claude.json');
  }
  return path.join(homeDir, '.cursor', 'mcp.json');
}

// 把某个 MCP 服务配置合并进现有 JSON 文本（保留其它 mcpServers；原文件非法时抛错拒绝写入）
export function mergeMcpServerIntoJsonText(
  existingText: string | null,
  serverKey: string,
  serverConfig: Record<string, unknown>,
): string {
  let root: Record<string, unknown> = {};
  if (existingText !== null && existingText.trim() !== '') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(existingText);
    } catch {
      throw new Error('目标配置文件不是合法 JSON，已停止写入以免破坏原配置，请先手动检查修复');
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error('目标配置文件根节点不是 JSON 对象，已停止写入');
    }
    root = { ...(parsed as Record<string, unknown>) };
  }
  const prevServers = root.mcpServers;
  if (prevServers !== undefined && (typeof prevServers !== 'object' || prevServers === null || Array.isArray(prevServers))) {
    throw new Error('目标配置文件 mcpServers 字段格式异常，已停止写入');
  }
  const mcpServers: Record<string, unknown> = {
    ...((prevServers as Record<string, unknown>) ?? {}),
    [serverKey]: serverConfig,
  };
  return JSON.stringify({ ...root, mcpServers }, null, 2) + '\n';
}
