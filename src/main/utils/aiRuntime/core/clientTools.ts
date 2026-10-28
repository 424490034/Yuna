// info 客户端工具合并层：把调用方提供的 ToolSet 叠加到核心构建的运行时工具集上
// info 同名工具与保留名一律服务端优先，保持内置工具、MCP、spawn_subagent 与审批语义不变
// info 合并发生在核心工具集构建之后，客户端工具不参与延迟曝光，始终内联

import type { ToolSet } from 'ai';
import { getToolRegistry } from './tools';
import { aiLogger } from '../../logger';

// info 保留工具名：子代理注入与延迟曝光元工具，客户端禁止覆盖
export const RESERVED_CLIENT_TOOL_NAMES = new Set([
  'spawn_subagent',
  'tool_search',
  'tool_inspect',
  'tool_invoke',
]);

// info 解析冲突工具来源（保留 / 内置 / MCP / custom），用于告警文案区分
function resolveToolSource(name: string): string {
  // info 元工具即使尚未注册也按保留名处理
  if (RESERVED_CLIENT_TOOL_NAMES.has(name)) {
    return '保留';
  }
  // info 从注册表读取命名空间（builtin / mcp:* / custom 等）
  const entry = getToolRegistry().getByName(name);
  return entry?.namespace ?? '内置';
}

// info 合并客户端工具：保留名与已存在服务端工具一律服务端优先，其余客户端工具叠加
export function mergeClientTools(builtin: ToolSet, clientTools: ToolSet): ToolSet {
  // info 客户端工具名清单
  const clientNames = Object.keys(clientTools);
  // info 无客户端工具时直接复用核心工具集，避免无意义的对象复制
  if (clientNames.length === 0) {
    return builtin;
  }

  // info 以核心工具集为基底叠加客户端工具
  const merged: ToolSet = { ...builtin };
  for (const name of clientNames) {
    // info 使用 hasOwnProperty 判定服务端是否已定义同名工具（避免原型链误判）
    const hasServerTool = Object.prototype.hasOwnProperty.call(builtin, name);
    // info 服务端优先：保留名或核心已构建工具不允许被客户端覆盖
    if (hasServerTool || RESERVED_CLIENT_TOOL_NAMES.has(name)) {
      aiLogger.warn(
        `[GatewayClientTools] 客户端工具与${resolveToolSource(name)}工具同名，已保留服务端版本: ${name}`,
      );
      continue;
    }
    merged[name] = clientTools[name];
  }
  return merged;
}
