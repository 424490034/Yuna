// info Meta-tool: tool_invoke — 按名称调用注册表中的延迟工具
// info 模型通过 tool_search 发现工具后，使用本工具按名称调用
// info 对齐 cherry-studio meta/toolInvoke.ts：Guard A (unseen-schema) + Guard B (validateParams) + toModelOutput 委托
//
// info 两个 Guard 阻止模型盲猜参数 —— 拒绝时都回传工具签名，让模型自纠错重试：
// info   A. unseen-schema guard — 首次 invoke 未查看过签名的工具时拒绝并回传签名
// info      这是 jsonSchema() 包装工具（如 MCP）的唯一保护（B 对它们 no-op）
// info   B. param validation — 按 input schema 校验参数，不匹配则拒绝并回传签名
// info      Zod 工具有 validator 生效；MCP 工具无 validator，B no-op
//
// info 透传 AI SDK 执行选项（messages、abortSignal、experimental_context）给内部工具 execute
// info 内部 toolCallId 加 ::name 后缀，让 telemetry 能重建调用树

import { asSchema, type Tool, tool } from 'ai';
import { z } from 'zod';

import type { ToolRegistry } from '../ToolRegistry';
import type { ToolEntry } from '../types';
import { isToolApprovalGated } from '../isApprovalGated';
import { buildToolStub } from './schemaStub';

// info tool_invoke 工具名常量
export const TOOL_INVOKE_TOOL_NAME = 'tool_invoke';

// info 创建 tool_invoke meta-tool（per-request 工厂）
// info @param registry 进程级工具注册表（延迟工具通过名称解析）
// info @param allowedNames per-request 允许的工具名称集合（meta-tools 加入前捕获，避免越权调用）
// info @param inspectedNames per-request 共享签名查看账本（tool_inspect/verbose tool_search 记入，Guard A 读取）
export function createToolInvokeTool(
  registry: ToolRegistry,
  allowedNames: ReadonlySet<string>,
  inspectedNames: Set<string>,
): Tool {
  // info per-request 缓存 Guard-B 解析后的参数（key = tool_invoke call id）
  // info toModelOutput hook 据此把同一份（应用 defaults/coercions 后的）input 喂给内部 formatter
  // info 保持 execute 与 toModelOutput 的 input 一致
  const parsedParamsByCallId = new Map<string, Record<string, unknown>>();

  return tool({
    description:
      'Call a single tool discovered via `tool_search` by name, passing arguments under `params`. ' +
      "If the tool hasn't been inspected, or the arguments don't match its schema, the call returns the " +
      'tool signature — read it and call again with corrected params. Inspect first to skip that round-trip.',
    inputSchema: z.object({
      name: z.string().describe('Tool name as returned by tool_search'),
      params: z
        .record(z.string(), z.unknown())
        .optional()
        .describe('Tool input arguments'),
    }),
    execute: async ({ name, params }, options) => {
      // info Guard 0：allowedNames 越权防护 — 拒绝调用 applies() 排除的 user-owned 工具
      if (!allowedNames.has(name)) {
        throw new Error(`Tool not available in this request: ${name}`);
      }
      const entry = registry.getByName(name);
      if (!entry) {
        throw new Error(`Tool not found: ${name}`);
      }
      if (typeof entry.tool?.execute !== 'function') {
        throw new Error(`Tool ${name} has no execute handler`);
      }

      // info 审批门控 — 在 registry 执行边界强制
      // info SDK 原生 needsApproval 只对自己 dispatch 的工具生效；通过 tool_invoke 调用的会绕过
      // info 审批门控工具保持 inline（见 applyDeferExposition），此处拒绝让模型转而直接调用
      if (
        await isToolApprovalGated(entry.tool as Tool, {
          // info W-2 修复：传入注册名（entry.name）用于策略快照查找，取代 description 兜底
          toolName: name,
          input: params ?? {},
          toolCallId: options.toolCallId,
          messages: options.messages,
          experimental_context: options.experimental_context,
        })
      ) {
        throw new Error(
          `Tool "${name}" requires user approval; call it directly instead of via tool_invoke.`,
        );
      }

      // info Guard A：unseen-schema — 模型首次 invoke 未查看过签名的工具时拒绝并回传签名
      // info 先记录再拒绝 — 拒绝消息里已含签名，重试时不再被 Guard A 弹回，省一次 inspect 往返
      if (!inspectedNames.has(name)) {
        inspectedNames.add(name);
        const stub = await buildToolStub(entry);
        throw new Error(
          `Tool "${name}" hasn't been inspected yet — its signature is below. Call tool_invoke again with params matching it:\n\n${stub}`,
        );
      }

      // info Guard B：validateParams — 按 input schema 校验参数
      // info 成功返回 parsed value（Zod defaults/coercions 已应用）；失败回传带 schema 的错误
      const finalParams = await validateParams(entry, params ?? {});
      parsedParamsByCallId.set(options.toolCallId, finalParams);

      // info 透传完整 options（含 abortSignal、experimental_context、messages）给内部 execute
      // info toolCallId 加 ::name 后缀让 telemetry 能重建调用树
      return entry.tool.execute(finalParams, {
        ...options,
        toolCallId: `${options.toolCallId}::${name}`,
      });
    },
    // info toModelOutput 委托 — 将内部工具的结果按原生 dispatch 方式呈现给模型
    // info 不委托的话模型看到 tool_invoke 的 raw JSON，内部 formatter（如 MCP 摘要化）被绕过
    toModelOutput: ({ toolCallId, input, output }) => {
      const targetName = (input as { name?: string }).name;
      const entry =
        targetName && allowedNames.has(targetName) ? registry.getByName(targetName) : undefined;
      const innerToModelOutput = entry?.tool?.toModelOutput;
      if (innerToModelOutput) {
        // info 喂给内部 formatter 的是 execute 实际运行的 parsed params，而非 raw input.params
        // info 无缓存记录时回退到 raw input
        const innerInput = parsedParamsByCallId.get(toolCallId) ??
          (input as { params?: Record<string, unknown> }).params ??
          {};
        return innerToModelOutput({
          toolCallId: `${toolCallId}::${targetName}`,
          input: innerInput,
          output,
        });
      }
      return { type: 'json' as const, value: output };
    },
  });
}

// info 校验 params 是否符合工具 input schema
// info 成功返回 parsed value（Zod defaults/coercions 已应用）；失败抛出带签名的错误
// info 无 validator 的 schema（jsonSchema() 包装，如 MCP）原样返回 params — Guard A 是它们的保护
async function validateParams(
  entry: ToolEntry,
  params: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const validate = asSchema(
    entry.tool.inputSchema as Parameters<typeof asSchema>[0],
  ).validate;
  if (!validate) return params;

  const result = await validate(params);
  if (result.success) {
    return result.value as Record<string, unknown>;
  }

  const stub = await buildToolStub(entry);
  throw new Error(
    `Invalid params for "${entry.name}": ${result.error.message}\n\nExpected signature:\n${stub}`,
  );
}
