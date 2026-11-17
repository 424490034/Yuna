/**
 * @jest-environment node
 */
import { checkMarketplaceCompatibility } from '../compatibility';
import type { MarketplaceIndexEntry } from '../types';

/** 创建索引条目 */
const createEntry = (
  overrides: Partial<MarketplaceIndexEntry> = {},
): MarketplaceIndexEntry => ({
  id: 'example.plugin',
  name: '示例插件',
  version: '1.0.0',
  description: '示例',
  author: 'Example',
  tags: [],
  channel: 'stable',
  ...overrides,
});

describe('checkMarketplaceCompatibility', () => {
  it('未声明约束时兼容', () => {
    const result = checkMarketplaceCompatibility(createEntry(), '2.0.0');
    expect(result).toMatchObject({
      compatible: true,
      reasons: [],
      hostPermissionRisk: 'low',
    });
  });

  it('engines.yuna 满足时兼容', () => {
    const result = checkMarketplaceCompatibility(
      createEntry({ engines: { yuna: '>=1.0.0 <3.0.0' } }),
      '2.0.0',
    );
    expect(result.compatible).toBe(true);
    expect(result.engineRange).toBe('>=1.0.0 <3.0.0');
  });

  it('engines.yuna 不满足时标记不兼容', () => {
    const result = checkMarketplaceCompatibility(
      createEntry({ engines: { yuna: '^3.0.0' } }),
      '2.0.0',
    );
    expect(result.compatible).toBe(false);
    expect(result.reasons.join()).toContain('不兼容当前宿主版本');
  });

  it('engines.yuna 非法时标记不兼容', () => {
    const result = checkMarketplaceCompatibility(
      createEntry({ engines: { yuna: 'not-a-range' } }),
      '2.0.0',
    );
    expect(result.compatible).toBe(false);
    expect(result.reasons.join()).toContain('不是合法 semver 范围');
  });

  it('合法网络作用域输出风险等级', () => {
    const result = checkMarketplaceCompatibility(
      createEntry({ hostPermissions: ['https://*.example.com/files/*'] }),
      '2.0.0',
    );
    expect(result.compatible).toBe(true);
    expect(result.hostPermissionRisk).toBe('medium');
    expect(result.hostPermissions).toEqual([
      'https://*.example.com/files/*',
    ]);
  });

  it('非法网络作用域标记不兼容', () => {
    const result = checkMarketplaceCompatibility(
      createEntry({ hostPermissions: ['ftp://example.com/*'] }),
      '2.0.0',
    );
    expect(result.compatible).toBe(false);
    expect(result.reasons.join()).toContain('hostPermissions 配置非法');
    expect(result.hostPermissionRisk).toBe('high');
  });
});
