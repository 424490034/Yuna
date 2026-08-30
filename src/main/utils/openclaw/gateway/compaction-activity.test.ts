import { GatewayCompactionActivity } from './compaction-activity';
import { GATEWAY_COMPACTION_RECOVERY_GRACE_MS } from './recovery-budget';

describe('GatewayCompactionActivity', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('start 诊断后 active，end 诊断后 inactive', () => {
    let active = false;
    const activity = new GatewayCompactionActivity((value) => { active = value; });
    activity.recordStderrLine('[compaction-diag] start session=abc');
    expect(activity.isActive()).toBe(true);
    expect(active).toBe(true);
    activity.recordStderrLine('[compaction-diag] end session=abc');
    expect(activity.isActive()).toBe(false);
    expect(active).toBe(false);
  });

  it('非诊断行不影响状态', () => {
    const activity = new GatewayCompactionActivity(jest.fn());
    activity.recordStderrLine('some random gateway output');
    expect(activity.isActive()).toBe(false);
  });

  it('缺失 end 诊断时超过宽限期自动失效', () => {
    const activity = new GatewayCompactionActivity(jest.fn());
    activity.recordStderrLine('[compaction-diag] start');
    expect(activity.isActive()).toBe(true);
    jest.advanceTimersByTime(GATEWAY_COMPACTION_RECOVERY_GRACE_MS + 1);
    expect(activity.isActive()).toBe(false);
  });

  it('持续 start 诊断续期宽限计时', () => {
    const activity = new GatewayCompactionActivity(jest.fn());
    activity.recordStderrLine('[compaction-diag] start');
    jest.advanceTimersByTime(GATEWAY_COMPACTION_RECOVERY_GRACE_MS - 1_000);
    activity.recordStderrLine('[compaction-diag] start');
    jest.advanceTimersByTime(GATEWAY_COMPACTION_RECOVERY_GRACE_MS - 1_000);
    expect(activity.isActive()).toBe(true);
  });

  it('reset 立即失效', () => {
    const activity = new GatewayCompactionActivity(jest.fn());
    activity.recordStderrLine('[compaction-diag] start');
    activity.reset();
    expect(activity.isActive()).toBe(false);
  });
});
