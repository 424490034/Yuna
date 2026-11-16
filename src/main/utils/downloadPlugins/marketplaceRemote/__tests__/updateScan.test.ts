/**
 * @jest-environment node
 */
import { scanMarketplaceUpdates } from '../updateScan';
import type { MarketplaceSecurityPolicy } from '../securityAdvisory';
import type {
  MarketplaceIndexEntry,
  MarketplaceInstalledForScan,
} from '../types';

/** 构造索引条目 */
const createEntry = (
  overrides: Partial<MarketplaceIndexEntry> = {},
): MarketplaceIndexEntry => ({
  id: 'example.plugin',
  name: '示例插件',
  version: '1.1.0',
  description: '示例',
  author: 'Example',
  tags: [],
  channel: 'stable',
  origin: 'community',
  package: {
    url: 'https://cdn.example.com/plugin.zip',
    sha256: 'a'.repeat(64),
    size: 10,
  },
  ...overrides,
});

/** 构造已安装插件 */
const createInstalled = (
  overrides: Partial<MarketplaceInstalledForScan> = {},
): MarketplaceInstalledForScan => ({
  id: 'example.plugin',
  version: '1.0.0',
  sourceType: 'zip',
  origin: 'external',
  ...overrides,
});

/** 构造安全公告 */
const createPolicy = (
  affected: MarketplaceSecurityPolicy['advisories'][number]['affected'],
  status: 'active' | 'withdrawn' = 'active',
): MarketplaceSecurityPolicy => ({
  schemaVersion: 1,
  advisories: [
    { id: 'ADV-1', status, reason: 'malware', affected },
  ],
});

describe('scanMarketplaceUpdates', () => {
  it('严格更高版本输出可更新列表', () => {
    const result = scanMarketplaceUpdates({
      installed: [createInstalled()],
      entries: [createEntry()],
      hostVersion: '2.0.0',
    });
    expect(result.updates).toEqual([
      expect.objectContaining({
        id: 'example.plugin',
        currentVersion: '1.0.0',
        latestVersion: '1.1.0',
        channel: 'community',
      }),
    ]);
    expect(result.blocked).toEqual([]);
  });

  it('相同或更低版本不产生更新', () => {
    const result = scanMarketplaceUpdates({
      installed: [createInstalled()],
      entries: [createEntry({ version: '1.0.0' })],
      hostVersion: '2.0.0',
    });
    expect(result.updates).toEqual([]);
  });

  it('内置通道只匹配内置条目且保持只读', () => {
    const builtinInstalled = createInstalled({
      origin: 'builtin',
      sourceType: 'builtin',
    });
    const builtin = scanMarketplaceUpdates({
      installed: [builtinInstalled],
      entries: [createEntry({ origin: 'builtin' })],
      hostVersion: '2.0.0',
    });
    expect(builtin.updates[0].channel).toBe('builtin');

    const community = scanMarketplaceUpdates({
      installed: [builtinInstalled],
      entries: [createEntry({ origin: 'community' })],
      hostVersion: '2.0.0',
    });
    expect(community.updates).toEqual([]);
  });

  it('外部插件不匹配内置条目', () => {
    const result = scanMarketplaceUpdates({
      installed: [createInstalled()],
      entries: [createEntry({ origin: 'builtin' })],
      hostVersion: '2.0.0',
    });
    expect(result.updates).toEqual([]);
  });

  it('引擎不兼容时进入阻止列表', () => {
    const result = scanMarketplaceUpdates({
      installed: [createInstalled()],
      entries: [createEntry({ engines: { yuna: '^3.0.0' } })],
      hostVersion: '2.0.0',
    });
    expect(result.updates).toEqual([]);
    expect(result.blocked[0].reasons.join()).toContain('不兼容当前宿主版本');
  });

  it('安全公告命中时阻止，撤回后放行', () => {
    const entries = [createEntry()];
    const blocked = scanMarketplaceUpdates({
      installed: [createInstalled()],
      entries,
      hostVersion: '2.0.0',
      policy: createPolicy([{ type: 'version', id: 'example.plugin' }]),
    });
    expect(blocked.blocked[0].advisoryIds).toEqual(['ADV-1']);

    const withdrawn = scanMarketplaceUpdates({
      installed: [createInstalled()],
      entries,
      hostVersion: '2.0.0',
      policy: createPolicy(
        [{ type: 'version', id: 'example.plugin' }],
        'withdrawn',
      ),
    });
    expect(withdrawn.updates).toHaveLength(1);
  });

  it('归档摘要命中也阻止', () => {
    const result = scanMarketplaceUpdates({
      installed: [createInstalled()],
      entries: [createEntry()],
      hostVersion: '2.0.0',
      policy: createPolicy([{ type: 'archive', sha256: 'a'.repeat(64) }]),
    });
    expect(result.blocked[0].advisoryIds).toEqual(['ADV-1']);
  });

  it('签名者变化时阻止', () => {
    const result = scanMarketplaceUpdates({
      installed: [createInstalled({ signerKeyId: 'key-a' })],
      entries: [createEntry({ signerKeyId: 'key-b' })],
      hostVersion: '2.0.0',
    });
    expect(result.updates).toEqual([]);
    expect(result.blocked[0].reasons.join()).toContain('签名者已变更');
  });

  it('发布方撤销与缺少包时阻止', () => {
    const revoked = scanMarketplaceUpdates({
      installed: [createInstalled()],
      entries: [createEntry({ revoked: true })],
      hostVersion: '2.0.0',
    });
    expect(revoked.blocked[0].reasons.join()).toContain('撤销');

    const missing = scanMarketplaceUpdates({
      installed: [createInstalled()],
      entries: [createEntry({ package: undefined })],
      hostVersion: '2.0.0',
    });
    expect(missing.blocked[0].reasons.join()).toContain('缺少可安装的包');
  });
});
