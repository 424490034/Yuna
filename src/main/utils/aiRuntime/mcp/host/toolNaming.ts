// info MCP 工具命名规约的双向兼容映射
// info 模型可见名统一为 `mcp__<server>_<tool>`（含 sanitize、去冗余 server 前缀与 64 字符封顶）
// info 收口时同时接受历史双下划线形态 `mcp__<server>__<tool>` 与裸工具名，回退为原始工具名

import { createLegacyMcpToolName, createMcpToolName } from '../../core/tools/mcp/mcpToolsCore';

// info 模型侧工具名前缀
const MODEL_PREFIX = 'mcp__';

// info server 名按与 mint 相同的规则清洗
function sanitizeServerPart(serverName: string): string {
  return serverName
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
}

// info 工具名归一为模型可见名
export function toModelToolName(serverName: string, toolName: string): string {
  return createMcpToolName(serverName, toolName);
}

// info 模型可见名的全部历史别名（不含当前名），用于审批配置 fail-closed 回查
export function legacyModelToolName(serverName: string, toolName: string): string | undefined {
  return createLegacyMcpToolName(serverName, toolName);
}

// info 把模型可见名还原为原始工具名
// info 依次剥去 `mcp__` 前缀与 server 段（兼容单下划线与双下划线分隔）；无法识别时原样返回
export function toRawToolName(serverName: string, modelToolName: string): string {
  let rest = modelToolName;
  if (rest.startsWith(MODEL_PREFIX)) rest = rest.slice(MODEL_PREFIX.length);
  const server = sanitizeServerPart(serverName);
  if (server.length > 0) {
    for (const boundary of ['__', '_']) {
      const prefix = `${server}${boundary}`;
      if (rest.startsWith(prefix) && rest.length > prefix.length) {
        return rest.slice(prefix.length);
      }
    }
  }
  // info 未带 server 段的裸名直接返回；带 `mcp__` 但无法拆分的返回去掉前缀后的部分
  return rest;
}

// info 判断模型可见名是否属于某 server（兼容两种分隔）
export function isModelToolNameForServer(serverName: string, modelToolName: string): boolean {
  const server = sanitizeServerPart(serverName);
  if (server.length === 0 || !modelToolName.startsWith(MODEL_PREFIX)) return false;
  const rest = modelToolName.slice(MODEL_PREFIX.length);
  return rest.startsWith(`${server}__`) || rest.startsWith(`${server}_`);
}
