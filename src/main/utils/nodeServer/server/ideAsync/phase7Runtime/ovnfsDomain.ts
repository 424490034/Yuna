/**
 * OVNFS 域 — 只读返回后端选择与任务统计，默认 worktree 且 OVNFS 关闭。
 */

import type { OvnfsPolicyInput } from '../../../../aiRuntime/ide/ovnfs/ovnfsPolicyCore';
import {
  createOvnfsServiceFacade,
  type OvnfsServiceFacade,
} from '../../../../aiRuntime/ide/ovnfs/ovnfsServiceFacadeCore';
import type {
  Phase7DomainAction,
  Phase7DomainContext,
  Phase7DomainDefinition,
} from './types';
import { isRecord, readOptionalBoolean } from './support';

/** 进程内共享的 OVNFS 宿主门面（惰性创建） */
let facade: OvnfsServiceFacade | null = null;

/** 获取 OVNFS 宿主门面 */
function getFacade(): OvnfsServiceFacade {
  if (!facade) {
    facade = createOvnfsServiceFacade();
  }
  return facade;
}

/** 把原始负载转换为 OVNFS 策略入参（字段保留 unknown，由策略层归一化） */
function readOvnfsPolicy(raw: Record<string, unknown>): OvnfsPolicyInput {
  return {
    enabled: raw.enabled,
    allowedRoots: raw.allowedRoots,
    accessMode: raw.accessMode,
    maxFileSizeBytes: raw.maxFileSizeBytes,
    allowNetwork: raw.allowNetwork,
  };
}

/** 读取 OVNFS 后端状态 */
function readOvnfsStatus(context: Phase7DomainContext): Record<string, unknown> {
  /** 原始策略负载 */
  const policy = isRecord(context.payload.policy)
    ? readOvnfsPolicy(context.payload.policy)
    : undefined;
  /** 后端状态 */
  const status = getFacade().backendStatus({
    policy,
    ovnfsAvailable: readOptionalBoolean(context.payload, 'ovnfsAvailable'),
    worktreeAvailable: readOptionalBoolean(context.payload, 'worktreeAvailable'),
  });
  return { domain: 'ovnfs', ...status };
}

/** OVNFS 域动作表（status 与 health 同源） */
const ovnfsActions: Record<string, Phase7DomainAction> = {
  status: readOvnfsStatus,
  health: readOvnfsStatus,
};

/** OVNFS 域定义 */
export const ovnfsDomain: Phase7DomainDefinition = { actions: ovnfsActions };
