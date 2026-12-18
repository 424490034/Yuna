/**
 * @jest-environment node
 */
// info 浏览器中继目标凭证测试：短时一次性凭证必须绑定浏览器、profile 且消费后失效

import {
  createRelayTargetBinding,
  verifyRelayTargetBinding,
  RELAY_TARGET_BROWSER_IDS,
  type BrowserTargetIdentity,
} from '../../v2/browserTargetIdentity';

/** 构造目标身份 */
function identityOf(browserId: BrowserTargetIdentity['browserId'], profileKey: string): BrowserTargetIdentity {
  return { browserId, profileKey };
}

/** 构造凭证创建参数 */
function createInput(identity: BrowserTargetIdentity, expiresAt: number, nonce: string) {
  return { targetId: 'relay-target-1', expiresAt, nonce, identity };
}

describe('browserTargetIdentity', () => {
  it('合法凭证通过校验且返回目标身份', () => {
    const binding = createRelayTargetBinding(
      createInput(identityOf('chrome', 'Default'), 2000, 'nonce-ready'),
    );
    const result = verifyRelayTargetBinding({
      binding,
      expected: identityOf('chrome', 'Default'),
      now: 1000,
    });

    expect(result).toEqual({ ok: true, identity: { browserId: 'chrome', profileKey: 'Default' } });
  });

  it('过期凭证被拒绝', () => {
    const binding = createRelayTargetBinding(
      createInput(identityOf('edge', 'Profile 1'), 1000, 'nonce-expired'),
    );
    const result = verifyRelayTargetBinding({
      binding,
      expected: identityOf('edge', 'Profile 1'),
      now: 1001,
    });

    expect(result).toEqual({ ok: false, reason: 'expired' });
  });

  it('同一凭证重复消费被拒绝', () => {
    const binding = createRelayTargetBinding(
      createInput(identityOf('brave', 'Profile 2'), 2000, 'nonce-reused'),
    );
    const first = verifyRelayTargetBinding({
      binding,
      expected: identityOf('brave', 'Profile 2'),
      now: 1000,
    });
    const second = verifyRelayTargetBinding({
      binding,
      expected: identityOf('brave', 'Profile 2'),
      now: 1000,
    });

    expect(first.ok).toBe(true);
    expect(second).toEqual({ ok: false, reason: 'reused' });
  });

  it('浏览器不匹配被拒绝', () => {
    const binding = createRelayTargetBinding(
      createInput(identityOf('chrome', 'Default'), 2000, 'nonce-browser'),
    );
    const result = verifyRelayTargetBinding({
      binding,
      expected: identityOf('edge', 'Default'),
      now: 1000,
    });

    expect(result).toEqual({
      ok: false,
      reason: 'mismatch',
      identity: { browserId: 'chrome', profileKey: 'Default' },
    });
  });

  it('同品牌其他 profile 被拒绝', () => {
    const binding = createRelayTargetBinding(
      createInput(identityOf('helium', 'Default'), 2000, 'nonce-profile'),
    );
    const result = verifyRelayTargetBinding({
      binding,
      expected: identityOf('helium', 'Profile 3'),
      now: 1000,
    });

    expect(result).toEqual({
      ok: false,
      reason: 'mismatch',
      identity: { browserId: 'helium', profileKey: 'Default' },
    });
  });

  it('五种受支持浏览器均能创建并校验凭证', () => {
    expect(RELAY_TARGET_BROWSER_IDS).toEqual(['chrome', 'chromium', 'edge', 'brave', 'helium']);
    for (const browserId of RELAY_TARGET_BROWSER_IDS) {
      const binding = createRelayTargetBinding(
        createInput(identityOf(browserId, `profile-${browserId}`), 2000, `nonce-${browserId}`),
      );
      const result = verifyRelayTargetBinding({
        binding,
        expected: identityOf(browserId, `profile-${browserId}`),
        now: 1000,
      });

      expect(result).toEqual({
        ok: true,
        identity: { browserId, profileKey: `profile-${browserId}` },
      });
    }
  });
});
