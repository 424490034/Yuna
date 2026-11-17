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

  it('账单专属文案 + x-should-retry true 仍不可重试（不被头覆盖）', () => {
    for (const message of [
      'prepaid balance is used up',
      'monthly spend limit reached',
      'usage credits are required',
    ]) {
      const error = errWithStatus(429, message);
      (error as Error & { headers?: Headers }).headers = new Headers({ 'x-should-retry': 'true' });
      const desc = describeStreamError(error);
      expect(desc.retryable).toBe(false);
      expect(desc.message).toContain('充值');
    }
  });

  it('认证错误 + x-should-retry true 仍不可重试（头不得覆盖 auth）', () => {
    const error = errWithStatus(401, 'Unauthorized');
    (error as Error & { headers?: Headers }).headers = new Headers({ 'x-should-retry': 'true' });
    const desc = describeStreamError(error);
    expect(desc.retryable).toBe(false);
  });
});
