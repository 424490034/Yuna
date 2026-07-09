/**
 * AutoPilot core/shared/tool-registry — 精简 stub（F41 自维护副本）。
 *
 * 原文件另含：
 * - `import type { TObject } from "@sinclair/typebox"`（ToolDefinition.schema 字段类型）
 * - `export { jsonResult, readNumberParam, readStringParam } from "./tool-params.js"`（运行时 re-export）
 * - `class ToolRegistry`（engine 工具分发，F41 不使用）
 *
 * F41 的 RPC 层与 action-dispatch 不依赖 typebox schema、不使用 ToolRegistry 引擎、
 * 也不调用 tool-params 的参数读取函数。复制范围内（helpers / web helpers）仅以
 * `import type` 方式引用 ToolCallResult / ToolDefinition 两个类型，故此处仅保留类型声明，
 * 以 `unknown` 替代 TObject，彻底剔除 typebox 与 tool-params 依赖链。
 *
 * 来源：AutoPilot v2 src-v2/core/shared/tool-registry.ts（类型定义，行 27-51）。
 */

/**
 * 工具执行结果 — 每个工具的 execute() 必须返回此类型。
 *
 * F41 的 action-dispatch 复用此结构作为 DOM 动作的统一返回值。
 */
export type ToolCallResult = {
  /** 返回内容（字符串文本或结构化对象，最终会序列化后发给 AI） */
  content: string | Record<string, unknown>;
  /** 可选的额外细节（用于日志记录、调试等，不直接发给 AI） */
  details?: Record<string, unknown>;
};

/**
 * 工具定义 — 注册工具时需要提供的完整描述。
 *
 * F41 保留此类型仅用于类型兼容（helpers 中部分函数签名引用）；
 * schema 字段以 `unknown` 替代原 typebox TObject，RPC 层不构造 schema。
 */
export type ToolDefinition = {
  /** 工具名称（AI 通过此名称调用，如 "dom"、"navigate"） */
  name: string;
  /** 工具描述（AI 据此判断何时使用这个工具） */
  description: string;
  /** 参数的 JSON Schema（原 TypeBox TObject；F41 不使用，置为 unknown） */
  schema: unknown;
  /** 执行函数 — 接收 AI 传入的参数，返回执行结果 */
  execute: (params: Record<string, unknown>) => Promise<ToolCallResult>;
};
