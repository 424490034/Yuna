/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  evaluateIndexSigner,
  evaluatePublisherSigner,
  loadPublisherTrustState,
  savePublisherTrustState,
} from '../publisherTrust';
import {
  evaluateSecurityAdvisories,
  loadSecurityPolicy,
  parseSecurityPolicy,
  resolveSecurityPolicyPath,
} from '../securityAdvisory';

/** 构造安全公告策略 */
const createPolicy = (overrides: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  advisories: [
    {
      id: 'ADV-1',
      status: 'active',
      reason: 'malware',
      affected: [{ type: 'version', id: 'example.plugin', beforeExclusive: '2.0.0' }],
      fixedVersion: '2.0.0',
      url: 'https://example.com/advisory',
      ...overrides,
    },
  ],
});

describe('publisher trust', () => {
  it('识别首次、未变化与变化', () => {
    expect(evaluatePublisherSigner(undefined, 'key-a').status).toBe(
      'first-seen',
    );
    expect(
      evaluatePublisherSigner(
        { signerKeyId: 'key-a', version: '1.0.0', updatedAt: 0 },
        'key-a',
      ).status,
    ).toBe('unchanged');
    expect(
      evaluatePublisherSigner(
        { signerKeyId: 'key-a', version: '1.0.0', updatedAt: 0 },
        'key-b',
      ),
    ).toEqual({ status: 'changed', from: 'key-a', to: 'key-b' });
  });

  it('索引签名者变化可识别', () => {
    expect(evaluateIndexSigner('key-a', 'key-b').status).toBe('changed');
    expect(evaluateIndexSigner('key-a', 'key-a').status).toBe('unchanged');
    expect(evaluateIndexSigner(null, 'key-a').status).toBe('first-seen');
  });

  it('信任状态可持久化与恢复', async () => {
    const temp = await fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-trust-'));
    try {
      await savePublisherTrustState(temp, {
        version: 1,
        plugins: {
          'example.plugin': {
            signerKeyId: 'key-a',
            version: '1.0.0',
            updatedAt: 1,
          },
        },
      });
      const state = await loadPublisherTrustState(temp);
      expect(state.plugins['example.plugin'].signerKeyId).toBe('key-a');
    } finally {
      await fsp.rm(temp, { recursive: true, force: true });
    }
  });
});

describe('security advisory', () => {
  it('解析合法策略', () => {
    const policy = parseSecurityPolicy(createPolicy());
    expect(policy.advisories[0].id).toBe('ADV-1');
    expect(policy.advisories[0].fixedVersion).toBe('2.0.0');
  });

  it('缺失策略时保持放行', () => {
    expect(
      evaluateSecurityAdvisories(null, { id: 'example.plugin', version: '1.0.0' }),
    ).toEqual({ blocked: false, advisoryIds: [] });
  });

  it('按版本区间命中并阻断', () => {
    const decision = evaluateSecurityAdvisories(
      parseSecurityPolicy(createPolicy()),
      { id: 'example.plugin', version: '1.9.0' },
    );
    expect(decision.blocked).toBe(true);
    expect(decision.advisoryIds).toEqual(['ADV-1']);
    expect(decision.fixedVersion).toBe('2.0.0');

    const safe = evaluateSecurityAdvisories(
      parseSecurityPolicy(createPolicy()),
      { id: 'example.plugin', version: '2.0.0' },
    );
    expect(safe.blocked).toBe(false);
  });

  it('撤回公告不再阻断', () => {
    const policy = parseSecurityPolicy(createPolicy({ status: 'withdrawn' }));
    const decision = evaluateSecurityAdvisories(policy, {
      id: 'example.plugin',
      version: '1.0.0',
    });
    expect(decision.blocked).toBe(false);
  });

  it('按标识与归档摘要命中', () => {
    const byId = parseSecurityPolicy(
      createPolicy({ affected: [{ type: 'id', id: 'example.plugin' }] }),
    );
    expect(
      evaluateSecurityAdvisories(byId, {
        id: 'example.plugin',
        version: '3.0.0',
      }).blocked,
    ).toBe(true);

    const byArchive = parseSecurityPolicy(
      createPolicy({
        affected: [{ type: 'archive', sha256: 'a'.repeat(64) }],
      }),
    );
    expect(
      evaluateSecurityAdvisories(byArchive, {
        id: 'other.plugin',
        archiveSha256: 'a'.repeat(64),
      }).blocked,
    ).toBe(true);
  });

  it('非法策略与缺失文件返回空', async () => {
    expect(() => parseSecurityPolicy({ schemaVersion: 3 })).toThrow();
    const temp = await fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-adv-'));
    try {
      await expect(loadSecurityPolicy(temp)).resolves.toBeNull();
      expect(resolveSecurityPolicyPath(temp)).toContain(
        'marketplace-security.json',
      );
    } finally {
      await fsp.rm(temp, { recursive: true, force: true });
    }
  });
});
