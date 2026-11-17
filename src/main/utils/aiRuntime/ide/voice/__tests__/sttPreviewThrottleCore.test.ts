/**
 * STT 预览节流核心测试：节奏阈值、快速解码复位、连续慢解码关闭与显式重置
 *
 * @jest-environment node
 */

import { createSttPreviewThrottle } from '../sttPreviewThrottleCore';

describe('createSttPreviewThrottle', () => {
  it('默认开启并按节奏阈值判定慢解码', () => {
    const throttle = createSttPreviewThrottle();
    expect(throttle.enabled).toBe(true);
    expect(throttle.intervalMs).toBe(700);
  });

  it('单次慢解码后快速解码会复位计数', () => {
    const throttle = createSttPreviewThrottle({ partialIntervalMs: 500 });
    throttle.noteDecode(800);
    throttle.noteDecode(120);
    throttle.noteDecode(800);
    expect(throttle.enabled).toBe(true);
  });

  it('连续两次慢解码后关闭预览且不再变化', () => {
    const throttle = createSttPreviewThrottle({ partialIntervalMs: 500 });
    throttle.noteDecode(500);
    expect(throttle.enabled).toBe(true);
    throttle.noteDecode(620);
    expect(throttle.enabled).toBe(false);
    throttle.noteDecode(10);
    expect(throttle.enabled).toBe(false);
  });

  it('关闭后可显式重置重新开启', () => {
    const throttle = createSttPreviewThrottle({
      partialIntervalMs: 300,
      slowStreakLimit: 1,
    });
    throttle.noteDecode(400);
    expect(throttle.enabled).toBe(false);
    throttle.reset();
    expect(throttle.enabled).toBe(true);
  });

  it('配置下限约束避免零节奏与零次数', () => {
    const throttle = createSttPreviewThrottle({
      partialIntervalMs: 0,
      slowStreakLimit: 0,
    });
    expect(throttle.intervalMs).toBe(50);
    throttle.noteDecode(0);
    expect(throttle.enabled).toBe(true);
    throttle.noteDecode(50);
    expect(throttle.enabled).toBe(false);
  });
});
