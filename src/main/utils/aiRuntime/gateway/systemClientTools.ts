// info 网关客户端工具合并层：把客户端 params.tools（AI SDK 工具定义，无 execute）
// info 叠加到核心构建的运行时工具集上，保持内置工具、MCP、spawn_subagent 与审批语义不变
// info 合并发生在核心 createToolAdapter 返回后，客户端工具不参与延迟曝光，始终内联

import type { ToolSet } from 'ai';
import type { AiRuntimeCore } from '../core/AiRuntimeCore';
import { getToolRegistry } from '../core/tools';
import { aiLogger } from '../../logger';

// info 核心工具适配器签名（代理拦截复用同一入参契约）
type CreateToolAdapter = AiRuntimeCore['createToolAdapter'];

// info 保留工具名：子代理注入与延迟曝光元工具，客户端禁止覆盖
const RESERVED_CLIENT_TOOL_NAMES = new Set([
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

// info 创建客户端工具合并代理：仅拦截 createToolAdapter，
// info 让核心内部构建工具集的时机（prepareRuntime 同步 MCP、作用域门控、延迟曝光、无头门）全部保持原生
export function createClientToolCore(
  core: AiRuntimeCore,
  clientTools: ToolSet,
): AiRuntimeCore {
  // info 无客户端工具时返回原核心实例，行为与旧路径完全一致
  if (Object.keys(clientTools).length === 0) {
    return core;
  }

  // info 本轮 streamChat 内工具适配器的拦截次数（护栏：为 0 说明代理已静默失效）
  let adapterCalls = 0;

  return new Proxy(core, {
    // info 属性读取拦截：工具适配器返回后叠加客户端工具，其余属性透传
    get(target, property, receiver) {
      // info 适配器包装：先执行核心构建，再合并客户端工具
      if (property === 'createToolAdapter') {
        const adapter: CreateToolAdapter = (
          rawTools,
          config,
          scope,
          contextWindow,
          conversationId,
          out,
        ) => {
          adapterCalls += 1;
          return mergeClientTools(
            target.createToolAdapter(
              rawTools,
              config,
              scope,
              contextWindow,
              conversationId,
              out,
            ),
            clientTools,
          );
        };
        return adapter;
      }
      // info 轮次包装：结束后若适配器未被调用则告警，防止核心重构导致静默失效
      if (property === 'streamChat') {
        const original = Reflect.get(
          target,
          property,
          receiver,
        ) as AiRuntimeCore['streamChat'];
        return async (...args: Parameters<AiRuntimeCore['streamChat']>) => {
          adapterCalls = 0;
          try {
            return await original.apply(receiver, args);
          } finally {
            if (adapterCalls === 0) {
              aiLogger.warn(
                '[GatewayClientTools] 核心未调用 createToolAdapter，客户端工具未生效',
              );
            }
          }
        };
      }
      return Reflect.get(target, property, receiver);
    },
  });
}
