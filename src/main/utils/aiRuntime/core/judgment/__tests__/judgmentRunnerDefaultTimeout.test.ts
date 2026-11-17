/**
 * judgmentRunner 缺省超时语义测试 — 未显式配置时不施加硬截止
 */
import { JUDGMENT_ATTEMPT_TIMEOUT_MS, JudgmentRunner } from '../judgmentRunner';

/** 解析为固定枚举值（非 YES 即未判定） */
const parseYes: (raw: string) => string | undefined = (raw) => (raw === 'YES' ? 'yes' : undefined);

describe('JudgmentRunner 缺省超时语义', () => {
  it('未显式配置超时不施加硬截止，未来调用方不会被静默截断', async () => {
    jest.useFakeTimers();
    try {
      let settleRun: ((value: string) => void) | undefined;
      const run = jest.fn(
        () =>
          new Promise<string>((resolve) => {
            settleRun = resolve;
          }),
      );
      const runner = new JudgmentRunner<string>();
      const pending = runner.run({
        cacheKey: 'k1',
        candidateId: 'c1',
        run,
        parse: parseYes,
        fallback: 'fb',
      });
      let settled = false;
      void pending.then(() => {
        settled = true;
      });
      // info 跨过历史缺省阈值后仍应保持等待
      await jest.advanceTimersByTimeAsync(JUDGMENT_ATTEMPT_TIMEOUT_MS + 1_000);
      expect(settled).toBe(false);
      settleRun?.('YES');
      const outcome = await pending;
      expect(outcome).toMatchObject({ value: 'yes', source: 'model' });
    } finally {
      jest.useRealTimers();
    }
  });
});
