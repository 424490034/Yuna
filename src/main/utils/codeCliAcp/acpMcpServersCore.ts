/**
 * ACP MCP server 声明投影
 *
 * 口径：
 * - 只投影启用中的外部 MCP server（内置 inMemory 不随会话下发）；
 * - stdio 保留命令/参数/环境变量，远程保留 url/请求头；
 * - 缺关键字段的配置直接跳过，避免生成无效声明。
 */

import type { AcpMcpNameValue, AcpMcpServer } from '../../../shared/types/codeCliAcp';
import type { McpServerConfig } from '../aiRuntime/mcp/types';

// info 对象键值转 ACP wire 数组（schema 必填，空对象输出空数组）
function toNameValueList(input: Record<string, string> | undefined): AcpMcpNameValue[] {
  if (!input) {
    return [];
  }
  return Object.entries(input).map(([name, value]) => ({ name, value }));
}

/**
 * 判断 MCP server 是否随 ACP 会话下发（会话声明与启动窗口共用唯一规则）
 *
 * @param config 平台 MCP 配置
 * @returns 启用且非内置内存 server 时 true
 */
export function isAcpMcpServerExposed(
  config: Pick<McpServerConfig, 'isActive' | 'isBuiltin' | 'transport'>,
): boolean {
  if (config.isActive === false || config.isBuiltin === true) {
    return false;
  }
  return config.transport !== 'inMemory';
}

/**
 * 把平台 MCP 配置投影为 ACP 声明
 *
 * @param configs 平台 MCP 配置
 * @returns ACP session/new|load 可用的 server 列表
 */
export function buildAcpMcpServers(configs: readonly McpServerConfig[]): AcpMcpServer[] {
  const servers: AcpMcpServer[] = [];
  for (const config of configs) {
    if (!isAcpMcpServerExposed(config)) {
      continue;
    }
    if (config.transport === 'stdio') {
      const command = config.command?.trim() ?? '';
      if (!command) {
        continue;
      }
      const env = toNameValueList(config.env);
      servers.push({
        name: config.name,
        command,
        args: config.args ?? [],
        env,
      });
      continue;
    }
    const url = config.baseUrl?.trim() ?? '';
    if (!url) {
      continue;
    }
    const headers = toNameValueList(config.headers);
    servers.push({
      name: config.name,
      type: config.transport === 'sse' ? 'sse' : 'http',
      url,
      headers,
    });
  }
  return servers;
}
