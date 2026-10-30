/**
 * credentialPinCore 轮次钉注册表测试（fetch 层亲和查询面）
 *
 * 覆盖：注册/清除生命周期 / 未注册零接触 / 失效解钉 / 冷却解钉 / 降级不命中 / 开关位
 */

import {
  CREDENTIAL_PIN_DISABLE_ENV,
  clearTurnPinnedAccountKey,
  registerTurnPinnedAccountKey,
  resolveTurnPinnedAffinity,
} from '../credentialPinCore';
import type { AuthSelection } from '../authPoolCore';

/** 构造可编程 fake 鉴权池（仅亲和查询面） */
function makeFakePool(input: {
  select: AuthSelection;
  registered?: boolean;
}): { pool: { select: jest.Mock; getAccount: jest.Mock } } {
  const pool = {
    select: jest.fn(() => input.select),
    getAccount: jest.fn(() =>
      input.registered === false ? undefined : { id: 'acct-pin', providerId: 'openai' },
    ),
  };
  return { pool };
}

describe('轮次钉注册表（registerTurnPinnedAccountKey / clearTurnPinnedAccountKey）', () => {
  const ORIGINAL_ENV = process.env[CREDENTIAL_PIN_DISABLE_ENV];

  afterEach(() => {
    clearTurnPinnedAccountKey();
    if (ORIGINAL_ENV === undefined) {
      delete process.env[CREDENTIAL_PIN_DISABLE_ENV];
    } else {
      process.env[CREDENTIAL_PIN_DISABLE_ENV] = ORIGINAL_ENV;
    }
  });

  it('注册后亲和查询返回钉 Key，清除后返回 undefined', () => {
    const { pool } = makeFakePool({
      select: { accountId: 'acct-pin', degraded: false, message: '' },
    });
    registerTurnPinnedAccountKey('openai', 'acct-pin');
    expect(resolveTurnPinnedAffinity({ pool, providerId: 'openai' })).toBe('acct-pin');
    clearTurnPinnedAccountKey('openai');
    expect(resolveTurnPinnedAffinity({ pool, providerId: 'openai' })).toBeUndefined();
  });

  it('providerId 或 Key 为空时注册零操作', () => {
    const { pool } = makeFakePool({
      select: { accountId: 'acct-pin', degraded: false, message: '' },
    });
    registerTurnPinnedAccountKey('', 'acct-pin');
    registerTurnPinnedAccountKey('openai', '');
    expect(resolveTurnPinnedAffinity({ pool, providerId: 'openai' })).toBeUndefined();
  });

  it('省略 providerId 的清除为全清', () => {
    const { pool } = makeFakePool({
      select: { accountId: 'acct-pin', degraded: false, message: '' },
    });
    registerTurnPinnedAccountKey('openai', 'acct-pin');
    registerTurnPinnedAccountKey('anthropic', 'acct-pin');
    clearTurnPinnedAccountKey();
    expect(resolveTurnPinnedAffinity({ pool, providerId: 'openai' })).toBeUndefined();
    expect(resolveTurnPinnedAffinity({ pool, providerId: 'anthropic' })).toBeUndefined();
  });

  it('禁用开关开启时注册零操作', () => {
    const { pool } = makeFakePool({
      select: { accountId: 'acct-pin', degraded: false, message: '' },
    });
    process.env[CREDENTIAL_PIN_DISABLE_ENV] = '1';
    registerTurnPinnedAccountKey('openai', 'acct-pin');
    expect(resolveTurnPinnedAffinity({ pool, providerId: 'openai' })).toBeUndefined();
  });
});

describe('resolveTurnPinnedAffinity（fetch 层亲和解析）', () => {
  afterEach(() => {
    clearTurnPinnedAccountKey();
  });

  it('未注册时不触碰池（现状行为零变化）', () => {
    const { pool } = makeFakePool({
      select: { accountId: 'acct-pin', degraded: false, message: '' },
    });
    expect(resolveTurnPinnedAffinity({ pool, providerId: 'openai' })).toBeUndefined();
    expect(pool.select).not.toHaveBeenCalled();
    expect(pool.getAccount).not.toHaveBeenCalled();
  });

  it('钉 Key 在池内且健康时亲和命中', () => {
    const { pool } = makeFakePool({
      select: { accountId: 'acct-pin', degraded: false, message: '' },
    });
    registerTurnPinnedAccountKey('openai', 'acct-pin');
    expect(resolveTurnPinnedAffinity({ pool, providerId: 'openai' })).toBe('acct-pin');
    // info 亲和查询必须携带钉 Key 作为粘性偏好
    expect(pool.select).toHaveBeenCalledWith({ affinityAccountId: 'acct-pin' });
  });

  it('钉 Key 已移出池时解钉并回退', () => {
    const { pool } = makeFakePool({
      select: { accountId: 'acct-other', degraded: false, message: '' },
      registered: false,
    });
    registerTurnPinnedAccountKey('openai', 'acct-pin');
    expect(resolveTurnPinnedAffinity({ pool, providerId: 'openai' })).toBeUndefined();
    // info 解钉后再次查询不再触碰池（注册已清除）
    expect(pool.select).not.toHaveBeenCalled();
    expect(resolveTurnPinnedAffinity({ pool, providerId: 'openai' })).toBeUndefined();
    expect(pool.getAccount).toHaveBeenCalledTimes(1);
  });

  it('钉 Key 冷却被绕开时解钉并回退', () => {
    const { pool } = makeFakePool({
      select: { accountId: 'acct-other', degraded: false, message: '' },
    });
    registerTurnPinnedAccountKey('openai', 'acct-pin');
    expect(resolveTurnPinnedAffinity({ pool, providerId: 'openai' })).toBeUndefined();
    expect(pool.getAccount).toHaveBeenCalledTimes(1);
  });

  it('降级结论即使恰好返回钉账户也不视为命中', () => {
    const { pool } = makeFakePool({
      select: { accountId: 'acct-pin', degraded: true, message: '' },
    });
    registerTurnPinnedAccountKey('openai', 'acct-pin');
    expect(resolveTurnPinnedAffinity({ pool, providerId: 'openai' })).toBeUndefined();
    expect(resolveTurnPinnedAffinity({ pool, providerId: 'openai' })).toBeUndefined();
  });

  it('禁用开关开启时返回 undefined 且不做写操作', () => {
    const { pool } = makeFakePool({
      select: { accountId: 'acct-pin', degraded: false, message: '' },
    });
    // info 开关关闭前残留的注册：查询零命中且不触发解钉写操作
    registerTurnPinnedAccountKey('openai', 'acct-pin');
    process.env[CREDENTIAL_PIN_DISABLE_ENV] = 'true';
    expect(resolveTurnPinnedAffinity({ pool, providerId: 'openai' })).toBeUndefined();
    expect(pool.getAccount).not.toHaveBeenCalled();
    expect(pool.select).not.toHaveBeenCalled();
    // info 开关恢复后残留注册仍可正常解析（未被开关关闭期间的查询清除）
    delete process.env[CREDENTIAL_PIN_DISABLE_ENV];
    expect(resolveTurnPinnedAffinity({ pool, providerId: 'openai' })).toBe('acct-pin');
  });

  it('now 注入时透传给池选择', () => {
    const { pool } = makeFakePool({
      select: { accountId: 'acct-pin', degraded: false, message: '' },
    });
    registerTurnPinnedAccountKey('openai', 'acct-pin');
    resolveTurnPinnedAffinity({ pool, providerId: 'openai', now: 5000 });
    expect(pool.select).toHaveBeenCalledWith({ affinityAccountId: 'acct-pin', now: 5000 });
  });
});
