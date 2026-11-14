/**
 * 日志出口脱敏测试（W1.6）
 */
import { sanitizeLogValue } from '../logger';

describe('sanitizeLogValue', () => {
  it('字符串中的凭据被替换', () => {
    expect(sanitizeLogValue('key=sk-abcdefghijklmnopqrstuvwxyz0123')).toBe('key=***');
  });

  it('嵌套对象与数组递归清洗', () => {
    const cleaned = sanitizeLogValue({
      headers: { authorization: 'Bearer sk-abcdefghijklmnopqrstuvwxyz0123' },
      list: ['sk-abcdefghijklmnopqrstuvwxyz0123'],
    }) as { headers: { authorization: string }; list: string[] };
    expect(cleaned.headers.authorization).toBe('Bearer ***');
    expect(cleaned.list[0]).toBe('***');
  });

  it('错误消息与堆栈被清洗且保留名称', () => {
    const error = new Error('调用失败 sk-abcdefghijklmnopqrstuvwxyz0123');
    error.name = 'AiError';
    const cleaned = sanitizeLogValue(error) as Error;
    expect(cleaned).toBeInstanceOf(Error);
    expect(cleaned.name).toBe('AiError');
    expect(cleaned.message).toBe('调用失败 ***');
    expect(cleaned.stack ?? '').not.toContain('sk-abcdefghijklmnopqrstuvwxyz0123');
  });

  it('数据库 DSN 与错误堆栈中的凭据被清洗', () => {
    const dsn = 'postgres://user:s3cret@db.example.com/app';
    expect(sanitizeLogValue(`connect ${dsn}`)).toBe('connect ***');
    const error = new Error(`connect ${dsn}`);
    error.stack = `Error: connect ${dsn}`;
    const cleaned = sanitizeLogValue(error) as Error;
    expect(cleaned.message).toBe('connect ***');
    expect(cleaned.stack ?? '').not.toContain('s3cret');
  });
});
