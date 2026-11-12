/**
 * judgmentRunner 测试 — 瞬态重试 / 拒绝冷却 / 冷却期回退默认 / 缓存与熔断接线
 */
import { JudgmentCache } from '../judgmentCache';
import { JudgmentCircuit } from '../judgmentCircuit';
import { JUDGMENT_COOLDOWN_MS, JudgmentCooldown, JudgmentRunner } from '../judgmentRunner';
import type { JudgmentRunnerDeps } from '../judgmentRunner';

/** 构造 runner（透传可选依赖） */
function createRunner(deps: JudgmentRunnerDeps<string> = {}) {
  return new JudgmentRunner<string>(deps);
}

/** 解析为固定枚举值（非 YES 即未判定） */
const parseYes: (raw: string) => string | undefined = (raw) => (raw === 'YES' ? 'yes' : undefined);

describe('JudgmentRunner 瞬态重试', () => {
  it('瞬态失败重试一次后成功（attempts=2）', async () => {
    const run = jest
      .fn()
      .mockRejectedValueOnce({ status: 503 })
      .mockResolvedValueOnce('YES');
    const outcome = await createRunner().run({
      cacheKey: 'k1',
      candidateId: 'c1',
      run,
      parse: parseYes,
      fallback: 'no',
    });
    expect(outcome).toMatchObject({ value: 'yes', source: 'model', attempts: 2, retried: true });
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('非瞬态失败不重试，回退默认值', async () => {
    const run = jest.fn().mockRejectedValue(new Error('invalid api key'));
    const outcome = await createRunner().run({
      cacheKey: 'k1',
      candidateId: 'c1',
      run,
      parse: parseYes,
      fallback: 'no',
    });
    expect(outcome).toMatchObject({ value: 'no', source: 'error-fallback', attempts: 1 });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('两次瞬态失败耗尽重试，回退默认值', async () => {
    const run = jest.fn().mockRejectedValue({ status: 503 });
    const outcome = await createRunner().run({
      cacheKey: 'k1',
      candidateId: 'c1',
      run,
      parse: parseYes,
      fallback: 'no',
    });
    expect(outcome).toMatchObject({ value: 'no', source: 'error-fallback', attempts: 2 });
  });
});

describe('JudgmentRunner 拒绝冷却', () => {
  it('凭据类拒绝进入冷却并回退默认值', async () => {
    const cooldown = new JudgmentCooldown();
    const outcome = await createRunner({ cooldown }).run({
      cacheKey: 'k1',
      candidateId: 'c1',
      run: jest.fn().mockRejectedValue({ status: 401 }),
      parse: parseYes,
      fallback: 'fb',
    });
    expect(outcome).toMatchObject({ value: 'fb', source: 'error-fallback' });
    expect(cooldown.isCoolingDown('c1')).toBe(true);
  });

  it('非凭据类失败不进入冷却', async () => {
    const cooldown = new JudgmentCooldown();
    await createRunner({ cooldown }).run({
      cacheKey: 'k1',
      candidateId: 'c1',
      run: jest.fn().mockRejectedValue(new Error('boom')),
      parse: parseYes,
      fallback: 'fb',
    });
    expect(cooldown.isCoolingDown('c1')).toBe(false);
  });

  it('冷却期命中直接回退默认值（不调模型）', async () => {
    const cooldown = new JudgmentCooldown();
    cooldown.markRejected('c1', 403);
    const run = jest.fn();
    const outcome = await createRunner({ cooldown }).run({
      cacheKey: 'k1',
      candidateId: 'c1',
      run,
      parse: parseYes,
      fallback: 'fb',
    });
    expect(outcome).toMatchObject({ value: 'fb', source: 'guarded-fallback', attempts: 0 });
    expect(run).not.toHaveBeenCalled();
  });
});

describe('JudgmentRunner 模型不存在（404）冷却', () => {
  it('404 拒绝进入冷却并回退默认值', async () => {
    const cooldown = new JudgmentCooldown();
    const outcome = await createRunner({ cooldown }).run({
      cacheKey: 'k1',
      candidateId: 'c1',
      run: jest.fn().mockRejectedValue({ status: 404 }),
      parse: parseYes,
      fallback: 'fb',
    });
    expect(outcome).toMatchObject({ value: 'fb', source: 'error-fallback' });
    expect(cooldown.isCoolingDown('c1')).toBe(true);
  });

  it('仅携带 statusCode 的 404（运行时错误口径）同样进入冷却', async () => {
    const cooldown = new JudgmentCooldown();
    await createRunner({ cooldown }).run({
      cacheKey: 'k1',
      candidateId: 'c1',
      run: jest.fn().mockRejectedValue({ statusCode: 404 }),
      parse: parseYes,
      fallback: 'fb',
    });
    expect(cooldown.isCoolingDown('c1')).toBe(true);
  });

  it('404 冷却期命中直接回退默认值（不重发失败请求）', async () => {
    const cooldown = new JudgmentCooldown();
    await createRunner({ cooldown }).run({
      cacheKey: 'k1',
      candidateId: 'c1',
      run: jest.fn().mockRejectedValue({ status: 404 }),
      parse: parseYes,
      fallback: 'fb',
    });
    const run = jest.fn();
    const outcome = await createRunner({ cooldown }).run({
      cacheKey: 'k2',
      candidateId: 'c1',
      run,
      parse: parseYes,
      fallback: 'fb',
    });
    expect(outcome).toMatchObject({ value: 'fb', source: 'guarded-fallback', attempts: 0 });
    expect(run).not.toHaveBeenCalled();
  });
});

describe('JudgmentRunner 拒绝状态判定边界', () => {
  it('401/403 仍进入冷却（不回归）', async () => {
    for (const status of [401, 403]) {
      const cooldown = new JudgmentCooldown();
      await createRunner({ cooldown }).run({
        cacheKey: 'k1',
        candidateId: 'c1',
        run: jest.fn().mockRejectedValue({ status }),
        parse: parseYes,
        fallback: 'fb',
      });
      expect(cooldown.isCoolingDown('c1')).toBe(true);
    }
  });

  it('400/500 不进入冷却', async () => {
    for (const status of [400, 500]) {
      const cooldown = new JudgmentCooldown();
      await createRunner({ cooldown }).run({
        cacheKey: 'k1',
        candidateId: 'c1',
        run: jest.fn().mockRejectedValue({ status }),
        parse: parseYes,
        fallback: 'fb',
      });
      expect(cooldown.isCoolingDown('c1')).toBe(false);
    }
  });

  it('404 冷却 5 分钟后自动恢复并重新调用模型', async () => {
    let clock = 1_000_000;
    const now = () => clock;
    const cooldown = new JudgmentCooldown();
    const runner = createRunner({ cooldown, now });
    await runner.run({
      cacheKey: 'k1',
      candidateId: 'c1',
      run: jest.fn().mockRejectedValue({ status: 404 }),
      parse: parseYes,
      fallback: 'fb',
    });
    // info 冷却期内：守卫命中，不发起模型调用
    clock += JUDGMENT_COOLDOWN_MS - 1;
    const runInCooldown = jest.fn();
    const guarded = await runner.run({
      cacheKey: 'k2',
      candidateId: 'c1',
      run: runInCooldown,
      parse: parseYes,
      fallback: 'fb',
    });
    expect(guarded).toMatchObject({ source: 'guarded-fallback' });
    expect(runInCooldown).not.toHaveBeenCalled();
    // info 冷却期满：恢复调用模型并正常返回判定值
    clock += 1;
    const runAfterCooldown = jest.fn().mockResolvedValue('YES');
    const recovered = await runner.run({
      cacheKey: 'k3',
      candidateId: 'c1',
      run: runAfterCooldown,
      parse: parseYes,
      fallback: 'fb',
    });
    expect(recovered).toMatchObject({ value: 'yes', source: 'model' });
    expect(runAfterCooldown).toHaveBeenCalledTimes(1);
  });
});

describe('JudgmentRunner 缓存接线', () => {
  it('首次走模型并写缓存，二次命中缓存不调模型', async () => {
    const cache = new JudgmentCache<string>();
    const run = jest.fn().mockResolvedValue('YES');
    const runner = createRunner({ cache });
    const first = await runner.run({ cacheKey: 'k1', candidateId: 'c1', run, parse: parseYes, fallback: 'no' });
    const second = await runner.run({ cacheKey: 'k1', candidateId: 'c1', run, parse: parseYes, fallback: 'no' });
    expect(first).toMatchObject({ value: 'yes', source: 'model' });
    expect(second).toMatchObject({ value: 'yes', source: 'cache', attempts: 0 });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('未判定不写缓存（undefined 不污染缓存）', async () => {
    const cache = new JudgmentCache<string>();
    const run = jest.fn().mockResolvedValue('garbage');
    const outcome = await createRunner({ cache }).run({
      cacheKey: 'k1',
      candidateId: 'c1',
      run,
      parse: parseYes,
      fallback: 'fb',
    });
    expect(outcome).toMatchObject({ value: 'fb', source: 'parse-fallback' });
    expect(cache.size()).toBe(0);
  });

  it('useCache=false 跳过缓存读写', async () => {
    const cache = new JudgmentCache<string>();
    const run = jest.fn().mockResolvedValue('YES');
    await createRunner({ cache }).run({
      cacheKey: 'k1',
      candidateId: 'c1',
      run,
      parse: parseYes,
      fallback: 'no',
      useCache: false,
    });
    expect(cache.size()).toBe(0);
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe('JudgmentRunner 熔断接线', () => {
  it('连续凭据拒绝达阈值熔断，后续直接回退默认值', async () => {
    const circuit = new JudgmentCircuit({ threshold: 2 });
    const runner = createRunner({ circuit });
    await runner.run({
      cacheKey: 'k1',
      candidateId: 'c1',
      run: jest.fn().mockRejectedValue({ status: 401 }),
      parse: parseYes,
      fallback: 'fb',
    });
    expect(circuit.isOpen('c1')).toBe(false);
    await runner.run({
      cacheKey: 'k2',
      candidateId: 'c1',
      run: jest.fn().mockRejectedValue({ status: 401 }),
      parse: parseYes,
      fallback: 'fb',
    });
    expect(circuit.isOpen('c1')).toBe(true);
    const run = jest.fn();
    const outcome = await runner.run({ cacheKey: 'k3', candidateId: 'c1', run, parse: parseYes, fallback: 'fb' });
    expect(outcome).toMatchObject({ value: 'fb', source: 'guarded-fallback' });
    expect(run).not.toHaveBeenCalled();
  });

  it('判定成功重置熔断计数', async () => {
    const circuit = new JudgmentCircuit({ threshold: 2 });
    const runner = createRunner({ circuit });
    await runner.run({
      cacheKey: 'k1',
      candidateId: 'c1',
      run: jest.fn().mockRejectedValue({ status: 401 }),
      parse: parseYes,
      fallback: 'fb',
    });
    await runner.run({ cacheKey: 'k2', candidateId: 'c1', run: jest.fn().mockResolvedValue('YES'), parse: parseYes, fallback: 'fb' });
    expect(circuit.isOpen('c1')).toBe(false);
  });
});
