/**
 * Eval 域 — 暴露归一化设置与开关状态，默认关闭且不创建内核。
 */

import {
  resolveEvalSettings,
} from '../../../../aiRuntime/ide/eval/evalSettingsResolveCore';
import {
  EvalSettingsValidationError,
} from '../../../../aiRuntime/ide/eval/evalSettingsResolveTypes';
import {
  Phase7RuntimeDomainError,
  type Phase7DomainAction,
  type Phase7DomainContext,
  type Phase7DomainDefinition,
} from './types';
import { isRecord, readOptionalString } from './support';

/** 读取 Eval 设置状态（只读，不启动内核） */
function readEvalStatus(context: Phase7DomainContext): Record<string, unknown> {
  try {
    /** 归一化后的 Eval 设置 */
    const settings = resolveEvalSettings({
      stored: isRecord(context.payload.settings) ? context.payload.settings : undefined,
      baseDir: readOptionalString(context.payload, 'baseDir'),
    });
    return {
      domain: 'eval',
      enabled: settings.enabled,
      language: settings.language,
      perCellTimeoutMs: settings.perCellTimeoutMs,
      totalBudgetMs: settings.totalBudgetMs,
      outputLimits: settings.outputLimits,
      memoryLimitBytes: settings.memoryLimitBytes,
      maxCells: settings.maxCells,
      maxToolCalls: settings.maxToolCalls,
      maxCodeBytes: settings.maxCodeBytes,
      maxPreludeBytes: settings.maxPreludeBytes,
      approvalTtlMs: settings.approvalTtlMs,
      allowedRoots: settings.allowedRoots,
      toolPolicy: settings.toolPolicy,
    };
  } catch (error) {
    if (error instanceof EvalSettingsValidationError) {
      throw new Phase7RuntimeDomainError('invalid-payload', error.message);
    }
    throw error;
  }
}

/** Eval 域动作表（status 与 health 同源） */
const evalActions: Record<string, Phase7DomainAction> = {
  status: readEvalStatus,
  health: readEvalStatus,
};

/** Eval 域定义 */
export const evalDomain: Phase7DomainDefinition = { actions: evalActions };
