// info 后端事务管理器
// info 支持多步骤事务执行、逆序回滚、上下文传递

import { aiLogger } from '../../../../logger';

// info 事务步骤定义
export interface TransactionStep<TContext = Record<string, unknown>> {
  // info 步骤名称（用于日志和回滚追踪）
  name: string;
  // info 执行步骤
  execute: (context: TContext) => Promise<void>;
  // info 回滚步骤（可选，未提供时跳过回滚）
  rollback?: (context: TContext) => Promise<void>;
}

// info 事务执行结果
export interface TransactionResult {
  // info 是否全部成功
  success: boolean;
  // info 已执行的步骤名称列表
  executedSteps: string[];
  // info 失败步骤名称（如果失败）
  failedStep?: string;
  // info 错误信息
  error?: Error;
  // info 回滚的步骤名称列表
  rolledBackSteps: string[];
}

// info 事务管理器
// info 支持：执行多步骤操作、失败时逆序回滚、回滚异常容错
export class TransactionManager<TContext = Record<string, unknown>> {
  // info 事务步骤列表
  private steps: TransactionStep<TContext>[] = [];
  // info 已执行的步骤列表（用于回滚）
  private executedSteps: TransactionStep<TContext>[] = [];

  // info 添加事务步骤
  addStep(step: TransactionStep<TContext>): this {
    this.steps.push(step);
    return this;
  }

  // info 批量添加步骤
  addSteps(steps: TransactionStep<TContext>[]): this {
    this.steps.push(...steps);
    return this;
  }

  // info 获取步骤数量
  get stepCount(): number {
    return this.steps.length;
  }

  // info 执行事务
  async execute(context: TContext): Promise<TransactionResult> {
    // info 重置已执行步骤
    this.executedSteps = [];
    const executedStepNames: string[] = [];
    const rolledBackSteps: string[] = [];

    try {
      for (const step of this.steps) {
        aiLogger.info(`[事务] 执行步骤: ${step.name}`);
        await step.execute(context);
        this.executedSteps.push(step);
        executedStepNames.push(step.name);
      }

      return {
        success: true,
        executedSteps: executedStepNames,
        rolledBackSteps,
      };
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      const failedStep = this.steps[this.executedSteps.length]?.name;
      aiLogger.error(`[事务] 步骤 "${failedStep}" 执行失败:`, err.message);

      // info 逆序回滚已执行的步骤
      for (const step of this.executedSteps.reverse()) {
        if (step.rollback) {
          try {
            aiLogger.warn(`[事务] 回滚步骤: ${step.name}`);
            await step.rollback(context);
            rolledBackSteps.push(step.name);
          } catch (rollbackError) {
            const rbErr =
              rollbackError instanceof Error
                ? rollbackError
                : new Error(String(rollbackError));
            aiLogger.error(
              `[事务] 回滚步骤 "${step.name}" 失败:`,
              rbErr.message,
            );
            // info 回滚失败不中断，继续回滚其他步骤
            rolledBackSteps.push(`${step.name}(回滚失败)`);
          }
        }
      }

      return {
        success: false,
        executedSteps: executedStepNames,
        failedStep,
        error: err,
        rolledBackSteps,
      };
    }
  }

  // info 重置事务（清除所有步骤）
  reset(): void {
    this.steps = [];
    this.executedSteps = [];
  }
}

// info 创建事务管理器实例
export function createTransaction<TContext = Record<string, unknown>>(): TransactionManager<TContext> {
  return new TransactionManager<TContext>();
}