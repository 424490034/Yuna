import { MonitorEventThrottle } from '../eventThrottle';

describe('MonitorEventThrottle', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(10_000));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('首次立即发送，窗口内合并为最新载荷', () => {
    const send = jest.fn();
    const throttle = new MonitorEventThrottle<number>(1000, send);

    throttle.push(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenLastCalledWith(1);

    throttle.push(2);
    throttle.push(3);
    expect(send).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(1000);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith(3);
    throttle.dispose();
  });

  it('释放后不再发送尾随载荷', () => {
    const send = jest.fn();
    const throttle = new MonitorEventThrottle<number>(1000, send);

    throttle.push(1);
    throttle.push(2);
    throttle.dispose();
    jest.advanceTimersByTime(2000);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
