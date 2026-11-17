/**
 * @jest-environment node
 */
import { NonceService } from '../nonceService';
import { PairingCodeService } from '../pairingCodeService';

describe('配对码服务', () => {
  it('最多同时保留三个待使用配对码', () => {
    const service = new PairingCodeService();
    expect(service.create().ok).toBe(true);
    const limited = service.create();
    expect(limited).toEqual({ ok: false, reason: 'busy' });
    expect(service.pendingCount()).toBe(1);
  });

  it('过期配对码被清理', () => {
    let now = 1000;
    const service = new PairingCodeService({ now: () => now });
    service.create();
    now += 120_001;
    expect(service.pendingCount()).toBe(0);
  });

  it('三次确认失败后消费配对码', () => {
    const service = new PairingCodeService();
    const created = service.create();
    if (!created.ok) {
      throw new Error('创建失败');
    }
    expect(service.begin(created.code, 'claim').ok).toBe(true);
    expect(service.recordAttemptFailure(created.code, 'claim')).toBe(2);
    expect(service.recordAttemptFailure(created.code, 'claim')).toBe(1);
    expect(service.recordAttemptFailure(created.code, 'claim')).toBe(0);
    expect(service.pendingCount()).toBe(0);
  });

  it('连续未知配对码触发全局锁定', () => {
    const service = new PairingCodeService();
    for (let index = 0; index < 5; index += 1) {
      expect(service.begin('ZZZZZZZZ', `claim-${index}`)).toEqual({
        ok: false,
        reason: 'unknown',
      });
    }
    expect(service.begin('ZZZZZZZZ', 'claim-final')).toEqual({
      ok: false,
      reason: 'locked',
    });
  });
});

describe('nonce 服务', () => {
  it('一次性消费且拒绝重放', () => {
    const service = new NonceService();
    const issued = service.issue();
    if (!issued.ok) {
      throw new Error('签发失败');
    }
    expect(service.consume(issued.nonce)).toBe(true);
    expect(service.consume(issued.nonce)).toBe(false);
  });

  it('达到未消费上限后拒绝签发', () => {
    const service = new NonceService();
    for (let index = 0; index < 32; index += 1) {
      expect(service.issue().ok).toBe(true);
    }
    expect(service.issue()).toEqual({ ok: false, reason: 'limited' });
  });

  it('过期 nonce 不可消费', () => {
    let now = 1000;
    const service = new NonceService({ now: () => now });
    const issued = service.issue();
    if (!issued.ok) {
      throw new Error('签发失败');
    }
    now += 60_001;
    expect(service.consume(issued.nonce)).toBe(false);
  });
});
