/**
 * providerConcurrencyCore 单测
 *
 * 覆盖：名额获取与释放、超限排队（不抛错）、释放后按序放行、释放幂等、
 * 等待者取消、不限流、键归一、决策查询与整体释放。
 */
import { createProviderQuotaCore, type ProviderQuotaKey } from '../providerConcurrencyCore';

/** 让出事件循环一拍（用于观察排队是否已结算） */
function tick(): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

/** 构造配额键 */
function makeKey(providerId: string, modelId?: string): ProviderQuotaKey {
  return modelId === undefined ? { providerId } : { providerId, modelId };
}

describe('providerConcurrencyCore · 名额获取与释放', () => {
  it('申请名额后占用计数为 1，释放后归零', async () => {
    const core = createProviderQuotaCore();
    core.setLimit(makeKey('openai'), 2);
    const release = await core.acquire(makeKey('openai'));
    expect(core.inspect(makeKey('openai'))).toEqual({
      allowed: true,
      queued: false,
      inFlight: 1,
      limit: 2,
      waiting: 0,
    });
    release();
    expect(core.inspect(makeKey('openai')).inFlight).toBe(0);
  });

  it('同一键的占用独立计数，释放互不影响', async () => {
    const core = createProviderQuotaCore();
    core.setLimit(makeKey('openai'), 4);
    const releaseFirst = await core.acquire(makeKey('openai'));
    const releaseSecond = await core.acquire(makeKey('openai'));
    expect(core.inspect(makeKey('openai')).inFlight).toBe(2);
    releaseFirst();
    expect(core.inspect(makeKey('openai')).inFlight).toBe(1);
    releaseSecond();
    expect(core.inspect(makeKey('openai')).inFlight).toBe(0);
  });
});

describe('providerConcurrencyCore · 超限排队', () => {
  it('超出配额时排队等待而不是报错', async () => {
    const core = createProviderQuotaCore();
    core.setLimit(makeKey('openai'), 1);
    const releaseFirst = await core.acquire(makeKey('openai'));
    let settled = false;
    const pending = core.acquire(makeKey('openai')).then((release) => {
      settled = true;
      return release;
    });
    await tick();
    expect(settled).toBe(false);
    expect(core.inspect(makeKey('openai')).waiting).toBe(1);
    expect(core.inspect(makeKey('openai')).queued).toBe(true);
    releaseFirst();
    const releaseSecond = await pending;
    expect(settled).toBe(true);
    releaseSecond();
    expect(core.inspect(makeKey('openai')).inFlight).toBe(0);
  });

  it('释放后按先进先出顺序放行等待者', async () => {
    const core = createProviderQuotaCore();
    core.setLimit(makeKey('anthropic'), 1);
    const releaseFirst = await core.acquire(makeKey('anthropic'));
    const order: number[] = [];
    const second = core.acquire(makeKey('anthropic')).then((release) => {
      order.push(2);
      return release;
    });
    const third = core.acquire(makeKey('anthropic')).then((release) => {
      order.push(3);
      return release;
    });
    await tick();
    releaseFirst();
    const releaseSecond = await second;
    await tick();
    expect(order).toEqual([2]);
    releaseSecond();
    const releaseThird = await third;
    expect(order).toEqual([2, 3]);
    releaseThird();
  });

  it('释放函数幂等，重复调用不会重复减计数', async () => {
    const core = createProviderQuotaCore();
    core.setLimit(makeKey('openai'), 1);
    const release = await core.acquire(makeKey('openai'));
    release();
    release();
    release();
    expect(core.inspect(makeKey('openai')).inFlight).toBe(0);
  });
});

describe('providerConcurrencyCore · 等待者取消', () => {
  it('取消后从队列移除且不占用名额', async () => {
    const core = createProviderQuotaCore();
    core.setLimit(makeKey('openai'), 1);
    const releaseFirst = await core.acquire(makeKey('openai'));
    const controller = new AbortController();
    const pending = core.acquire(makeKey('openai'), controller.signal);
    const outcome = pending.then(
      () => 'resolved',
      (error: Error) => error.name,
    );
    await tick();
    expect(core.inspect(makeKey('openai')).waiting).toBe(1);
    controller.abort();
    await expect(outcome).resolves.toBe('AbortError');
    expect(core.inspect(makeKey('openai')).waiting).toBe(0);
    expect(core.inspect(makeKey('openai')).inFlight).toBe(1);
    releaseFirst();
  });

  it('信号已取消时立即拒绝且不入队', async () => {
    const core = createProviderQuotaCore();
    core.setLimit(makeKey('openai'), 1);
    const controller = new AbortController();
    controller.abort();
    await expect(core.acquire(makeKey('openai'), controller.signal)).rejects.toThrow();
    expect(core.inspect(makeKey('openai')).waiting).toBe(0);
    expect(core.inspect(makeKey('openai')).inFlight).toBe(0);
  });
});

describe('providerConcurrencyCore · 不限流与键归一', () => {
  it('上限为 0 视为不限流，多个申请立即放行', async () => {
    const core = createProviderQuotaCore();
    core.setLimit(makeKey('openai'), 0);
    const releases = await Promise.all([
      core.acquire(makeKey('openai')),
      core.acquire(makeKey('openai')),
      core.acquire(makeKey('openai')),
    ]);
    expect(core.inspect(makeKey('openai')).inFlight).toBe(3);
    expect(core.inspect(makeKey('openai')).limit).toBe(Number.POSITIVE_INFINITY);
    releases.forEach((release) => release());
    expect(core.inspect(makeKey('openai')).inFlight).toBe(0);
  });

  it('providerId 忽略大小写视为同一配额桶', async () => {
    const core = createProviderQuotaCore();
    core.setLimit(makeKey('OpenAI'), 1);
    const release = await core.acquire(makeKey('openai'));
    expect(core.inspect(makeKey('OPENAI')).inFlight).toBe(1);
    expect(core.getLimit(makeKey('openai'))).toBe(1);
    release();
  });

  it('带 modelId 时细分出独立配额桶', async () => {
    const core = createProviderQuotaCore();
    core.setLimit(makeKey('openai'), 1);
    const releaseFirst = await core.acquire(makeKey('openai', 'gpt-5'));
    const releaseSecond = await core.acquire(makeKey('openai', 'gpt-5-mini'));
    expect(core.inspect(makeKey('openai', 'gpt-5')).inFlight).toBe(1);
    expect(core.inspect(makeKey('openai', 'gpt-5-mini')).inFlight).toBe(1);
    expect(core.inspect(makeKey('openai')).inFlight).toBe(0);
    releaseFirst();
    releaseSecond();
  });

  it('缺省上限作用于未显式设置的键', () => {
    const core = createProviderQuotaCore({ defaultLimit: 3 });
    expect(core.getLimit(makeKey('anthropic'))).toBe(3);
  });
});

describe('providerConcurrencyCore · 整体释放', () => {
  it('releaseAll 释放全部等待，等待者不再挂起', async () => {
    const core = createProviderQuotaCore();
    core.setLimit(makeKey('openai'), 1);
    const releaseFirst = await core.acquire(makeKey('openai'));
    const outcome = core.acquire(makeKey('openai')).then(
      () => 'resolved',
      (error: Error) => error.name,
    );
    await tick();
    core.releaseAll();
    await expect(outcome).resolves.toBe('QuotaReleasedError');
    expect(core.inspect(makeKey('openai')).waiting).toBe(0);
    expect(core.inspect(makeKey('openai')).inFlight).toBe(0);
    releaseFirst();
    expect(core.inspect(makeKey('openai')).inFlight).toBe(0);
  });
});
