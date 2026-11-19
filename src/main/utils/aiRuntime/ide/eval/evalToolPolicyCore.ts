import { isAbsolute, relative, resolve } from 'node:path';

// Eval 工具操作类别
export type EvalToolOperation = 'read' | 'write' | 'execute' | 'network';

// 策略判定结果代码
export type EvalToolDecisionCode =
  | 'allowed'
  | 'disabled'
  | 'tool-not-allowed'
  | 'approval-required'
  | 'read-only'
  | 'path-outside-scope'
  | 'network-denied'
  | 'command-denied'
  | 'call-limit-exceeded';

// Eval 工具策略配置
export interface EvalToolPolicyOptions {
  enabled?: boolean;
  allowedTools?: string[];
  requireApproval?: boolean;
  readOnly?: boolean;
  allowedPaths?: string[];
  rootDir?: string;
  allowNetwork?: boolean;
  allowCommands?: boolean;
  maxCalls?: number;
}

// Eval 工具调用请求
export interface EvalToolRequest {
  tool: string;
  operation?: EvalToolOperation;
  path?: string;
  command?: string;
  approved?: boolean;
}

// Eval 工具策略判定
export interface EvalToolDecision {
  allowed: boolean;
  code: EvalToolDecisionCode;
  reason: string;
  tool: string;
  operation: EvalToolOperation;
  requiresApproval: boolean;
}

// 归一化后的策略配置
interface ResolvedPolicyOptions {
  enabled: boolean;
  allowedTools: string[] | null;
  requireApproval: boolean;
  readOnly: boolean;
  allowedPaths: string[] | null;
  rootDir: string;
  allowNetwork: boolean;
  allowCommands: boolean;
  maxCalls: number | null;
}

// 按工具名称推断操作类别，未知工具按命令执行处理
function inferOperation(tool: string): EvalToolOperation {
  const name = tool.toLowerCase();
  if (['read', 'view', 'cat', 'list', 'glob', 'grep'].includes(name)) {
    return 'read';
  }
  if (['edit', 'write', 'create', 'delete', 'remove', 'patch'].includes(name)) {
    return 'write';
  }
  if (['fetch', 'http', 'request', 'curl', 'web', 'download'].includes(name)) {
    return 'network';
  }
  return 'execute';
}

// 归一化可选配置，默认全拒绝
function resolvePolicyOptions(options: EvalToolPolicyOptions): ResolvedPolicyOptions {
  return {
    enabled: options.enabled ?? false,
    allowedTools: options.allowedTools ?? null,
    requireApproval: options.requireApproval ?? false,
    readOnly: options.readOnly ?? false,
    allowedPaths: options.allowedPaths ?? null,
    rootDir: resolve(options.rootDir ?? process.cwd()),
    allowNetwork: options.allowNetwork ?? false,
    allowCommands: options.allowCommands ?? false,
    maxCalls: typeof options.maxCalls === 'number' ? options.maxCalls : null,
  };
}

// 判断目标路径是否位于作用域内
function isWithinScope(scope: string, target: string): boolean {
  const relativePath = relative(scope, target);
  return relativePath === '' || (!relativePath.startsWith('..') && !isAbsolute(relativePath));
}

// 构造判定结果
function buildDecision(
  request: EvalToolRequest,
  operation: EvalToolOperation,
  allowed: boolean,
  code: EvalToolDecisionCode,
  reason: string,
): EvalToolDecision {
  return {
    allowed,
    code,
    reason,
    tool: request.tool,
    operation,
    requiresApproval: code === 'approval-required',
  };
}

// Eval 工具策略判定器
export class EvalToolPolicy {
  private readonly options: ResolvedPolicyOptions;
  private callCountValue = 0;

  constructor(options: EvalToolPolicyOptions = {}) {
    this.options = resolvePolicyOptions(options);
  }

  // 当前会话已放行的调用次数
  get callCount(): number {
    return this.callCountValue;
  }

  // 重置调用计数
  reset(): void {
    this.callCountValue = 0;
  }

  // 判定一次工具调用是否允许
  evaluate(request: EvalToolRequest): EvalToolDecision {
    const operation = request.operation ?? inferOperation(request.tool);
    const options = this.options;

    if (!options.enabled) {
      return buildDecision(request, operation, false, 'disabled', 'Eval 工具默认禁用，请显式启用');
    }
    if (options.allowedTools && !options.allowedTools.includes(request.tool)) {
      return buildDecision(
        request,
        operation,
        false,
        'tool-not-allowed',
        `工具 ${request.tool} 不在允许列表中`,
      );
    }
    if (options.readOnly && (operation === 'write' || operation === 'execute')) {
      return buildDecision(request, operation, false, 'read-only', '只读模式下禁止写入或执行命令');
    }
    if (operation === 'network' && !options.allowNetwork) {
      return buildDecision(request, operation, false, 'network-denied', '网络访问未获授权');
    }
    if (operation === 'execute' && !options.allowCommands) {
      return buildDecision(request, operation, false, 'command-denied', '命令执行未获授权');
    }

    if ((operation === 'read' || operation === 'write') && request.path) {
      const target = resolve(options.rootDir, request.path);
      const scopes = options.allowedPaths
        ? options.allowedPaths.map((scope) => resolve(options.rootDir, scope))
        : [options.rootDir];
      if (!scopes.some((scope) => isWithinScope(scope, target))) {
        return buildDecision(
          request,
          operation,
          false,
          'path-outside-scope',
          `路径 ${request.path} 超出允许的作用域`,
        );
      }
    }

    if (options.requireApproval && request.approved !== true) {
      return buildDecision(
        request,
        operation,
        false,
        'approval-required',
        `工具 ${request.tool} 需要用户审批后才能执行`,
      );
    }
    if (options.maxCalls !== null && this.callCountValue >= options.maxCalls) {
      return buildDecision(
        request,
        operation,
        false,
        'call-limit-exceeded',
        `工具调用次数已达到上限 ${options.maxCalls}`,
      );
    }

    this.callCountValue += 1;
    return buildDecision(request, operation, true, 'allowed', '允许执行');
  }
}

// 创建 Eval 工具策略判定器
export function createEvalToolPolicy(options: EvalToolPolicyOptions = {}): EvalToolPolicy {
  return new EvalToolPolicy(options);
}
