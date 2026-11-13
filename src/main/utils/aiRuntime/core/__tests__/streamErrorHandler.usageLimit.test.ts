/**
 * @jest-environment node
 */
// info 额度上限文案二分：账单上限提示充值，时钟窗口提示等待重置
import { describeStreamError } from '../streamErrorHandler';

/** 构造带状态码错误 */
function errWithStatus(status: number, message: string): Error {
  const error = new Error(message);
  (error as Error & { status?: number }).status = status;
  return error;
}

describe('describeStreamError 额度上限文案二分', () => {
  it('账单上限（402 余额不足）→ 提示充值/更换账号且不可重试', () => {
    const desc = describeStreamError(errWithStatus(402, 'Insufficient Balance'));
    expect(desc.retryable).toBe(false);
    expect(desc.message).toContain('充值');
  });

  it('时钟窗口耗尽（中文 5 小时上限）→ 提示配额重置且不可重试', () => {
    const desc = describeStreamError(
      errWithStatus(429, '已达到 5 小时的使用上限。您的限额将在 2026-08-06 重置。'),
    );
    expect(desc.retryable).toBe(false);
    expect(desc.message).toContain('重置');
  });

  it('普通 429 限流文案保持原样（回归）', () => {
    const desc = describeStreamError(errWithStatus(429, 'Too many requests'));
    expect(desc.retryable).toBe(true);
    expect(desc.message).toContain('过于频繁');
  });
});
