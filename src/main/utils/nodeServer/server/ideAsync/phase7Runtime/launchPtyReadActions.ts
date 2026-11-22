/**
 * 启动域 PTY 只读与收尾动作 — 状态、输出读取与停止。
 */

import {
  assertPtyEnabled,
  mapPtyFailure,
  readPtyOutputChars,
  readPtyOwner,
  readRequiredPtySessionId,
} from './launchPtyInput';
import {
  DEFAULT_PTY_PROVIDER_IDS,
  readPtyDefaults,
  requirePtySession,
  type LaunchPtyDependencies,
} from './launchPtyActionSupport';
import type {
  Phase7DomainAction,
  Phase7DomainContext,
} from './types';

/** 创建状态动作 */
function createStatusAction(deps: LaunchPtyDependencies): Phase7DomainAction {
  return (context: Phase7DomainContext): Record<string, unknown> => {
    assertPtyEnabled(context.payload);
    /** PTY 宿主服务 */
    const service = deps.getService();
    /** 归属标识 */
    const owner = readPtyOwner(
      context.payload,
      readPtyDefaults(deps, DEFAULT_PTY_PROVIDER_IDS).owner,
    );
    /** 会话标识 */
    const sessionId = readRequiredPtySessionId(context.payload);
    return {
      domain: 'launch',
      action: 'ptyStatus',
      session: requirePtySession({ service, sessionId, owner }),
    };
  };
}

/** 创建输出读取动作 */
function createOutputAction(deps: LaunchPtyDependencies): Phase7DomainAction {
  return (context: Phase7DomainContext): Record<string, unknown> => {
    assertPtyEnabled(context.payload);
    /** PTY 宿主服务 */
    const service = deps.getService();
    /** 归属标识 */
    const owner = readPtyOwner(
      context.payload,
      readPtyDefaults(deps, DEFAULT_PTY_PROVIDER_IDS).owner,
    );
    /** 会话标识 */
    const sessionId = readRequiredPtySessionId(context.payload);
    /** 会话快照 */
    const snapshot = requirePtySession({ service, sessionId, owner });
    /** 读取字符上限 */
    const maxChars = readPtyOutputChars(context.payload);
    /** 是否存在截断 */
    const truncated = snapshot.output.length > maxChars;
    return {
      domain: 'launch',
      action: 'ptyOutput',
      sessionId,
      status: snapshot.status,
      output: truncated ? snapshot.output.slice(snapshot.output.length - maxChars) : snapshot.output,
      totalChars: snapshot.output.length,
      truncated,
    };
  };
}

/** 创建停止动作 */
function createStopAction(deps: LaunchPtyDependencies): Phase7DomainAction {
  return async (context: Phase7DomainContext): Promise<Record<string, unknown>> => {
    assertPtyEnabled(context.payload);
    /** PTY 宿主服务 */
    const service = deps.getService();
    /** 归属标识 */
    const owner = readPtyOwner(
      context.payload,
      readPtyDefaults(deps, DEFAULT_PTY_PROVIDER_IDS).owner,
    );
    /** 会话标识 */
    const sessionId = readRequiredPtySessionId(context.payload);
    requirePtySession({ service, sessionId, owner });
    /** 停止结果 */
    const result = await service.stop(sessionId);
    if (!result.ok) {
      throw mapPtyFailure(result);
    }
    return { domain: 'launch', action: 'ptyStop', session: result.session };
  };
}

/** 创建只读与收尾动作表 */
export function createPtyReadActions(
  deps: LaunchPtyDependencies,
): Record<string, Phase7DomainAction> {
  return {
    ptyStop: createStopAction(deps),
    ptyStatus: createStatusAction(deps),
    ptyOutput: createOutputAction(deps),
  };
}

