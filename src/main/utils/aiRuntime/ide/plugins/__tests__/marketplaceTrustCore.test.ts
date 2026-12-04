/**
 * @jest-environment node
 */
// info 市场来源信任守卫：已登记且来源类型合法才允许自动更新
import { evaluateMarketplaceSourceTrust } from '../marketplaceTrustCore';

describe('evaluateMarketplaceSourceTrust', () => {
  test('已登记的五种来源视为可信', () => {
    expect(evaluateMarketplaceSourceTrust({ registered: true, source: { kind: 'directory', path: '/m', raw: '/m' } })).toEqual({
      trusted: true,
      reason: 'registered',
    });
    expect(evaluateMarketplaceSourceTrust({ registered: true, source: { kind: 'github', repo: 'o/r', raw: 'o/r' } })).toEqual({
      trusted: true,
      reason: 'registered',
    });
  });

  test('未登记或来源缺失视为未信任', () => {
    expect(evaluateMarketplaceSourceTrust({ registered: false, source: { kind: 'github', repo: 'o/r', raw: 'o/r' } })).toEqual({
      trusted: false,
      reason: 'unregistered',
    });
    expect(evaluateMarketplaceSourceTrust({ registered: true, source: null })).toEqual({
      trusted: false,
      reason: 'unregistered',
    });
  });

  test('未知来源类型视为不支持', () => {
    expect(evaluateMarketplaceSourceTrust({ registered: true, source: { kind: 'unknown', raw: 'x' } })).toEqual({
      trusted: false,
      reason: 'unsupported-source',
    });
  });
});
