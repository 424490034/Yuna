/**
 * @jest-environment node
 */
// info 判官候选遇到网关耗尽上游凭证（502 upstream_credentials_exhausted）：
// info 跳过一次性重试、进入同等冷却并回退默认值；普通 502 与正常路径不回归
import { GATEWAY_CREDENTIALS_EXHAUSTED_CODE } from '../../gatewayExhaustionCore';
import { JudgmentCircuit } from '../judgmentCircuit';
import { JudgmentCooldown, JudgmentRunner } from '../judgmentRunner';

/** 构造网关耗尽凭证错误 */
function makeGatewayExhaustedError(): Error {
  const error = new Error('gateway rejected');
  const carrier = error as unknown as Record<string, unknown>;
  carrier.status = 502;
  carrier.detail = `{"error":{"code":"${GATEWAY_CREDENTIALS_EXHAUSTED_CODE}"}}`;
  return error;
}

describe('判官候选网关耗尽凭证', () => {
  it('跳过重试并进入冷却（与持久性拒绝同等待遇）', async () => {
    const cooldown = new JudgmentCooldown();
    const run = jest.fn().mockRejectedValue(makeGatewayExhaustedError());
    const runner = new JudgmentRunner<string>({ cooldown, now: () => 1_000 });

    const outcome = await runner.run({
      cacheKey: 'gateway-exhausted',
      candidateId: 'judge-a',
      run,
      parse: (raw) => raw,
      fallback: 'fallback',
    });

    expect(run).toHaveBeenCalledTimes(1);
    expect(outcome).toMatchObject({
      value: 'fallback',
      source: 'unavailable-fallback',
      attempts: 1,
      retried: false,
    });
    expect(cooldown.isCoolingDown('judge-a', 1_000)).toBe(true);
  });

  it('连续耗尽计入熔断（阈值内快速短路）', async () => {
    const cooldown = new JudgmentCooldown();
    const circuit = new JudgmentCircuit({ threshold: 1, now: () => 2_000 });
    const run = jest.fn().mockRejectedValue(makeGatewayExhaustedError());
    const runner = new JudgmentRunner<string>({ cooldown, circuit, now: () => 2_000 });

    await runner.run({
      cacheKey: 'gateway-exhausted-circuit',
      candidateId: 'judge-b',
      run,
      parse: (raw) => raw,
      fallback: 'fallback',
    });

    expect(circuit.isOpen('judge-b', 2_000)).toBe(true);
  });

  it('普通 502 仍按瞬态重试一次，不进入冷却（回归）', async () => {
    const cooldown = new JudgmentCooldown();
    const run = jest.fn().mockRejectedValue({ status: 502 });
    const runner = new JudgmentRunner<string>({ cooldown, now: () => 3_000 });

    const outcome = await runner.run({
      cacheKey: 'plain-502',
      candidateId: 'judge-c',
      run,
      parse: (raw) => raw,
      fallback: 'fallback',
    });

    expect(run).toHaveBeenCalledTimes(2);
    expect(outcome).toMatchObject({ value: 'fallback', source: 'error-fallback', attempts: 2 });
    expect(cooldown.isCoolingDown('judge-c', 3_000)).toBe(false);
  });

  it('正常判定路径不受影响', async () => {
    const cooldown = new JudgmentCooldown();
    const run = jest.fn().mockResolvedValue('yes');
    const runner = new JudgmentRunner<string>({ cooldown, now: () => 4_000 });

    const outcome = await runner.run({
      cacheKey: 'normal',
      candidateId: 'judge-d',
      run,
      parse: (raw) => raw,
      fallback: 'fallback',
    });

    expect(run).toHaveBeenCalledTimes(1);
    expect(outcome).toMatchObject({
      value: 'yes',
      source: 'model',
      attempts: 1,
      retried: false,
    });
    expect(cooldown.isCoolingDown('judge-d', 4_000)).toBe(false);
  });
});
