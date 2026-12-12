// info retrySagaCore 单测：开启/取消标记/武装等待/续跑身份/幂等收口
import {
  armRetryWait,
  createRetrySaga,
  endCancelledRetry,
  isRetrySagaOpen,
  nextRetryContinuation,
  openRetrySagaAttempt,
  releaseRetryWait,
  requestRetryCancel,
  resolveRetrySaga,
  shouldRunRetryContinuation,
} from '../retrySagaCore';

describe('retrySagaCore 开启与收口', () => {
  it('开启首次尝试后 saga 处于开启态', () => {
    const saga = createRetrySaga();
    openRetrySagaAttempt(saga, 1);
    expect(isRetrySagaOpen(saga)).toBe(true);
    expect(saga.cancelRequested).toBe(false);
  });

  it('收口返回被关闭的尝试序号，再次收口为 no-op', () => {
    const saga = createRetrySaga();
    openRetrySagaAttempt(saga, 2);
    expect(endCancelledRetry(saga)).toBe(2);
    expect(endCancelledRetry(saga)).toBe(0);
    expect(isRetrySagaOpen(saga)).toBe(false);
  });

  it('正常收口清空取消标记', () => {
    const saga = createRetrySaga();
    openRetrySagaAttempt(saga, 1);
    requestRetryCancel(saga);
    resolveRetrySaga(saga);
    expect(isRetrySagaOpen(saga)).toBe(false);
    expect(saga.cancelRequested).toBe(false);
  });
});

describe('retrySagaCore 取消标记贯穿等待', () => {
  it('取消先到：随后武装的等待信号已中止', () => {
    const saga = createRetrySaga();
    openRetrySagaAttempt(saga, 1);
    requestRetryCancel(saga);
    const signal = armRetryWait(saga);
    expect(signal.aborted).toBe(true);
  });

  it('取消时打断当前等待', () => {
    const saga = createRetrySaga();
    openRetrySagaAttempt(saga, 1);
    const signal = armRetryWait(saga);
    expect(signal.aborted).toBe(false);
    requestRetryCancel(saga);
    expect(signal.aborted).toBe(true);
  });

  it('未开启时取消为 no-op（不误标下一次 saga）', () => {
    const saga = createRetrySaga();
    requestRetryCancel(saga);
    expect(saga.cancelRequested).toBe(false);
  });

  it('新 saga 开启复位上一次的取消标记', () => {
    const saga = createRetrySaga();
    openRetrySagaAttempt(saga, 1);
    requestRetryCancel(saga);
    endCancelledRetry(saga);
    openRetrySagaAttempt(saga, 1);
    expect(saga.cancelRequested).toBe(false);
  });

  it('释放等待只作用于当前等待', () => {
    const saga = createRetrySaga();
    openRetrySagaAttempt(saga, 1);
    const first = armRetryWait(saga);
    const second = armRetryWait(saga);
    // info 武装的新等待自动中止旧的
    expect(first.aborted).toBe(true);
    releaseRetryWait(saga, second);
    expect(saga.waitController).toBeUndefined();
  });
});

describe('retrySagaCore 续跑身份', () => {
  it('最新身份可执行，旧身份失效', () => {
    const saga = createRetrySaga();
    openRetrySagaAttempt(saga, 1);
    const first = nextRetryContinuation(saga);
    expect(shouldRunRetryContinuation(saga, first)).toBe(true);
    const second = nextRetryContinuation(saga);
    expect(shouldRunRetryContinuation(saga, first)).toBe(false);
    expect(shouldRunRetryContinuation(saga, second)).toBe(true);
  });

  it('取消后即使身份最新也不执行', () => {
    const saga = createRetrySaga();
    openRetrySagaAttempt(saga, 1);
    const id = nextRetryContinuation(saga);
    requestRetryCancel(saga);
    expect(shouldRunRetryContinuation(saga, id)).toBe(false);
  });

  it('收口后身份不再执行', () => {
    const saga = createRetrySaga();
    openRetrySagaAttempt(saga, 1);
    const id = nextRetryContinuation(saga);
    endCancelledRetry(saga);
    expect(shouldRunRetryContinuation(saga, id)).toBe(false);
  });
});
