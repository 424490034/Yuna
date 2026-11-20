/**
 * WebKit 域 — 只读探测宿主可执行文件、版本与安装元数据。
 */

import {
  probeWebkitHost,
} from '../../../../aiRuntime/ide/browser/browserWebkitCore';
import type {
  Phase7DomainAction,
  Phase7DomainContext,
  Phase7DomainDefinition,
} from './types';
import { readBoundedNumber, readOptionalString } from './support';

/** 探测 WebKit 宿主状态 */
async function readWebkitStatus(context: Phase7DomainContext): Promise<Record<string, unknown>> {
  /** 调用方显式配置的宿主路径 */
  const configuredPath = readOptionalString(context.payload, 'configuredPath');
  /** 版本查询超时（毫秒，限制在 100~10000） */
  const versionTimeoutMs = readBoundedNumber(context.payload, 'versionTimeoutMs', 100, 10_000);
  /** 宿主可用性探测结果 */
  const availability = await probeWebkitHost({ configuredPath, versionTimeoutMs });
  return { domain: 'webkit', ...availability };
}

/** WebKit 域动作表（status 与 health 同源） */
const webkitActions: Record<string, Phase7DomainAction> = {
  status: readWebkitStatus,
  health: readWebkitStatus,
};

/** WebKit 域定义 */
export const webkitDomain: Phase7DomainDefinition = { actions: webkitActions };
