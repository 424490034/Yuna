/**
 * Spotlight 域 — 默认关闭；显式启用后执行真实工作区查询并返回排序结果。
 */

import {
  resolveSpotlightPolicy,
} from '../../../../aiRuntime/ide/spotlight/spotlightPolicyCore';
import {
  querySpotlightWorkspace,
} from '../../../../aiRuntime/ide/spotlight/spotlightQueryCore';
import type {
  SpotlightPolicyOverrides,
} from '../../../../aiRuntime/ide/spotlight/spotlightTypes';
import type {
  Phase7DomainAction,
  Phase7DomainContext,
  Phase7DomainDefinition,
} from './types';
import {
  isRecord,
  readBoundedNumber,
  readOptionalBoolean,
  readOptionalString,
  readRequiredString,
} from './support';

/** 读取 Spotlight 策略状态 */
function readSpotlightStatus(): Record<string, unknown> {
  /** 默认策略（关闭） */
  const policy = resolveSpotlightPolicy();
  return { domain: 'spotlight', ...policy };
}

/** 把原始负载转换为 Spotlight 策略覆盖 */
function readSpotlightPolicy(raw: Record<string, unknown> | undefined): SpotlightPolicyOverrides | undefined {
  if (!raw) {
    return undefined;
  }
  return {
    enabled: readOptionalBoolean(raw, 'enabled'),
    maxCandidates: readBoundedNumber(raw, 'maxCandidates', 1, 20_000),
    maxTopN: readBoundedNumber(raw, 'maxTopN', 1, 100),
  };
}

/** 执行 Spotlight 工作区查询 */
async function querySpotlight(context: Phase7DomainContext): Promise<Record<string, unknown>> {
  /** 查询根目录 */
  const root = readRequiredString(context.payload, 'root');
  /** 查询词 */
  const query = readRequiredString(context.payload, 'query');
  /** 可选的相对范围 */
  const scope = readOptionalString(context.payload, 'scope');
  /** 策略覆盖（仅显式 enabled 才启用） */
  const policy = readSpotlightPolicy(
    isRecord(context.payload.policy) ? context.payload.policy : undefined,
  );
  /** 查询结果 */
  const result = await querySpotlightWorkspace({ root, query, scope, policy });
  return { domain: 'spotlight', ...result };
}

/** Spotlight 域动作表 */
const spotlightActions: Record<string, Phase7DomainAction> = {
  status: readSpotlightStatus,
  health: readSpotlightStatus,
  query: querySpotlight,
};

/** Spotlight 域定义 */
export const spotlightDomain: Phase7DomainDefinition = { actions: spotlightActions };
