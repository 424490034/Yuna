/**
 * Plugin 类型定义
 *  @cherrystudio/ai-core/src/core/plugins/types.ts
 *
 * 定义 AI 请求的插件接口，支持 First/Sequential/Parallel/Stream 四种钩子模式
 */

import type { PlainObject } from '../types';
import type { ProviderId } from '../providers/types';

// ============================================================================
// 请求元数据
// ============================================================================

/**
 * AI 请求元数据
 * 定义结构化的请求元数据字段
 */
export interface AiRequestMetadata {
  /** 话题 ID */
  topicId?: string;
  /** 调用类型 */
  callType?: string;
  /** 是否启用推理 */
  enableReasoning?: boolean;
  /** 是否启用网络搜索 */
  enableWebSearch?: boolean;
  /** 是否启用图像生成 */
  enableGenerateImage?: boolean;
  /** 是否支持工具调用 */
  isSupportedToolUse?: boolean;
  /** 自定义元数据 */
  custom?: PlainObject;
}

/**
 * 递归调用函数类型
 */
type RecursiveCallFn<TParams = unknown, TResult = unknown> = (
  newParams: Partial<TParams>,
) => Promise<TResult>;

// ============================================================================
// AI 请求上下文
// ============================================================================

/**
 * AI 请求上下文
 * 使用泛型参数以支持不同类型的请求
 *
 * @typeParam TParams - 请求参数类型
 * @typeParam TResult - 请求结果类型
 */
export interface AiRequestContext<TParams = unknown, TResult = unknown> {
  /** Provider 唯一标识 */
  providerId: ProviderId;
  /** 已解析的模型实例 */
  // TODO: F12 替换为 LanguageModelV3
  model: unknown;
  /** 原始请求参数 */
  originalParams: TParams;
  /** 请求元数据 */
  metadata: AiRequestMetadata;
  /** 请求开始时间戳（毫秒） */
  startTime: number;
  /** 请求唯一 ID */
  requestId: string;
  /** 递归调用函数 */
  recursiveCall: RecursiveCallFn<TParams, TResult>;
  /** 是否为递归调用 */
  isRecursiveCall: boolean;

  /** 当前递归深度 */
  recursiveDepth: number;
  /** 最大递归深度限制，默认 10 */
  maxRecursiveDepth: number;

  /** MCP 工具集 */
  mcpTools?: PlainObject;

  /** 扩展数据 */
  extensions: Map<string, unknown>;

  /** 语言模型中间件 */
  middlewares?: unknown[];

  /** 向后兼容：允许插件动态添加属性 */
  [key: string]: unknown;
}

// ============================================================================
// AI 插件接口
// ============================================================================

/**
 * AI 插件接口
 * 使用泛型参数以支持不同类型的请求和响应
 *
 * 钩子类型：
 * - First: 只执行第一个返回值的插件（resolveModel, loadTemplate）
 * - Sequential: 串行执行，支持数据转换（configureContext, transformParams, transformResult）
 * - Parallel: 并行执行，用于副作用（onRequestStart, onRequestEnd, onError）
 * - Stream: 流处理（transformStream）
 *
 * @typeParam TParams - 请求参数类型
 * @typeParam TResult - 请求结果类型
 */
export interface AiPlugin<TParams = unknown, TResult = unknown> {
  /** 插件名称（唯一标识） */
  name: string;
  /** 执行优先级：pre（前置）| post（后置）| 默认（普通） */
  enforce?: 'pre' | 'post';

  // === First 钩子 - 只执行第一个返回有效值的插件 ===

  /**
   * 解析模型：将 modelId 字符串解析为模型实例
   * @returns 解析后的模型实例，或 null 表示未处理
   */
  resolveModel?: (
    modelId: string,
    context: AiRequestContext<TParams, TResult>,
  ) => Promise<unknown | null> | unknown | null;

  /**
   * 加载模板：按名称加载模板内容
   * @returns 模板内容，或 null 表示未找到
   */
  loadTemplate?: (
    templateName: string,
    context: AiRequestContext<TParams, TResult>,
  ) => unknown | null | Promise<unknown | null>;

  // === Sequential 钩子 - 链式执行，支持数据转换 ===

  /**
   * 配置上下文：在请求开始前配置上下文属性
   */
  configureContext?: (
    context: AiRequestContext<TParams, TResult>,
  ) => void | Promise<void>;

  /**
   * 转换请求参数：链式修改请求参数
   * @returns 要合并到参数的 Partial 对象
   */
  transformParams?: (
    params: TParams,
    context: AiRequestContext<TParams, TResult>,
  ) => Partial<TParams> | Promise<Partial<TParams>>;

  /**
   * 转换结果：链式修改返回结果
   */
  transformResult?: (
    result: TResult,
    context: AiRequestContext<TParams, TResult>,
  ) => TResult | Promise<TResult>;

  // === Parallel 钩子 - 并行执行，用于副作用 ===

  /**
   * 请求开始回调
   */
  onRequestStart?: (
    context: AiRequestContext<TParams, TResult>,
  ) => void | Promise<void>;

  /**
   * 请求完成回调
   */
  onRequestEnd?: (
    context: AiRequestContext<TParams, TResult>,
    result: TResult,
  ) => void | Promise<void>;

  /**
   * 请求错误回调
   */
  onError?: (
    error: Error,
    context: AiRequestContext<TParams, TResult>,
  ) => void | Promise<void>;

  // === Stream 钩子 - 流处理 ===

  /**
   * 流转换：返回 TransformStream 用于流式处理
   */
  transformStream?: (
    params: TParams,
    context: AiRequestContext<TParams, TResult>,
  ) => unknown; // TODO: F12 替换为具体 TransformStream 类型
}
