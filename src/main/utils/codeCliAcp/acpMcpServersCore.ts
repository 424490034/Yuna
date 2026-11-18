/**
 * ACP MCP server 声明投影
 *
 * 口径：
 * - 只投影启用中的外部 MCP server（内置 inMemory 不随会话下发）；
 * - stdio 保留命令/参数/环境变量，远程保留 url/请求头；
 * - 缺关键字段的配置直接跳过，避免生成无效声明。
 */

import type { AcpMcpServer } from '../../../shared/types/codeCliAcp';
import type { McpServerConfig } from '../aiRuntime/mcp/types';

/**
 * 把平台 MCP 配置投影为 ACP 声明
 *
 * @param configs 平台 MCP 配置
 * @returns ACP session/new|load 可用的 server 列表
 */
export function buildAcpMcpServers(configs: readonly McpServerConfig[]): AcpMcpServer[] {
  const servers: AcpMcpServer[] = [];
  for (const config of configs) {
    if (config.isActive === false) {
      continue;
    }
    if (config.transport === 'inMemory') {
      continue;
    }
    if (config.transport === 'stdio') {
      const command = config.command?.trim() ?? '';
      if (!command) {
        continue;
      }
      servers.push({
        name: config.name,
        type: 'stdio',
        command,
        args: config.args ?? [],
        ...(config.env && Object.keys(config.env).length > 0 ? { env: config.env } : {}),
      });
      continue;
    }
    const url = config.baseUrl?.trim() ?? '';
    if (!url) {
      continue;
    }
    servers.push({
      name: config.name,
      type: config.transport === 'sse' ? 'sse' : 'http',
      url,
      ...(config.headers && Object.keys(config.headers).length > 0
        ? { headers: config.headers }
        : {}),
    });
  }
  return servers;
}
