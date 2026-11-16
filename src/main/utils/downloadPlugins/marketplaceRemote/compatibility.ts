import semver from 'semver';
import { resolveHostVersion } from '../external/compatibility';
import {
  hostPermissionRisk,
  parseHostPermissions,
  type HostPermissionRisk,
} from '../external/hostPermissions';
import type {
  MarketplaceCompatibility,
  MarketplaceIndexEntry,
} from './types';

/** 校验引擎范围，返回不兼容原因 */
const checkEngineRange = (range: string | undefined, hostVersion: string): string[] => {
  if (!range) {
    return [];
  }
  if (!semver.validRange(range)) {
    return [`插件 engines.yuna 不是合法 semver 范围：${range}`];
  }
  if (!semver.valid(hostVersion)) {
    return [`宿主版本不合法，无法校验插件兼容性：${hostVersion}`];
  }
  if (!semver.satisfies(hostVersion, range, { includePrerelease: true })) {
    return [`插件不兼容当前宿主版本：要求 yuna ${range}，当前 ${hostVersion}`];
  }
  return [];
};

/** 校验网络作用域，返回规范化结果与不兼容原因 */
const checkHostPermissions = (
  patterns: ReadonlyArray<string> | undefined,
): {
  hostPermissions: string[];
  hostPermissionRisk: HostPermissionRisk;
  reasons: string[];
} => {
  if (!patterns || patterns.length === 0) {
    return { hostPermissions: [], hostPermissionRisk: 'low', reasons: [] };
  }
  try {
    const hostPermissions = parseHostPermissions(patterns);
    return {
      hostPermissions,
      hostPermissionRisk: hostPermissionRisk(hostPermissions),
      reasons: [],
    };
  } catch (error) {
    return {
      hostPermissions: [...patterns],
      hostPermissionRisk: 'high',
      reasons: [
        `插件 hostPermissions 配置非法：${
          error instanceof Error ? error.message : String(error)
        }`,
      ],
    };
  }
};

/**
 * 校验远程条目与当前宿主的兼容性
 * @param entry 远程索引条目
 * @param hostVersion 宿主版本，默认自动解析
 * @returns 兼容性结果
 */
export const checkMarketplaceCompatibility = (
  entry: MarketplaceIndexEntry,
  hostVersion = resolveHostVersion(),
): MarketplaceCompatibility => {
  const engine = (entry.engines ?? {}) as { yuna?: string };
  const reasons = checkEngineRange(engine.yuna, hostVersion);
  const hosts = checkHostPermissions(entry.hostPermissions);
  return {
    compatible: reasons.length === 0 && hosts.reasons.length === 0,
    reasons: [...reasons, ...hosts.reasons],
    hostPermissions: hosts.hostPermissions,
    hostPermissionRisk: hosts.hostPermissionRisk,
    ...(engine.yuna ? { engineRange: engine.yuna } : {}),
  };
};
