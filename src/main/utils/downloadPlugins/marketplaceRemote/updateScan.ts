import semver from 'semver';
import { checkMarketplaceCompatibility } from './compatibility';
import {
  evaluatePublisherSigner,
  type PublisherSignerState,
  type PublisherTrustState,
} from './publisherTrust';
import {
  evaluateSecurityAdvisories,
  type MarketplaceSecurityPolicy,
} from './securityAdvisory';
import type {
  MarketplaceBlockedUpdate,
  MarketplaceIndexEntry,
  MarketplaceInstalledForScan,
  MarketplaceUpdateChannel,
  MarketplaceUpdateInfo,
  MarketplaceUpdateScanResult,
} from './types';

/** 更新扫描参数 */
export interface ScanMarketplaceUpdatesOptions {
  /** 已安装插件 */
  installed: ReadonlyArray<MarketplaceInstalledForScan>;
  /** 远程索引条目 */
  entries: ReadonlyArray<MarketplaceIndexEntry>;
  /** 宿主版本 */
  hostVersion?: string;
  /** 安全公告策略 */
  policy?: MarketplaceSecurityPolicy | null;
  /** 发布者信任状态 */
  publisherTrust?: PublisherTrustState | null;
  /** 时间源 */
  now?: () => number;
}

/** 判断渠道是否匹配 */
const channelMatches = (
  installed: MarketplaceInstalledForScan,
  entry: MarketplaceIndexEntry,
  channel: MarketplaceUpdateChannel,
): boolean => {
  if (channel === 'builtin') {
    return entry.origin === 'builtin';
  }
  return entry.origin !== 'builtin';
};

/**
 * 扫描可更新插件
 * 仅输出列表，不执行自动安装；内置通道保持客户端只读。
 * @param options 扫描参数
 * @returns 扫描结果
 */
export const scanMarketplaceUpdates = (
  options: ScanMarketplaceUpdatesOptions,
): MarketplaceUpdateScanResult => {
  const now = options.now ?? Date.now;
  const entries = new Map<string, MarketplaceIndexEntry>();
  options.entries.forEach((entry) => entries.set(entry.id, entry));
  const trust = options.publisherTrust?.plugins ?? {};
  const updates: MarketplaceUpdateInfo[] = [];
  const blocked: MarketplaceBlockedUpdate[] = [];

  options.installed.forEach((installed) => {
    if (installed.sourceType === 'dev') {
      return;
    }
    const entry = entries.get(installed.id);
    if (!entry) {
      return;
    }
    const channel: MarketplaceUpdateChannel =
      installed.origin === 'builtin' ? 'builtin' : 'community';
    if (!channelMatches(installed, entry, channel)) {
      return;
    }
    if (
      !semver.valid(entry.version) ||
      !semver.valid(installed.version) ||
      !semver.gt(entry.version, installed.version)
    ) {
      return;
    }
    const reasons = [
      ...checkMarketplaceCompatibility(entry, options.hostVersion).reasons,
    ];
    if (entry.revoked) {
      reasons.push('插件已被发布方撤销');
    }
    const advisory = evaluateSecurityAdvisories(options.policy, {
      id: entry.id,
      version: entry.version,
      archiveSha256: entry.package?.sha256,
    });
    if (advisory.blocked) {
      reasons.push(
        `插件命中安全公告：${advisory.advisoryIds.join(', ')}`,
      );
    }
    const previous: PublisherSignerState | undefined =
      trust[installed.id] ??
      (installed.signerKeyId
        ? {
            signerKeyId: installed.signerKeyId,
            version: installed.version,
            updatedAt: 0,
          }
        : undefined);
    const transition = evaluatePublisherSigner(previous, entry.signerKeyId);
    if (transition.status === 'changed') {
      reasons.push(
        `插件签名者已变更：${transition.from} → ${transition.to}`,
      );
    }
    if (channel === 'community' && !entry.package) {
      reasons.push('插件缺少可安装的包');
    }
    if (reasons.length > 0) {
      blocked.push({
        id: entry.id,
        currentVersion: installed.version,
        latestVersion: entry.version,
        channel,
        reasons,
        advisoryIds: advisory.advisoryIds,
      });
      return;
    }
    updates.push({
      id: entry.id,
      currentVersion: installed.version,
      latestVersion: entry.version,
      channel,
      ...(entry.origin ? { origin: entry.origin } : {}),
      signerChanged: false,
      ...(entry.package ? { package: entry.package } : {}),
    });
  });

  return { updates, blocked, checkedAt: now() };
};
