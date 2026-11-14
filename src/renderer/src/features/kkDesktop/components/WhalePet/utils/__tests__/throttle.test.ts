/** throttle.test — 交互语音节流窗口 */
import { createThrottledCallback } from '../throttle';

describe('createThrottledCallback', () => {
  test('首次执行，窗口内忽略，窗口外恢复', () => {
    let clock = 0;
    const fn = jest.fn();
    const throttled = createThrottledCallback(fn, 1500, () => clock);

    expect(throttled('a')).toBe(true);
    clock = 900;
    expect(throttled('b')).toBe(false);
    clock = 1500;
    expect(throttled('c')).toBe(true);
    expect(fn.mock.calls).toEqual([['a'], ['c']]);
  });

  test('参数透传给实际回调', () => {
    const fn = jest.fn();
    const throttled = createThrottledCallback(fn, 1000, () => 5000);
    throttled('气泡原文', 2);
    expect(fn).toHaveBeenCalledWith('气泡原文', 2);
  });
});
