/**
 * @jest-environment node
 */
// info mcpProgressThrottleCore 单测：进度广播节流决策与末帧判定

import {
  isFinalProgressFrame,
  shouldBroadcastProgressFrame,
} from '../mcpProgressThrottleCore';

describe('shouldBroadcastProgressFrame 节流决策', () => {
  const WINDOW = 200;

  it('首帧立即广播（本调用尚无广播记录）', () => {
    expect(
      shouldBroadcastProgressFrame({ lastSentAt: null, now: 1000, final: false, windowMs: WINDOW }),
    ).toBe(true);
  });

  it('窗口内非末帧不广播（合并为最新一帧）', () => {
    expect(
      shouldBroadcastProgressFrame({ lastSentAt: 1000, now: 1150, final: false, windowMs: WINDOW }),
    ).toBe(false);
  });

  it('超过窗口间隔立即广播', () => {
    expect(
      shouldBroadcastProgressFrame({ lastSentAt: 1000, now: 1200, final: false, windowMs: WINDOW }),
    ).toBe(true);
  });

  it('末帧即使在窗口内也立即广播（完成帧必达）', () => {
    expect(
      shouldBroadcastProgressFrame({ lastSentAt: 1000, now: 1010, final: true, windowMs: WINDOW }),
    ).toBe(true);
  });
});

describe('isFinalProgressFrame 末帧判定', () => {
  it('progress 达到 total 为末帧', () => {
    expect(isFinalProgressFrame({ progress: 100, total: 100 })).toBe(true);
  });

  it('progress 未达到 total 非末帧', () => {
    expect(isFinalProgressFrame({ progress: 90, total: 100 })).toBe(false);
  });

  it('无 total 时比率满格（>=1）为末帧', () => {
    expect(isFinalProgressFrame({ progress: 1 })).toBe(true);
    expect(isFinalProgressFrame({ progress: 0.5 })).toBe(false);
  });

  it('total 为 0 时按无 total 语义退化判定', () => {
    expect(isFinalProgressFrame({ progress: 1, total: 0 })).toBe(true);
    expect(isFinalProgressFrame({ progress: 3, total: 0 })).toBe(true);
  });
});
