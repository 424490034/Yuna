import semver from 'semver';
import type { DownloadPluginInstallRecord } from '../external/externalTypes';
import { checkMarketplaceCompatibility } from './compatibility';
import {
  evaluatePublisherSigner,
  type PublisherTrustState,
} from './publisherTrust';
import {
  evaluateSecurityAdvisories,
  type MarketplaceSecurityPolicy,
} from './securityAdvisory';
import type {
  MarketplaceIndexEntry,
  RemoteMarketplaceItem,
} from './types';

/** 构造市场条目参数 */
export interface BuildMarketplaceItemOptions {
  /** 远程索引条目 */
  entry: MarketplaceIndexEntry;
  /** 本地安装记录 */
  record?: DownloadPluginInstallRecord;
  /** 安全公告策略 */
  policy: MarketplaceSecurityPolicy | null;
  /** 宿主版本 */
  hostVersion: string;
  /** 发布者信任状态 */
  trust: PublisherTrustState;
}

/** 判断是否存在可用更新 */
const hasUpdate = (
  entry: MarketplaceIndexEntry,
  record: DownloadPluginInstallRecord | undefined,
): boolean =>
  Boolean(
    record &&
      semver.valid(entry.version) &&
      semver.valid(record.version) &&
      semver.gt(entry.version, record.version),
  );

/**
 * 构造带门禁标记的市场条目
 * @param options 构造参数
 * @returns 市场条目
 */
export const buildMarketplaceItem = ({
  entry,
  record,
  policy,
  hostVersion,
  trust,
}: BuildMarketplaceItemOptions): RemoteMarketplaceItem => {
  const compatibility = checkMarketplaceCompatibility(entry, hostVersion);
  const advisory = evaluateSecurityAdvisories(policy, {
    id: entry.id,
    version: entry.version,
    archiveSha256: entry.package?.sha256,
  });
  const previousSigner =
    trust.plugins[entry.id] ??
    (record?.signatureKeyId
      ? {
          signerKeyId: record.signatureKeyId,
          version: record.version,
          updatedAt: record.updatedAt,
        }
      : undefined);
  const transition = evaluatePublisherSigner(previousSigner, entry.signerKeyId);
  const signerChanged = transition.status === 'changed';
  const blockReasons = [...compatibility.reasons];
  if (entry.revoked) {
    blockReasons.push('插件已被发布方撤销');
  }
  if (advisory.blocked) {
    blockReasons.push(`插件命中安全公告：${advisory.advisoryIds.join(', ')}`);
  }
  if (signerChanged && transition.status === 'changed') {
    blockReasons.push(
      `插件签名者已变更：${transition.from} → ${transition.to}`,
    );
  }
  const blocked = blockReasons.length > 0;
  return {
    ...entry,
    marketplaceSource: 'remote',
    remoteVersion: entry.version,
    installed: Boolean(record),
    ...(record ? { installedVersion: record.version } : {}),
    updateAvailable: hasUpdate(entry, record),
    compatibility,
    advisory,
    signerChanged,
    blocked,
    blockReasons,
    installable: Boolean(entry.package) && !blocked,
  };
};

/**
 * 断言市场条目允许安装或更新
 * @param item 市场条目
 */
export const assertMarketplaceItemUsable = (
  item: RemoteMarketplaceItem,
): void => {
  if (item.revoked) {
    throw new Error(`插件已撤销：${item.id}`);
  }
  if (!item.compatibility.compatible) {
    throw new Error(
      `插件与当前宿主不兼容：${item.compatibility.reasons.join('；')}`,
    );
  }
  if (item.advisory.blocked) {
    throw new Error(
      `插件已被安全公告阻断：${item.advisory.advisoryIds.join(', ')}`,
    );
  }
  if (item.signerChanged) {
    throw new Error(`插件签名者已变更，已阻止安装或更新：${item.id}`);
  }
  if (!item.package) {
    throw new Error(`插件缺少可安装的包：${item.id}`);
  }
};
