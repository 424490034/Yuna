/**
 * aiCore 统一错误系统
 *  @cherrystudio/ai-core/src/core/errors/index.ts
 * 提供结构化错误信息，包含错误码、上下文和因果链追踪
 */

/**
 * 错误码常量
 */
export const ErrorCodes = {
  RECURSIVE_DEPTH_EXCEEDED: 'RECURSIVE_DEPTH_EXCEEDED',
  MODEL_RESOLUTION_FAILED: 'MODEL_RESOLUTION_FAILED',
  PARAMETER_VALIDATION_FAILED: 'PARAMETER_VALIDATION_FAILED',
  PLUGIN_EXECUTION_FAILED: 'PLUGIN_EXECUTION_FAILED',
  PROVIDER_CONFIG_ERROR: 'PROVIDER_CONFIG_ERROR',
  TEMPLATE_LOAD_FAILED: 'TEMPLATE_LOAD_FAILED',
} as const;

/**
 * 错误码类型
 */
export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];

/**
 * aiCore 基础错误类
 * 所有 aiCore 错误的基类，提供结构化的错误信息
 */
export class AiCoreError extends Error {
  /**
   * @param code - 错误码
   * @param message - 错误描述
   * @param context - 可选的上下文信息
   * @param cause - 可选的原始错误（因果链）
   */
  constructor(
    public readonly code: string,
    message: string,
    public readonly context?: Record<string, unknown>,
    public readonly cause?: Error,
  ) {
    super(message);
    this.name = 'AiCoreError';

    // 如果存在原因，将原因堆栈追加到当前堆栈
    if (cause) {
      this.stack = `${this.stack}\nCaused by: ${cause.stack}`;
    }
  }

  /**
   * 序列化为 JSON
   */
  toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      context: this.context,
      cause: this.cause
        ? {
            name: this.cause.name,
            message: this.cause.message,
          }
        : undefined,
    };
  }
}

/**
 * 递归深度超出限制错误
 * 当递归调用超过最大允许深度时抛出
 */
export class RecursiveDepthError extends AiCoreError {
  constructor(requestId: string, currentDepth: number, maxDepth: number) {
    super(
      ErrorCodes.RECURSIVE_DEPTH_EXCEEDED,
      `Maximum recursive depth (${maxDepth}) exceeded at depth ${currentDepth}`,
      {
        requestId,
        currentDepth,
        maxDepth,
      },
    );
    this.name = 'RecursiveDepthError';
  }
}

/**
 * 模型解析失败错误
 * 当模型 ID 无法解析为模型实例时抛出
 */
export class ModelResolutionError extends AiCoreError {
  constructor(modelId: string, providerId: string, cause?: Error) {
    super(
      ErrorCodes.MODEL_RESOLUTION_FAILED,
      `Failed to resolve model: ${modelId}`,
      { modelId, providerId },
      cause,
    );
    this.name = 'ModelResolutionError';
  }
}

/**
 * 参数验证错误
 * 当请求参数验证失败时抛出
 */
export class ParameterValidationError extends AiCoreError {
  constructor(paramName: string, reason: string, value?: unknown) {
    super(
      ErrorCodes.PARAMETER_VALIDATION_FAILED,
      `Invalid parameter '${paramName}': ${reason}`,
      {
        paramName,
        reason,
        value,
      },
    );
    this.name = 'ParameterValidationError';
  }
}

/**
 * 插件执行错误
 * 当插件执行过程中失败时抛出
 */
export class PluginExecutionError extends AiCoreError {
  constructor(pluginName: string, hookName: string, cause: Error) {
    super(
      ErrorCodes.PLUGIN_EXECUTION_FAILED,
      `Plugin '${pluginName}' failed in hook '${hookName}'`,
      {
        pluginName,
        hookName,
      },
      cause,
    );
    this.name = 'PluginExecutionError';
  }
}

/**
 * Provider 配置错误
 * 当 provider 配置无效或缺失时抛出
 */
export class ProviderConfigError extends AiCoreError {
  constructor(providerId: string, reason: string) {
    super(
      ErrorCodes.PROVIDER_CONFIG_ERROR,
      `Provider '${providerId}' configuration error: ${reason}`,
      {
        providerId,
        reason,
      },
    );
    this.name = 'ProviderConfigError';
  }
}

/**
 * 模板加载错误
 * 当模板无法加载时抛出
 */
export class TemplateLoadError extends AiCoreError {
  constructor(templateName: string, cause?: Error) {
    super(
      ErrorCodes.TEMPLATE_LOAD_FAILED,
      `Failed to load template: ${templateName}`,
      { templateName },
      cause,
    );
    this.name = 'TemplateLoadError';
  }
}
