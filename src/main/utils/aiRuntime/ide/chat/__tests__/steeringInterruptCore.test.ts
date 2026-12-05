/**
 * steeringInterruptCore 测试 — steer 竞速语义（先到赢家判定与败者吞尾）
 */
import {
  raceToolExecuteWithSteer,
  STEERING_TOOL_NOTICE,
} from '../steeringInterruptCore';

/** 品牌与来源追溯禁词（独立引擎品牌由边界正则判定，避免误伤普通单词） */
const BANNED_TERMS = [
  'oh-my-pi',
  'Oh My Pi',
  'cherry',
  'clawx',
  'omp://',
  '~/.omp',
  '对齐',
  '参照',
  '同步自',
  '移植自',
  '照搬',
  '摘自',
  '对标',
  '基准',
  '原版',
  '参考实现',
];

/** 手动控制的 deferred promise（测试中按需 settle） */
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** 手动触发的一次性信号 */
function deferredSignal() {
  let trigger: () => void = () => {};
  const signal = new AbortController();
  trigger = () => signal.abort();
  return { signal: signal.signal, trigger };
}

describe('STEERING_TOOL_NOTICE', () => {
  it('标记文本承载用户轮内插话语义：优先、续做、经 steer 工具确认', () => {
    expect(STEERING_TOOL_NOTICE).toContain('[steering interrupt');
    expect(STEERING_TOOL_NOTICE).toContain('incomplete');
    expect(STEERING_TOOL_NOTICE).toContain('interjected');
    expect(STEERING_TOOL_NOTICE).toContain('supersedes conflicting prior instructions');
    expect(STEERING_TOOL_NOTICE).toContain('incorporate it into the current work');
    expect(STEERING_TOOL_NOTICE).toContain('do not abandon that work unless the user says so');
    expect(STEERING_TOOL_NOTICE).toContain('acknowledge it via the steering tool');
  });

  it('标记文本不含品牌与来源追溯措辞', () => {
    const lower = STEERING_TOOL_NOTICE.toLowerCase();
    for (const term of BANNED_TERMS) {
      expect(lower).not.toContain(term.toLowerCase());
    }
    expect(/(^|[^a-z])omp([^a-z]|$)/i.test(STEERING_TOOL_NOTICE)).toBe(false);
  });
});

describe('raceToolExecuteWithSteer', () => {
  it('工具先完成 → completed 透传真实值', async () => {
    const tool = deferred<string>();
    const { signal } = deferredSignal();
    const { outcome } = raceToolExecuteWithSteer({
      executePromise: tool.promise,
      steerSignal: signal,
    });
    tool.resolve('ok');
    await expect(outcome).resolves.toEqual({ kind: 'completed', value: 'ok' });
  });

  it('工具先失败 → completed 透传原始错误（由调用方透传）', async () => {
    const tool = deferred<string>();
    const { outcome } = raceToolExecuteWithSteer({ executePromise: tool.promise });
    tool.reject(new Error('boom'));
    await expect(outcome).rejects.toThrow('boom');
  });

  it('steer 先到 → steered；工具败者继续跑且错误被吞（不产生 unhandled rejection）', async () => {
    const tool = deferred<string>();
    const { signal, trigger } = deferredSignal();
    const { outcome, background } = raceToolExecuteWithSteer({
      executePromise: tool.promise,
      steerSignal: signal,
    });
    trigger();
    await expect(outcome).resolves.toEqual({ kind: 'steered' });
    // info 败者后续以错误收场：background 吞掉，不冒泡
    tool.reject(new Error('late failure'));
    await expect(background).resolves.toBeUndefined();
  });

  it('steer 信号已中止（领取即命中）→ 立即 steered', async () => {
    const controller = new AbortController();
    controller.abort();
    const tool = deferred<string>();
    const { outcome } = raceToolExecuteWithSteer({
      executePromise: tool.promise,
      steerSignal: controller.signal,
    });
    await expect(outcome).resolves.toEqual({ kind: 'steered' });
    tool.resolve('never');
  });

  it('无 steer 信号 → 等工具完成', async () => {
    const tool = deferred<number>();
    const { outcome, background } = raceToolExecuteWithSteer({
      executePromise: tool.promise,
    });
    tool.resolve(42);
    await expect(outcome).resolves.toEqual({ kind: 'completed', value: 42 });
    await expect(background).resolves.toBeUndefined();
  });
});
